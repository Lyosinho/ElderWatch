import { describe, expect, it } from 'vitest';
import { DeviceClock } from '../src/clock.js';
import { BatteryModel, PhysiologyModel, WifiModel, pctToMv } from '../src/models.js';
import { createRng } from '../src/random.js';

const HOUR = 3_600_000;

describe('bateria', () => {
  it('descarrega ~2,2%/h por padrão e mais rápido durante alerta', () => {
    const b = new BatteryModel({ pct: 64 });
    b.advance(HOUR);
    expect(b.exact).toBeCloseTo(61.8, 5);
    b.advance(HOUR, true);
    expect(b.exact).toBeCloseTo(61.8 - 2.2 * 1.6, 5);
    expect(b.charging).toBe(false);
  });

  it('carrega e informa carregando até encher', () => {
    const b = new BatteryModel({ pct: 18, plugged: true });
    expect(b.charging).toBe(true);
    b.advance(10 * HOUR);
    expect(b.pct).toBe(100);
    expect(b.charging).toBe(false);
  });

  it('sem o pino de carga ligado, charging vai como null', () => {
    expect(new BatteryModel({ chargePinWired: false }).charging).toBeNull();
  });

  it('a curva de tensão é crescente e cobre 3,3–4,2 V', () => {
    let prev = 0;
    for (let p = 0; p <= 100; p += 5) {
      const mv = pctToMv(p);
      expect(mv).toBeGreaterThanOrEqual(prev);
      prev = mv;
    }
    expect(pctToMv(0)).toBe(3300);
    expect(pctToMv(100)).toBe(4200);
  });
});

describe('Wi-Fi', () => {
  it('oscila perto da média e dentro dos limites', () => {
    const w = new WifiModel('Souza_Casa', -58, createRng(1));
    const values = Array.from({ length: 500 }, () => w.step());
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    expect(avg).toBeGreaterThan(-63);
    expect(avg).toBeLessThan(-53);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-92);
    expect(Math.max(...values)).toBeLessThanOrEqual(-35);
  });
});

describe('fisiologia', () => {
  const at = (h: number) => Date.UTC(2026, 8, 27, h + 3, 0, 0); // horário de Brasília

  it('batimentos ficam perto da média da pessoa, mais baixos de madrugada', () => {
    const p = new PhysiologyModel(createRng(7), { hrBase: 72, exercise: false });
    const day = Array.from({ length: 200 }, () => p.sample(at(15), 600_000, false).hr);
    const night = Array.from({ length: 200 }, () => p.sample(at(3), 600_000, false).hr);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(day)).toBeGreaterThan(70);
    expect(mean(day)).toBeLessThan(78);
    expect(mean(night)).toBeLessThan(mean(day) - 4);
  });

  it('depois de uma queda os batimentos sobem para perto de 118 e voltam devagar', () => {
    const p = new PhysiologyModel(createRng(3), { hrBase: 72, exercise: false });
    p.startStress('fall');
    let hr = 0;
    for (let i = 0; i < 6; i++) hr = p.sample(at(14), 20_000, false).hr;
    expect(hr).toBeGreaterThan(105);
    p.releaseStress();
    const after = p.sample(at(15), 60 * 60_000, false).hr;
    expect(after).toBeLessThan(90);
  });

  it('oxigenação fica em faixa plausível', () => {
    const p = new PhysiologyModel(createRng(5), { spo2Base: 97 });
    for (let i = 0; i < 300; i++) {
      const s = p.sample(at(10), 600_000, i % 2 === 0);
      expect(s.spo2).toBeGreaterThanOrEqual(85);
      expect(s.spo2).toBeLessThanOrEqual(100);
      expect(s.q).toBeGreaterThan(0);
      expect(s.q).toBeLessThanOrEqual(1);
    }
  });
});

describe('relógio (D12)', () => {
  it('sem SNTP começa sem hora e acerta pelo servidor', () => {
    let real = 1_000_000;
    const c = new DeviceClock({ ntp: false, realNow: () => real });
    expect(c.isSynced).toBe(false);
    expect(c.now()).toBe(0);
    real += 5_000;
    expect(c.applyServerTime(1_790_530_200_000, 100)).toBe(true);
    expect(c.now()).toBe(1_790_530_200_050);
    expect(c.uptimeToEpoch(1_000)).toBe(1_790_530_200_050 - 4_000);
  });

  it('corrige desvio maior que 2 s quando não há SNTP; com SNTP confia no próprio relógio', () => {
    let real = 0;
    const noNtp = new DeviceClock({ ntp: false, realNow: () => real });
    noNtp.applyServerTime(10_000);
    real = 1_000;
    expect(noNtp.applyServerTime(20_000)).toBe(true); // 9 s de diferença
    expect(noNtp.now()).toBe(20_000);
    expect(noNtp.applyServerTime(20_500)).toBe(false); // dentro da tolerância

    const ntp = new DeviceClock({ ntp: true, realNow: () => real });
    expect(ntp.applyServerTime(999_999_999)).toBe(false);
    expect(ntp.now()).toBe(real);
  });

  it('perde a hora ao reiniciar quando não há SNTP', () => {
    const c = new DeviceClock({ ntp: false });
    c.applyServerTime(Date.now());
    expect(c.isSynced).toBe(true);
    c.reboot();
    expect(c.isSynced).toBe(false);
  });
});
