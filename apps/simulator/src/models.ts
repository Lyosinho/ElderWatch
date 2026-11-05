/**
 * Modelos físicos da pulseira virtual: bateria LiPo, Wi-Fi e fisiologia (batimentos e
 * oxigenação). Todos avançam por "tempo simulado" (tempo real × velocidade).
 */
import { zonedParts } from '@elderwatch/shared';
import type { Rng } from './random.js';

// ---------------------------------------------------------------------------
// Bateria
// ---------------------------------------------------------------------------

/** Curva típica de descarga de uma LiPo 3,7 V (porcentagem → milivolts). */
const LIPO_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 3300],
  [5, 3450],
  [10, 3680],
  [20, 3740],
  [30, 3770],
  [40, 3790],
  [50, 3820],
  [60, 3870],
  [70, 3920],
  [80, 3980],
  [90, 4060],
  [100, 4200],
];

/** Tensão estimada (mV) para uma porcentagem de carga. */
export function pctToMv(pct: number): number {
  const p = Math.max(0, Math.min(100, pct));
  for (let i = 1; i < LIPO_CURVE.length; i++) {
    const [p1, v1] = LIPO_CURVE[i]!;
    const [p0, v0] = LIPO_CURVE[i - 1]!;
    if (p <= p1) return Math.round(v0 + ((v1 - v0) * (p - p0)) / (p1 - p0));
  }
  return 4200;
}

export interface BatteryOptions {
  /** Carga inicial (0–100). Padrão 80. */
  pct?: number;
  /** Descarga em %/h fora do alerta. Padrão 2,2 (D07; bateria LiPo 501530). */
  dischargePerHour?: number;
  /** Na tomada? */
  plugged?: boolean;
  /** O pino de carga do TP4056 está ligado ao ESP32? Se não, `charging` vai como null. */
  chargePinWired?: boolean;
}

export class BatteryModel {
  private value: number;
  plugged: boolean;
  readonly dischargePerHour: number;
  readonly chargePinWired: boolean;

  constructor(opts: BatteryOptions = {}) {
    this.value = clamp(opts.pct ?? 80, 0, 100);
    this.plugged = opts.plugged ?? false;
    this.dischargePerHour = opts.dischargePerHour ?? 2.2;
    this.chargePinWired = opts.chargePinWired ?? true;
  }

  /** Avança `simMs` de tempo simulado. Em alerta o rádio trabalha mais (consumo 1,6×). */
  advance(simMs: number, alertMode = false): void {
    const h = simMs / 3_600_000;
    if (this.plugged) {
      // carga rápida até 80%, depois tensão constante (mais lenta)
      const rate = this.value < 80 ? 80 : 30;
      this.value = Math.min(100, this.value + rate * h);
    } else {
      this.value = Math.max(0, this.value - this.dischargePerHour * (alertMode ? 1.6 : 1) * h);
    }
  }

  set(pct: number): void {
    this.value = clamp(pct, 0, 100);
  }

  get exact(): number {
    return this.value;
  }

  /** Porcentagem inteira enviada na telemetria. */
  get pct(): number {
    return Math.round(this.value);
  }

  get mv(): number {
    return pctToMv(this.value);
  }

  /** `true` carregando, `false` fora da tomada ou cheia, `null` sem o pino de carga. */
  get charging(): boolean | null {
    if (!this.chargePinWired) return null;
    return this.plugged && this.value < 100;
  }
}

// ---------------------------------------------------------------------------
// Wi-Fi
// ---------------------------------------------------------------------------

export class WifiModel {
  private current: number;
  constructor(
    public ssid: string,
    private readonly baseRssi: number,
    private readonly rng: Rng,
  ) {
    this.current = baseRssi;
  }

  /** Oscilação natural do sinal (passeio aleatório em torno da média). */
  step(): number {
    const pull = (this.baseRssi - this.current) * 0.3;
    this.current = clamp(this.current + pull + this.rng.gauss(0, 1.4), -92, -35);
    return Math.round(this.current);
  }

  get rssi(): number {
    return Math.round(this.current);
  }
}

// ---------------------------------------------------------------------------
// Fisiologia
// ---------------------------------------------------------------------------

export interface PhysiologyOptions {
  hrBase?: number;
  spo2Base?: number;
  /** Simular caminhadas ocasionais durante o dia (padrão: sim). */
  exercise?: boolean;
  tz?: string;
}

export interface PhysiologySample {
  hr: number;
  spo2: number;
  q: number;
}

/**
 * Batimentos e oxigenação plausíveis para uma pessoa idosa em repouso: média individual,
 * ritmo circadiano (mais baixo de madrugada), ruído correlacionado, caminhadas ocasionais e
 * reação de estresse depois de uma queda ou de um pedido de ajuda.
 */
export class PhysiologyModel {
  readonly hrBase: number;
  readonly spo2Base: number;
  private readonly exerciseEnabled: boolean;
  private readonly tz: string;
  private walk = 0;
  private exercise: { amp: number; remainingMs: number; totalMs: number } | null = null;
  /** Estresse atual (bpm extras) e alvo. */
  private stress = 0;
  private stressTarget = 0;
  private stressHolding = false;

  constructor(
    private readonly rng: Rng,
    opts: PhysiologyOptions = {},
  ) {
    this.hrBase = opts.hrBase ?? 72;
    this.spo2Base = opts.spo2Base ?? 97;
    this.exerciseEnabled = opts.exercise ?? true;
    this.tz = opts.tz ?? 'America/Sao_Paulo';
  }

  /** Reação a um acionamento: queda (+43 bpm, como no slide 5) ou SOS (+14 bpm). */
  startStress(kind: 'fall' | 'sos'): void {
    this.stressTarget = kind === 'fall' ? 43 : 14;
    this.stressHolding = true;
  }

  /** O alerta terminou (ou a pessoa se acalmou): o estresse cai devagar. */
  releaseStress(): void {
    this.stressHolding = false;
    this.stressTarget = 0;
  }

  /** Inicia uma caminhada de `minutes` minutos (simulados). */
  startExercise(minutes = 25, amp = 20): void {
    const ms = minutes * 60_000;
    this.exercise = { amp, remainingMs: ms, totalMs: ms };
  }

  get inExercise(): boolean {
    return this.exercise !== null;
  }

  /**
   * Avança o modelo `simMs` de tempo simulado e devolve uma leitura para o instante
   * `epochMs` (horário de parede, usado para o ritmo circadiano).
   */
  sample(epochMs: number, simMs: number, moving: boolean): PhysiologySample {
    const hour = zonedParts(epochMs, this.tz).hour + zonedParts(epochMs, this.tz).minute / 60;
    // ritmo circadiano: ~+2 bpm à tarde, ~−6 bpm de madrugada
    const circadian = 4 * Math.cos((2 * Math.PI * (hour - 15)) / 24) - 2;

    // ruído correlacionado (AR(1))
    const steps = Math.max(1, Math.min(30, Math.round(simMs / 60_000)));
    for (let i = 0; i < steps; i++) this.walk = 0.85 * this.walk + this.rng.gauss(0, 0.9);

    // caminhadas ocasionais de dia
    if (!this.exercise && this.exerciseEnabled && hour >= 8 && hour < 19 && this.stressTarget === 0) {
      const pPerHour = 0.12;
      if (this.rng.chance(1 - Math.pow(1 - pPerHour, simMs / 3_600_000))) {
        this.startExercise(this.rng.range(15, 40), this.rng.range(12, 24));
      }
    }
    let exerciseBpm = 0;
    if (this.exercise) {
      const e = this.exercise;
      const progress = 1 - e.remainingMs / e.totalMs;
      exerciseBpm = e.amp * Math.sin(Math.PI * Math.min(1, Math.max(0, progress)));
      e.remainingMs -= simMs;
      if (e.remainingMs <= 0) this.exercise = null;
    }

    // estresse: sobe rápido (≈20 s), desce devagar (constante de 12 min)
    if (this.stressHolding) {
      const k = 1 - Math.exp(-simMs / 8_000);
      this.stress += (this.stressTarget - this.stress) * k;
    } else if (this.stress > 0.01) {
      this.stress *= Math.exp(-simMs / 720_000);
    } else {
      this.stress = 0;
    }

    const hr = this.hrBase + circadian + this.walk * 1.6 + this.rng.gauss(0, 0.8) + exerciseBpm + this.stress;
    const nightDip = hour < 6 ? -0.8 : 0;
    const spo2 =
      this.spo2Base + nightDip - (this.stress > 20 ? 2 : this.stress > 5 ? 1 : 0) + this.rng.gauss(0, 0.45);
    const q = clamp((moving ? 0.72 : 0.93) + this.rng.gauss(0, 0.03), 0.3, 1);
    return {
      hr: Math.round(clamp(hr, 35, 210)),
      spo2: Math.round(clamp(spo2, 85, 100)),
      q: Math.round(q * 100) / 100,
    };
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
