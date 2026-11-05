/**
 * Dados de demonstração:
 * - `slides`: o dia dos slides (27/09/2026) até o horário pedido — reproduz as telas exatamente;
 * - `demo`: o mesmo roteiro deslocado para hoje, cortado no horário atual.
 */
import { sql } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { startOfDay } from '../lib/time.js';
import { seedScenario, type SeedSummary } from './scenario.js';

export const SLIDES_DAY = '2026-09-27';
/** Horário padrão do roteiro: depois de tudo (histórico do slide 8). */
export const SLIDES_DEFAULT_TIME = '18:00:00';

export async function isDatabaseEmpty(db: Db): Promise<boolean> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(users);
  return (r?.n ?? 0) === 0;
}

/** Aceita ISO completo ou "HH:MM[:SS]" (horário de Brasília em 27/09/2026). */
export function resolveSlidesAt(input?: string | null): Date {
  const v = (input ?? '').trim();
  if (!v) return new Date(`${SLIDES_DAY}T${SLIDES_DEFAULT_TIME}-03:00`);
  if (/^\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(v)) {
    const full = v.length === 5 ? `${v}:00` : v;
    return new Date(`${SLIDES_DAY}T${full}-03:00`);
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`Horário inválido para o roteiro: ${v}`);
  return d;
}

export async function runSeed(ctx: AppContext, kind: 'demo' | 'slides', at: Date): Promise<SeedSummary> {
  if (kind === 'slides') return seedScenario(ctx, { shiftMs: 0, cutoff: at });
  // demonstração relativa a hoje: o dia do roteiro vira o dia atual
  const tz = ctx.config.APP_TIMEZONE;
  const shiftMs = startOfDay(at, tz).getTime() - startOfDay(new Date(`${SLIDES_DAY}T12:00:00-03:00`), tz).getTime();
  return seedScenario(ctx, { shiftMs, cutoff: at });
}

export type { SeedSummary };
