/**
 * Tempo real: conexão SSE com `/api/stream`. Cada evento invalida as consultas afetadas;
 * ao reconectar, tudo é recarregado (o painel pode ter perdido eventos enquanto esteve fora).
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { streamEventSchema, type StreamEvent } from '@elderwatch/shared';
import { recordServerTime } from './clock';
import { qk } from './keys';

/** Consultas a invalidar para cada evento (função pura, testada). */
export function keysForEvent(ev: StreamEvent): QueryKey[] {
  switch (ev.type) {
    case 'hello':
      return [];
    case 'alert':
      return [
        qk.alert(ev.alertId),
        qk.alertsActive,
        qk.people,
        qk.overview,
        qk.historyAll,
        qk.elder(ev.elderId),
        qk.deviceAll,
      ];
    case 'person':
      return [qk.people, qk.overview, qk.elder(ev.elderId), qk.readingsOf(ev.elderId)];
    case 'feed':
      // Também chega sozinho quando o idoso cancela na pulseira (D02): o registro aparece no
      // histórico, nos "Alertas recentes" da pessoa e nas detecções da pulseira.
      return [qk.overview, qk.historyAll, qk.elder(ev.elderId), qk.deviceAll];
    case 'device':
      return [qk.devices, qk.device(ev.deviceId), qk.people, qk.overview, ...(ev.elderId ? [qk.elder(ev.elderId)] : [])];
    case 'contacts':
      return [qk.contacts(ev.elderId), qk.overview, qk.elder(ev.elderId)];
    case 'firmware':
      return [qk.firmware, qk.devices];
  }
}

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

type Listener = () => void;

/** Cliente SSE com reconexão exponencial (1 s → 30 s). */
export class StreamClient {
  private source: EventSource | null = null;
  private state: ConnectionState = 'closed';
  private everOpened = false;
  private retry = 0;
  private retryTimer: number | null = null;
  private disconnectedSince: number | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly eventListeners = new Set<(ev: StreamEvent) => void>();

  constructor(
    private readonly queryClient: QueryClient,
    private readonly url = '/api/stream',
    /** Chamado quando o servidor encerra a conexão (o app confere se a sessão ainda vale). */
    private readonly onClosed?: () => void,
  ) {}

  start(): void {
    if (this.source || this.retryTimer !== null) return;
    this.open();
  }

  stop(): void {
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.source?.close();
    this.source = null;
    this.setState('closed');
  }

  getState = (): ConnectionState => this.state;
  /** Desde quando está sem conexão (epoch ms) ou null se conectado. */
  getDisconnectedSince = (): number | null => this.disconnectedSince;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Escuta os eventos já validados (ex.: para tocar o alarme quando chega um alerta). */
  onEvent(l: (ev: StreamEvent) => void): () => void {
    this.eventListeners.add(l);
    return () => this.eventListeners.delete(l);
  }

  private setState(s: ConnectionState): void {
    if (s === 'open') this.disconnectedSince = null;
    else if (this.disconnectedSince === null && s !== 'closed') this.disconnectedSince = Date.now();
    if (s === this.state) return;
    this.state = s;
    this.listeners.forEach((l) => l());
  }

  private open(): void {
    this.setState(this.everOpened ? 'reconnecting' : 'connecting');
    const es = new EventSource(this.url, { withCredentials: true });
    this.source = es;
    es.onopen = () => {
      this.retry = 0;
    };
    es.onmessage = (msg) => this.handle(msg.data);
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        // O servidor recusou (ex.: sessão expirada) ou a conexão caiu de vez: tentamos de novo.
        es.close();
        this.source = null;
        this.setState('reconnecting');
        this.scheduleReconnect();
      } else {
        // O navegador vai reconectar sozinho (EventSource.CONNECTING).
        this.setState('reconnecting');
      }
    };
  }

  private scheduleReconnect(): void {
    const delay = Math.min(30_000, 1000 * 2 ** this.retry);
    this.retry += 1;
    this.onClosed?.();
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private handle(raw: string): void {
    let parsed: StreamEvent;
    try {
      const r = streamEventSchema.safeParse(JSON.parse(raw));
      if (!r.success) return;
      parsed = r.data;
    } catch {
      return;
    }
    if (parsed.type === 'hello') {
      recordServerTime(parsed.serverTime);
      const reconnected = this.everOpened;
      this.everOpened = true;
      this.retry = 0;
      this.setState('open');
      // Pode ter perdido eventos enquanto esteve fora: recarrega tudo.
      if (reconnected) void this.queryClient.invalidateQueries();
    } else {
      for (const key of keysForEvent(parsed)) void this.queryClient.invalidateQueries({ queryKey: key });
    }
    this.eventListeners.forEach((l) => l(parsed));
  }
}

let current: StreamClient | null = null;

export function getStreamClient(): StreamClient | null {
  return current;
}

/** Liga o SSE enquanto houver sessão. */
export function useStream(queryClient: QueryClient, enabled: boolean, onClosed?: () => void): StreamClient | null {
  const [client, setClient] = useState<StreamClient | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const c = new StreamClient(queryClient, '/api/stream', onClosed);
    current = c;
    setClient(c);
    c.start();
    return () => {
      c.stop();
      if (current === c) current = null;
      setClient(null);
    };
  }, [enabled, queryClient, onClosed]);
  return client;
}

const noopSubscribe = () => () => undefined;
const closedState = (): ConnectionState => 'closed';

/** Estado da conexão em tempo real (para o aviso "Sem conexão com o servidor"). */
export function useConnectionState(client: StreamClient | null): ConnectionState {
  return useSyncExternalStore(client?.subscribe ?? noopSubscribe, client?.getState ?? closedState, closedState);
}
