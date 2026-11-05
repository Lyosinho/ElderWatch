/**
 * Relógio injetável. Todo serviço lê o horário daqui (nunca `Date.now()` direto), o que permite:
 * - demonstrações com o relógio fixo ou deslocado para o dia dos slides (DEMO_CLOCK);
 * - testes e o roteiro dos slides com controle total do tempo.
 */
export interface Clock {
  now(): Date;
  nowMs(): number;
}

export const realClock: Clock = {
  now: () => new Date(),
  nowMs: () => Date.now(),
};

/** Relógio parado em um instante. */
export function frozenClock(at: Date): Clock {
  const ms = at.getTime();
  return { now: () => new Date(ms), nowMs: () => ms };
}

/** Relógio que anda normalmente, mas começando no instante informado. */
export function flowingClock(start: Date): Clock {
  const offset = start.getTime() - Date.now();
  return { now: () => new Date(Date.now() + offset), nowMs: () => Date.now() + offset };
}

/** Relógio controlado manualmente (testes e roteiro dos slides). */
export class ManualClock implements Clock {
  private ms: number;
  constructor(start: Date | number | string) {
    this.ms = new Date(start).getTime();
  }
  now(): Date {
    return new Date(this.ms);
  }
  nowMs(): number {
    return this.ms;
  }
  set(at: Date | number | string): void {
    this.ms = new Date(at).getTime();
  }
  advance(ms: number): void {
    this.ms += ms;
  }
}

export function createClock(opts: { demoClock?: string | undefined; mode: 'frozen' | 'flowing' }): Clock {
  if (!opts.demoClock) return realClock;
  const at = new Date(opts.demoClock);
  if (Number.isNaN(at.getTime())) throw new Error(`DEMO_CLOCK inválido: ${opts.demoClock}`);
  return opts.mode === 'frozen' ? frozenClock(at) : flowingClock(at);
}
