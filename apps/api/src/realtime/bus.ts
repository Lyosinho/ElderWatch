/**
 * Barramento de eventos em memória para o tempo real (SSE). Cada evento carrega o idoso a que
 * se refere; a entrega respeita o acesso de cada usuário (RN08). Em uma instalação com várias
 * instâncias do backend, este barramento seria trocado por LISTEN/NOTIFY do PostgreSQL.
 */
import type { StreamEvent } from '@elderwatch/shared';

export interface BusMessage {
  event: StreamEvent;
  /** Idoso afetado; null = evento global (ex.: firmware), entregue só a administradores. */
  elderId: string | null;
  /** Só para administradores (ex.: alertas em modo de teste — D18). */
  adminOnly?: boolean;
}

export type BusListener = (msg: BusMessage) => void;

export class EventBus {
  private listeners = new Set<BusListener>();
  /** Contador de mudanças de vínculo — conexões abertas recalculam o acesso quando muda. */
  accessVersion = 0;

  publish(event: StreamEvent, elderId: string | null, opts: { adminOnly?: boolean } = {}): void {
    const msg: BusMessage = { event, elderId, ...(opts.adminOnly ? { adminOnly: true } : {}) };
    for (const l of [...this.listeners]) {
      try {
        l(msg);
      } catch {
        // um ouvinte com defeito não derruba os demais
      }
    }
  }

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Avisa que vínculos cuidador ↔ idoso mudaram. */
  accessChanged(): void {
    this.accessVersion += 1;
  }

  get size(): number {
    return this.listeners.size;
  }
}
