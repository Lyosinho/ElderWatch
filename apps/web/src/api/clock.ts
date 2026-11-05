/**
 * Relógio sincronizado com o servidor. O painel calcula "há 12 s" e o cronômetro do alerta
 * com a hora do servidor, para não depender do relógio do aparelho (que pode estar errado).
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

let offsetMs = 0;
let hasSample = false;
const listeners = new Set<() => void>();

/** Diferença atual (servidor − aparelho) em ms. */
export function getClockOffset(): number {
  return offsetMs;
}

/** Hora atual corrigida pelo servidor (epoch ms). */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

/**
 * Registra uma amostra de hora do servidor. `sentAt`/`receivedAt` são os instantes locais de
 * envio e recebimento da requisição (o ponto médio estima o momento em que o servidor respondeu).
 */
export function recordServerTime(serverTime: number | string, sentAt?: number, receivedAt?: number): void {
  const server = typeof serverTime === 'number' ? serverTime : Date.parse(serverTime);
  if (!Number.isFinite(server)) return;
  const local = sentAt !== undefined && receivedAt !== undefined ? (sentAt + receivedAt) / 2 : Date.now();
  const sample = server - local;
  // Suaviza variações pequenas de rede, mas aceita saltos grandes (relógio do aparelho ajustado).
  offsetMs = !hasSample || Math.abs(sample - offsetMs) > 2000 ? sample : offsetMs * 0.7 + sample * 0.3;
  hasSample = true;
  listeners.forEach((l) => l());
}

/** Só para testes. */
export function resetClock(): void {
  offsetMs = 0;
  hasSample = false;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Hora do servidor que se atualiza sozinha a cada `intervalMs` (padrão 1 s).
 * Use para textos relativos ("há 12 s") e cronômetros.
 */
export function useNow(intervalMs = 1000): number {
  const offset = useSyncExternalStore(subscribe, getClockOffset, getClockOffset);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  // `tick` força a nova renderização; a hora em si é sempre recalculada.
  void tick;
  return Date.now() + offset;
}
