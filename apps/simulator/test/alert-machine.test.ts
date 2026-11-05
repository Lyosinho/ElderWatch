import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertStateMachine, type AlertMachineCallbacks, type Timers } from '../src/alert-machine.js';
import type { VibrationPattern } from '../src/haptics.js';

const fakeTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

function setup(opts: { windowMs?: number; sosHoldMs?: number; reminderScale?: number } = {}) {
  const vibrations: VibrationPattern[] = [];
  const calls = {
    opened: [] as string[],
    cancelled: [] as Array<{ trigger: string; afterMs: number }>,
    expired: [] as Array<{ trigger: string; afterMs: number; payload: unknown }>,
    reminders: [] as number[],
    ignored: [] as string[],
    short: [] as number[],
  };
  const cb: AlertMachineCallbacks = {
    vibrate: (p) => vibrations.push(p),
    windowOpened: (w) => calls.opened.push(w.trigger),
    cancelled: (w, at) => calls.cancelled.push({ trigger: w.trigger, afterMs: at - w.startedAt }),
    expired: (w, at) => calls.expired.push({ trigger: w.trigger, afterMs: at - w.startedAt, payload: w.payload }),
    reminder: (r) => calls.reminders.push(r),
    ignored: (what, phase) => calls.ignored.push(`${what}@${phase}`),
    holdTooShort: (held) => calls.short.push(held),
  };
  const m = new AlertStateMachine({
    windowMs: opts.windowMs ?? 15_000,
    sosHoldMs: opts.sosHoldMs ?? 1_000,
    reminderScale: opts.reminderScale ?? 1,
    timers: fakeTimers,
    callbacks: cb,
  });
  return { m, vibrations, calls };
}

describe('AlertStateMachine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-27T17:32:05Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('queda abre a janela de 15 s, lembra aos 10 s e 5 s restantes e envia ao expirar (RF03, RF05)', () => {
    const { m, vibrations, calls } = setup();
    expect(m.triggerFall({ impactG: 3.8 })).toBe(true);
    expect(m.phase).toBe('window');
    expect(vibrations).toEqual(['trigger']);
    vi.advanceTimersByTime(4_999);
    expect(calls.reminders).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls.reminders).toEqual([10_000]);
    vi.advanceTimersByTime(5_000);
    expect(calls.reminders).toEqual([10_000, 5_000]);
    expect(m.remainingMs()).toBe(5_000);
    vi.advanceTimersByTime(5_000);
    expect(calls.expired).toEqual([{ trigger: 'fall', afterMs: 15_000, payload: { impactG: 3.8 } }]);
    expect(m.phase).toBe('pending');
    expect(vibrations).toEqual(['trigger', 'reminder', 'reminder']);
  });

  it('toque dentro da janela cancela com duas vibrações e nada é enviado (RF04, UC01 3a)', () => {
    const { m, vibrations, calls } = setup();
    m.triggerFall();
    vi.advanceTimersByTime(4_000);
    expect(m.touchDown()).toBe('cancelled');
    expect(m.phase).toBe('idle');
    expect(calls.cancelled).toEqual([{ trigger: 'fall', afterMs: 4_000 }]);
    expect(vibrations.at(-1)).toBe('cancelled');
    vi.advanceTimersByTime(20_000);
    expect(calls.expired).toEqual([]);
    expect(calls.reminders).toEqual([]);
  });

  it('SOS exige segurar o botão; toque curto não aciona (D08)', () => {
    const { m, calls } = setup();
    expect(m.touchDown()).toBe('holding');
    expect(m.phase).toBe('holding');
    vi.advanceTimersByTime(400);
    m.touchUp();
    expect(m.phase).toBe('idle');
    expect(calls.short).toEqual([400]);
    expect(calls.opened).toEqual([]);

    m.touchDown();
    vi.advanceTimersByTime(1_000);
    expect(m.phase).toBe('window');
    expect(calls.opened).toEqual(['sos']);
    m.touchUp(); // soltar depois de acionar não cancela
    expect(m.phase).toBe('window');
  });

  it('SOS sem tempo de espera dispara no toque', () => {
    const { m, calls } = setup({ sosHoldMs: 0 });
    expect(m.touchDown()).toBe('triggered');
    expect(calls.opened).toEqual(['sos']);
  });

  it('ignora acionamentos repetidos durante janela, alerta pendente e acompanhamento', () => {
    const { m, calls } = setup();
    m.triggerFall();
    expect(m.triggerFall()).toBe(false);
    vi.advanceTimersByTime(15_000);
    expect(m.phase).toBe('pending');
    expect(m.triggerFall()).toBe(false);
    expect(m.touchDown()).toBe('ignored');
    m.markRegistered('4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10');
    expect(m.phase).toBe('followUp');
    expect(m.alertId).toBe('4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10');
    expect(m.triggerFall()).toBe(false);
    expect(calls.ignored).toEqual(['fall@window', 'fall@pending', 'sos@pending', 'fall@followUp']);
  });

  it('acompanhamento termina quando o servidor encerra; novo acionamento volta a funcionar', () => {
    const { m } = setup();
    m.triggerFall();
    vi.advanceTimersByTime(15_000);
    m.markRegistered('a3bb189e-8bf9-4888-9912-ace4e6543002');
    expect(m.exitFollowUp()).toBe(true);
    expect(m.phase).toBe('idle');
    expect(m.triggerFall()).toBe(true);
  });

  it('servidor pode informar alerta aberto sem confirmação prévia, mas não interrompe nova janela', () => {
    const { m } = setup();
    expect(m.enterFollowUp('a3bb189e-8bf9-4888-9912-ace4e6543002')).toBe(true);
    expect(m.enterFollowUp('a3bb189e-8bf9-4888-9912-ace4e6543002')).toBe(false);
    m.exitFollowUp();
    m.triggerFall();
    expect(m.enterFollowUp('a3bb189e-8bf9-4888-9912-ace4e6543002')).toBe(false);
    expect(m.phase).toBe('window');
  });

  it('alerta ignorado pelo servidor volta ao ocioso', () => {
    const { m } = setup();
    m.triggerFall();
    vi.advanceTimersByTime(15_000);
    m.markIgnored();
    expect(m.phase).toBe('idle');
  });

  it('janela acelerada escala também os lembretes', () => {
    const { m, calls } = setup({ windowMs: 150, reminderScale: 0.01 });
    m.triggerFall();
    vi.advanceTimersByTime(50);
    expect(calls.reminders).toEqual([100]);
    vi.advanceTimersByTime(100);
    expect(calls.expired).toHaveLength(1);
  });

  it('reset cancela temporizadores pendentes', () => {
    const { m, calls } = setup();
    m.triggerFall();
    m.reset();
    vi.advanceTimersByTime(30_000);
    expect(calls.expired).toEqual([]);
    expect(m.phase).toBe('idle');
  });
});
