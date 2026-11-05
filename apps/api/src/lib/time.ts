/**
 * Conversões de data no fuso do aplicativo. As datas guardadas são instantes UTC; os limites de
 * "hoje" e de "mês" são calculados no fuso configurado (APP_TIMEZONE).
 */
import { zonedParts } from '@elderwatch/shared';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const iso = (d: Date): string => d.toISOString();
export const isoOrNull = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Diferença (ms) entre o horário de parede no fuso e o UTC, no instante dado. */
function offsetMs(at: Date, tz: string): number {
  const p = zonedParts(at, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante UTC correspondente a um horário de parede no fuso. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  tz: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let result = guess - offsetMs(new Date(guess), tz);
  // segunda passada cobre mudanças de horário de verão perto do limite
  result = guess - offsetMs(new Date(result), tz);
  return new Date(result);
}

/** Início do dia (00:00 no fuso) do instante dado. */
export function startOfDay(at: Date, tz: string): Date {
  const p = zonedParts(at, tz);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, 0, tz);
}

/** Intervalo [início, fim) de um mês "YYYY-MM" no fuso. */
export function monthRange(period: string, tz: string): { from: Date; to: Date } {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const from = zonedTimeToUtc(y, m, 1, 0, 0, 0, tz);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const to = zonedTimeToUtc(ny, nm, 1, 0, 0, 0, tz);
  return { from, to };
}

export const maxDate = (a: Date | null, b: Date | null): Date | null => (!a ? b : !b ? a : a > b ? a : b);
export const minDate = (a: Date, b: Date): Date => (a < b ? a : b);

/** Arredonda para baixo até o minuto. */
export const floorMinute = (d: Date): Date => new Date(Math.floor(d.getTime() / MINUTE) * MINUTE);
