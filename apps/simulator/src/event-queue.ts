/**
 * Fila persistente de eventos (RF07). Cada pulseira guarda seus eventos num arquivo JSON e só
 * os remove depois que o servidor responde `created`, `duplicate`, `ignored` ou `invalid`
 * (PROTOCOLO.md, seção 2). Falhas de rede mantêm o evento e a próxima tentativa segue a espera
 * crescente 1, 2, 4, 8, 15 e depois 30 s.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DeviceEvent, EventResult } from '@elderwatch/shared';

export const BACKOFF_SECONDS = [1, 2, 4, 8, 15, 30] as const;
export const MAX_BATCH = 20;
export const MAX_QUEUE = 500;

/** Espera antes da próxima tentativa, em ms, depois de `failures` falhas seguidas (≥ 1). */
export function backoffDelayMs(failures: number): number {
  const i = Math.min(Math.max(failures, 1), BACKOFF_SECONDS.length) - 1;
  return BACKOFF_SECONDS[i]! * 1000;
}

export interface QueuedEvent {
  event: DeviceEvent;
  enqueuedAt: number;
  attempts: number;
}

const REMOVE_ON: ReadonlySet<EventResult['status']> = new Set(['created', 'duplicate', 'ignored', 'invalid']);

export class EventQueue {
  private items: QueuedEvent[] = [];

  /** `file` null = só em memória. */
  constructor(private readonly file: string | null) {
    this.load();
  }

  get size(): number {
    return this.items.length;
  }

  list(): readonly QueuedEvent[] {
    return this.items;
  }

  has(id: string): boolean {
    return this.items.some((i) => i.event.id === id);
  }

  enqueue(event: DeviceEvent, now = Date.now()): void {
    if (this.has(event.id)) return;
    this.items.push({ event, enqueuedAt: now, attempts: 0 });
    // Limite de segurança: descarta os mais antigos que não são alertas.
    while (this.items.length > MAX_QUEUE) {
      const idx = this.items.findIndex((i) => i.event.type !== 'alert');
      this.items.splice(idx >= 0 ? idx : 0, 1);
    }
    this.save();
  }

  /** Próximo lote (até 20 eventos), na ordem em que foram gerados. */
  batch(max = MAX_BATCH): DeviceEvent[] {
    return this.items.slice(0, max).map((i) => i.event);
  }

  markAttempt(ids: readonly string[]): void {
    const set = new Set(ids);
    for (const i of this.items) if (set.has(i.event.id)) i.attempts += 1;
    this.save();
  }

  /**
   * Aplica as respostas do servidor. Remove os eventos resolvidos e devolve as respostas
   * aplicadas; eventos sem resposta continuam na fila.
   */
  applyResults(results: readonly EventResult[]): EventResult[] {
    const resolved = results.filter((r) => REMOVE_ON.has(r.status));
    const ids = new Set(resolved.map((r) => r.id));
    if (ids.size > 0) {
      this.items = this.items.filter((i) => !ids.has(i.event.id));
      this.save();
    }
    return resolved;
  }

  /** Remove eventos sem resposta (lote rejeitado com 400). */
  drop(ids: readonly string[]): void {
    const set = new Set(ids);
    this.items = this.items.filter((i) => !set.has(i.event.id));
    this.save();
  }

  clear(): void {
    this.items = [];
    this.save();
  }

  private load(): void {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as { version?: number; items?: QueuedEvent[] };
      this.items = Array.isArray(raw.items) ? raw.items.filter((i) => i && i.event && typeof i.event.id === 'string') : [];
    } catch {
      // arquivo corrompido: começa vazio, mas preserva uma cópia para diagnóstico
      try {
        fs.copyFileSync(this.file, `${this.file}.corrompido`);
      } catch {
        /* ignore */
      }
      this.items = [];
    }
  }

  private save(): void {
    if (!this.file) return;
    writeJsonAtomic(this.file, { version: 1, items: this.items });
  }
}

/** Grava JSON de forma atômica (arquivo temporário + rename). */
export function writeJsonAtomic(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}
