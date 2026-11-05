import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { keysForEvent, StreamClient } from './sse';
import { getClockOffset, resetClock } from './clock';

const ALERT = '4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10';
const ELDER = '1f0e2d3c-4b5a-4968-8776-655443322111';
const DEVICE = 'd1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01';

describe('invalidação por evento em tempo real', () => {
  it('alerta atualiza detalhe, ativos, pessoas, visão geral, histórico e a pessoa', () => {
    const keys = keysForEvent({ type: 'alert', alertId: ALERT, elderId: ELDER, change: 'created' }).map((k) => JSON.stringify(k));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify(['alerts', 'detail', ALERT]),
        JSON.stringify(['alerts', 'active']),
        JSON.stringify(['people']),
        JSON.stringify(['overview']),
        JSON.stringify(['history']),
        JSON.stringify(['elder', ELDER]),
      ]),
    );
  });

  it('telemetria da pessoa atualiza leituras e página da pessoa', () => {
    expect(keysForEvent({ type: 'person', elderId: ELDER })).toEqual([['people'], ['overview'], ['elder', ELDER], ['readings', ELDER]]);
  });

  it('pulseira sem pessoa não invalida página de pessoa', () => {
    const keys = keysForEvent({ type: 'device', deviceId: DEVICE, elderId: null });
    expect(keys).toEqual([['devices'], ['device', DEVICE], ['people'], ['overview']]);
  });

  it('firmware, contatos e resumo do dia', () => {
    expect(keysForEvent({ type: 'firmware' })).toEqual([['firmware'], ['devices']]);
    expect(keysForEvent({ type: 'contacts', elderId: ELDER })).toEqual([['contacts', ELDER], ['overview'], ['elder', ELDER]]);
    // cancelamento na pulseira chega só como `feed`: histórico, pessoa e pulseira precisam recarregar
    expect(keysForEvent({ type: 'feed', elderId: ELDER })).toEqual([['overview'], ['history'], ['elder', ELDER], ['device']]);
    expect(keysForEvent({ type: 'hello', serverTime: 1 })).toEqual([]);
  });
});

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

describe('cliente SSE', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.useFakeTimers();
    resetClock();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('abre, sincroniza o relógio e invalida as consultas do evento', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const client = new StreamClient(qc);
    client.start();
    expect(client.getState()).toBe('connecting');
    const es = FakeEventSource.instances[0]!;
    vi.setSystemTime(new Date('2026-09-27T17:30:00.000Z'));
    es.emit({ type: 'hello', serverTime: Date.parse('2026-09-27T17:30:05.000Z') });
    expect(client.getState()).toBe('open');
    expect(getClockOffset()).toBe(5000);
    es.emit({ type: 'person', elderId: ELDER });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['people'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['elder', ELDER] });
    client.stop();
  });

  it('ignora mensagens inválidas', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const client = new StreamClient(qc);
    client.start();
    const es = FakeEventSource.instances[0]!;
    es.onmessage?.({ data: 'não é json' });
    es.emit({ type: 'desconhecido' });
    expect(spy).not.toHaveBeenCalled();
    client.stop();
  });

  it('reconecta com espera crescente e recarrega tudo ao voltar', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const onClosed = vi.fn();
    const client = new StreamClient(qc, '/api/stream', onClosed);
    client.start();
    const first = FakeEventSource.instances[0]!;
    first.emit({ type: 'hello', serverTime: Date.now() });
    first.readyState = FakeEventSource.CLOSED;
    first.onerror?.();
    expect(client.getState()).toBe('reconnecting');
    expect(onClosed).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    FakeEventSource.instances[1]!.emit({ type: 'hello', serverTime: Date.now() });
    expect(spy).toHaveBeenCalledWith();
    expect(client.getState()).toBe('open');
    client.stop();
  });
});
