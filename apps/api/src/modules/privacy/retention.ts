/**
 * Retenção (RN07, LGPD art. 15): leituras de saúde por no máximo 90 dias; telemetria por 30 dias;
 * eventos brutos da pulseira por 90 dias; alertas encerrados, avisos terminados e auditoria por
 * 12 meses; sessões expiradas.
 */
import { lt } from 'drizzle-orm';
import { DEFAULTS } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { alerts, auditLogs, deviceEvents, deviceHeartbeats, notices, readings } from '../../db/schema.js';
import { purgeExpiredSessions } from '../../auth/sessions.js';
import { DAY } from '../../lib/time.js';

export interface RetentionResult {
  readings: number;
  heartbeats: number;
  deviceEvents: number;
  alerts: number;
  notices: number;
  auditLogs: number;
  sessions: number;
}

export async function retentionTick(ctx: AppContext): Promise<RetentionResult> {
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
  const historyCutoff = new Date(now - DEFAULTS.historyRetentionDays * DAY);
  // alerta aberto não tem closedAt e fica; a linha do tempo e os avisos de envio saem junto (cascade)
  const a = await ctx.db.delete(alerts).where(lt(alerts.closedAt, historyCutoff)).returning({ id: alerts.id });
  const n = await ctx.db.delete(notices).where(lt(notices.endedAt, historyCutoff)).returning({ id: notices.id });
  const l = await ctx.db
    .delete(auditLogs)
    .where(lt(auditLogs.at, new Date(now - DEFAULTS.auditRetentionDays * DAY)))
    .returning({ id: auditLogs.id });
  const s = await purgeExpiredSessions(ctx);
  const result: RetentionResult = {
    readings: r.length,
    heartbeats: h.length,
    deviceEvents: e.length,
    alerts: a.length,
    notices: n.length,
    auditLogs: l.length,
    sessions: s,
  };
  if (Object.values(result).some((count) => count > 0)) {
    ctx.log.info({ retention: result }, 'Retenção aplicada');
  }
  return result;
}
