/**
 * Marcas do eixo do tempo dos gráficos de batimentos e oxigenação.
 * No slide 7 o gráfico de 24 h marca 18:00, 22:00, 02:00, 06:00, 10:00 e 14:00 (a cada 4 h,
 * alinhado às 02:00) e o de oxigenação 18:00, 02:00 e 10:00 (a cada 8 h).
 */
import { DEFAULTS, formatDayMonth, formatTime, zonedParts } from '@elderwatch/shared';

const HOUR = 3_600_000;
const DAY = 86_400_000;

/**
 * Horas cheias dentro de [from, to] em que (hora − alinhamento) é múltiplo de `everyHours`,
 * no fuso informado (ex.: a cada 4 h alinhado às 02:00 → 02, 06, 10, 14, 18, 22).
 */
export function hourTicks(from: number, to: number, everyHours: number, alignHour = 2, tz: string = DEFAULTS.timezone): number[] {
  const out: number[] = [];
  let t = Math.ceil(from / HOUR) * HOUR;
  for (; t <= to; t += HOUR) {
    const p = zonedParts(t, tz);
    if (p.minute !== 0) continue; // fusos com meia hora: só horas cheias locais
    if ((((p.hour - alignHour) % everyHours) + everyHours) % everyHours === 0) out.push(t);
  }
  return out;
}

/** Meias-noites locais dentro de [from, to], a cada `everyDays` dias (contando da última). */
export function dayTicks(from: number, to: number, everyDays: number, tz: string = DEFAULTS.timezone): number[] {
  const midnights: number[] = [];
  let t = Math.ceil(from / HOUR) * HOUR;
  for (; t <= to; t += HOUR) {
    const p = zonedParts(t, tz);
    if (p.hour === 0 && p.minute === 0) midnights.push(t);
  }
  const out: number[] = [];
  for (let i = midnights.length - 1; i >= 0; i -= everyDays) out.unshift(midnights[i]!);
  return out;
}

export interface PeriodAxis {
  ticks: number[];
  format: (t: number) => string;
}

/** Marcas adequadas a cada período da página de batimentos (1, 7, 30 ou 90 dias). */
export function periodAxis(from: number, to: number, tz: string = DEFAULTS.timezone): PeriodAxis {
  const span = to - from;
  if (span <= 1.5 * DAY) return { ticks: hourTicks(from, to, 4, 2, tz), format: (t) => formatTime(t, { tz }) };
  if (span <= 10 * DAY) return { ticks: dayTicks(from, to, 1, tz), format: (t) => formatDayMonth(t, tz) };
  if (span <= 40 * DAY) return { ticks: dayTicks(from, to, 5, tz), format: (t) => formatDayMonth(t, tz) };
  return { ticks: dayTicks(from, to, 15, tz), format: (t) => formatDayMonth(t, tz) };
}

/**
 * Domínio do eixo Y em degraus (batimentos de 20 em 20; oxigenação de 4 em 4), sempre
 * incluindo a faixa normal. Ex.: batimentos 61–118 com faixa 60–100 → [60, 120].
 */
export function steppedDomain(values: number[], band: [number, number], step: number, cap?: number): [number, number] {
  const all = [...values, band[0], band[1]];
  // Tolerância de 5% do degrau: um pico de 120,4 bpm não abre uma nova faixa até 140.
  const tol = step * 0.05;
  let lo = Math.floor((Math.min(...all) + tol) / step) * step;
  let hi = Math.ceil((Math.max(...all) - tol) / step) * step;
  if (cap !== undefined) hi = Math.min(hi, cap);
  if (hi <= lo) hi = lo + step;
  if (cap !== undefined && hi === cap && lo > cap - 2 * step) lo = cap - 2 * step;
  return [lo, hi];
}

/** Valores das linhas de grade de `lo` a `hi` a cada `step`. */
export function gridValues([lo, hi]: [number, number], step: number): number[] {
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
