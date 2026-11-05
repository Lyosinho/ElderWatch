/**
 * Retenção (RN07): leituras de saúde por no máximo 90 dias; telemetria por 30 dias; eventos
 * brutos da pulseira por 90 dias; sessões expiradas.
 */
import { lt } from 'drizzle-orm';
import { DEFAULTS } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { deviceEvents, deviceHeartbeats, readings } from '../../db/schema.js';
import { purgeExpiredSessions } from '../../auth/sessions.js';
import { DAY } from '../../lib/time.js';

export async function retentionTick(ctx: AppContext): Promise<{ readings: number; heartbeats: number; deviceEvents: number; sessions: number }> {
  const now = ctx.clock.now().getTime();
  const r = await ctx.db
    .delete(readings)
    .where(lt(readings.measuredAt, new Date(now - DEFAULTS.readingsRetentionDays * DAY)))
    .returning({ id: readings.id });
  const h = await ctx.db
    .delete(deviceHeartbeats)
    .where(lt(deviceHeartbeats.receivedAt, new Date(now - DEFAULTS.heartbeatsRetentionDays * DAY)))
    .returning({ id: deviceHeartbeats.id });
  const e = await ctx.db
    .delete(deviceEvents)
    .where(lt(deviceEvents.receivedAt, new Date(now - 90 * DAY)))
    .returning({ id: deviceEvents.id });
  const s = await purgeExpiredSessions(ctx);
  const result = { readings: r.length, heartbeats: h.length, deviceEvents: e.length, sessions: s };
  if (result.readings || result.heartbeats || result.deviceEvents || result.sessions) {
    ctx.log.info({ retention: result }, 'Retenção aplicada');
  }
  return result;
}
