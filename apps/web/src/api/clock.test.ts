import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClockOffset, recordServerTime, resetClock, serverNow } from './clock';

describe('relógio sincronizado com o servidor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-27T17:30:00.000Z'));
    resetClock();
  });
  afterEach(() => vi.useRealTimers());

  it('usa o ponto médio da requisição para estimar a diferença', () => {
    const sentAt = Date.now() - 200;
    const receivedAt = Date.now();
    // servidor respondeu às 17:30:10.000 enquanto o aparelho marcava ~17:29:59.900
    recordServerTime('2026-09-27T17:30:10.000Z', sentAt, receivedAt);
    expect(getClockOffset()).toBe(10_100);
    expect(serverNow()).toBe(Date.now() + 10_100);
  });

  it('suaviza variações pequenas e aceita saltos grandes', () => {
    recordServerTime(Date.now() + 1000);
    expect(getClockOffset()).toBe(1000);
    recordServerTime(Date.now() + 1400);
    expect(getClockOffset()).toBeCloseTo(1120, 5);
    recordServerTime(Date.now() + 60_000);
    expect(getClockOffset()).toBe(60_000);
  });

  it('ignora horários inválidos', () => {
    recordServerTime('não é data');
    expect(getClockOffset()).toBe(0);
  });
});
