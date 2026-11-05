/**
 * Consultas de alertas: detalhe (slides 5, 6 e 9), ativos e histórico (slide 8, RF13).
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte } from 'drizzle-orm';
import {
  median,
  periodOf,
  type AlertDetail,
  type AlertSummary,
  type AlertTrigger,
  type HistoryQuery,
  type HistoryResponse,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import {
  alertEvents,
  alertNotifications,
  alerts,
  contacts,
  devices,
  elders,
  readings,
  type AlertRow,
  type ElderRow,
} from '../../db/schema.js';
import { isAdmin, listAccessibleElders, type AuthUser } from '../../auth/access.js';
import { notFound } from '../../errors.js';
import { DAY, floorMinute, MINUTE, monthRange } from '../../lib/time.js';
import { alertSummary, alertUserIds, deviceState, elderRef, loadUsers, userRef } from '../serializers.js';
import { getAlertForUser } from './engine.js';

const CHANNEL_ORDER = { panel: 0, push: 1, sms: 2 } as const;

export async function getAlertDetail(ctx: AppContext, user: AuthUser, alertId: string): Promise<AlertDetail> {
  const db = ctx.db;
  const a = await getAlertForUser(db, user, alertId);
  const [elder] = await db.select().from(elders).where(eq(elders.id, a.elderId));
  if (!elder) throw notFound('Alerta não encontrado.');
  const now = ctx.clock.now();
  const device = a.deviceId ? ((await db.select().from(devices).where(eq(devices.id, a.deviceId)))[0] ?? null) : null;

  const timeline = await db
    .select()
    .from(alertEvents)
    .where(eq(alertEvents.alertId, a.id))
    .orderBy(asc(alertEvents.at), asc(alertEvents.id));
  const notifs = await db.select().from(alertNotifications).where(eq(alertNotifications.alertId, a.id));
  const contactIds = [...new Set([...notifs.map((n) => n.contactId), ...timeline.map((t) => t.contactId)].filter((x): x is string => !!x))];
  const contactRows = contactIds.length
    ? await db.select({ id: contacts.id, name: contacts.name, position: contacts.position }).from(contacts).where(inArray(contacts.id, contactIds))
    : [];
  const contactById = new Map(contactRows.map((c) => [c.id, c]));
  const users = await loadUsers(db, [...alertUserIds(a), ...timeline.map((t) => t.userId), ...notifs.map((n) => n.userId)]);

  notifs.sort(
    (x, y) =>
      x.scheduledAt.getTime() - y.scheduledAt.getTime() ||
      (contactById.get(x.contactId ?? '')?.position ?? 99) - (contactById.get(y.contactId ?? '')?.position ?? 99) ||
      x.contactName.localeCompare(y.contactName) ||
      CHANNEL_ORDER[x.channel] - CHANNEL_ORDER[y.channel],
  );

  // Janela de leituras: 7 min antes do gatilho até agora (ou até o fim do alerta).
  const from = floorMinute(new Date(a.triggeredAt.getTime() - 7 * MINUTE));
  const end = a.status === 'open' ? now : (a.closedAt ?? (a.cancelledAt ? new Date(a.cancelledAt.getTime() + 2 * MINUTE) : now));
  const to = end > now ? now : end;
  const windowReadings = await db
    .select({ t: readings.measuredAt, hr: readings.hr, spo2: readings.spo2 })
    .from(readings)
    .where(and(eq(readings.elderId, a.elderId), gte(readings.measuredAt, from), lte(readings.measuredAt, to)))
    .orderBy(asc(readings.measuredAt));

  const [before] = await db
    .select({ hr: readings.hr })
    .from(readings)
    .where(
      and(
        eq(readings.elderId, a.elderId),
        isNotNull(readings.hr),
        lt(readings.measuredAt, a.triggeredAt),
        gte(readings.measuredAt, new Date(a.triggeredAt.getTime() - 30 * MINUTE)),
      ),
    )
    .orderBy(desc(readings.measuredAt))
    .limit(1);
  const latestHr = await latestOf(ctx, a.elderId, 'hr', to);
  const latestSpo2 = await latestOf(ctx, a.elderId, 'spo2', to);

  const next =
    a.status === 'open' && !a.ackAt
      ? notifs
          .filter((n) => n.status === 'scheduled' && n.escalation)
          .sort((x, y) => x.scheduledAt.getTime() - y.scheduledAt.getTime())[0]
      : undefined;

  const summary = alertSummary(a, elder, users);
  return {
    ...summary,
    elder: {
      ...elderRef(elder),
      phone: elder.phone,
      livingSituation: elder.livingSituation,
      addressLine: elder.addressLine,
      district: elder.district,
      city: elder.city,
      accessNotes: elder.accessNotes,
      accessNotesShort: elder.accessNotesShort,
      homeWifiSsid: elder.homeWifiSsid,
      hrNormalMin: elder.hrNormalMin,
      hrNormalMax: elder.hrNormalMax,
      spo2NormalMin: elder.spo2NormalMin,
    },
    device: device ? deviceState(device, now) : null,
    measurements: {
      impactG: a.impactG,
      impactThresholdG: a.impactThresholdG,
      freeFallMs: a.freeFallMs,
      orientationDeg: a.orientationChangeDeg,
      // a pulseira manda a última frequência medida antes do gatilho; sem ela, usa a última leitura salva
      hrBefore: a.hrAtTrigger ?? before?.hr ?? null,
      latestHr: latestHr ? { bpm: latestHr.value, at: latestHr.at.toISOString() } : null,
      latestSpo2: latestSpo2 ? { pct: latestSpo2.value, at: latestSpo2.at.toISOString() } : null,
      stillSince: a.stillSince?.toISOString() ?? null,
      movedAt: a.movedAt && a.movedAt <= now ? a.movedAt.toISOString() : null,
    },
    readings: windowReadings.map((r) => ({ t: r.t.getTime(), hr: r.hr, spo2: r.spo2 })),
    timeline: timeline.map((t) => {
      const u = t.userId ? users.get(t.userId) : undefined;
      const c = t.contactId ? contactById.get(t.contactId) : undefined;
      return {
        id: String(t.id),
        type: t.type,
        at: t.at.toISOString(),
        user: u ? userRef(u) : null,
        contact: c ? { id: c.id, name: c.name } : null,
        data: t.data,
      };
    }),
    notifications: notifs.map((n) => ({
      id: n.id,
      contactId: n.contactId,
      userId: n.userId,
      name: n.contactName,
      isMe: !!n.userId && n.userId === user.id,
      channel: n.channel,
      status: n.status,
      escalation: n.escalation,
      scheduledAt: n.scheduledAt.toISOString(),
      sentAt: n.sentAt?.toISOString() ?? null,
      deliveredAt: n.deliveredAt?.toISOString() ?? null,
      openedAt: n.openedAt?.toISOString() ?? null,
    })),
    nextEscalation: next ? { contactId: next.contactId, name: next.contactName, at: next.scheduledAt.toISOString() } : null,
    latency: {
      deviceToServerMs: a.windowEndedAt ? Math.max(0, a.receivedAt.getTime() - a.windowEndedAt.getTime()) : null,
      serverToPanelMs: a.displayedAt ? Math.max(0, a.displayedAt.getTime() - a.receivedAt.getTime()) : null,
    },
  };
}

async function latestOf(ctx: AppContext, elderId: string, field: 'hr' | 'spo2', to: Date) {
  const col = field === 'hr' ? readings.hr : readings.spo2;
  const [r] = await ctx.db
    .select({ v: col, at: readings.measuredAt })
    .from(readings)
    .where(and(eq(readings.elderId, elderId), isNotNull(col), lte(readings.measuredAt, to), gte(readings.measuredAt, new Date(to.getTime() - DAY))))
    .orderBy(desc(readings.measuredAt))
    .limit(1);
  return r && r.v !== null ? { value: r.v, at: r.at } : null;
}

export async function listActiveAlerts(ctx: AppContext, user: AuthUser): Promise<AlertSummary[]> {
  const elderRows = await listAccessibleElders(ctx.db, user);
  if (elderRows.length === 0) return [];
  const byId = new Map(elderRows.map((e) => [e.id, e]));
  const now = ctx.clock.now();
  const conds = [inArray(alerts.elderId, [...byId.keys()]), eq(alerts.status, 'open'), lte(alerts.receivedAt, now)];
  if (!isAdmin(user)) conds.push(eq(alerts.testMode, false)); // D18: modo de teste só para administradores
  const rows = await ctx.db
    .select()
    .from(alerts)
    .where(and(...conds))
    .orderBy(asc(alerts.receivedAt));
  const users = await loadUsers(ctx.db, rows.flatMap(alertUserIds));
  return rows.map((a) => alertSummary(a, byId.get(a.elderId)!, users));
}

export interface HistoryData {
  response: HistoryResponse;
  rows: Array<{ alert: AlertRow; elder: ElderRow }>;
}

/** Histórico de alertas do período (mês ou últimos 7 dias), mais recentes primeiro. */
export async function getHistory(ctx: AppContext, user: AuthUser, q: HistoryQuery): Promise<HistoryData> {
  const now = ctx.clock.now();
  const tz = ctx.config.APP_TIMEZONE;
  const period = q.period ?? periodOf(now, tz);
  const range = period === 'last7' ? { from: new Date(now.getTime() - 7 * DAY), to: now } : monthRange(period, tz);
  const accessible = await listAccessibleElders(ctx.db, user);
  const byId = new Map(accessible.map((e) => [e.id, e]));
  let elderIds = [...byId.keys()];
  if (q.elderId) {
    if (!byId.has(q.elderId)) throw notFound('Pessoa não encontrada.');
    elderIds = [q.elderId];
  }
  // não mostra o que ainda "não aconteceu" no relógio do servidor (relevante com DEMO_CLOCK)
  const upper = range.to < now ? range.to : new Date(now.getTime() + 1);
  let rows: AlertRow[] = [];
  if (elderIds.length) {
    const conds = [inArray(alerts.elderId, elderIds), gte(alerts.triggeredAt, range.from), lt(alerts.triggeredAt, upper)];
    if (q.trigger) conds.push(eq(alerts.trigger, q.trigger as AlertTrigger));
    if (!isAdmin(user)) conds.push(eq(alerts.testMode, false));
    rows = await ctx.db.select().from(alerts).where(and(...conds)).orderBy(desc(alerts.triggeredAt));
  }
  const users = await loadUsers(ctx.db, rows.flatMap(alertUserIds));
  const summaries = rows.map((a) => alertSummary(a, byId.get(a.elderId)!, users));
  const responded = summaries.filter((s) => s.responseMs !== null);
  const med = median(responded.map((s) => s.responseMs!));
  return {
    response: {
      serverTime: now.toISOString(),
      period,
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      people: accessible.map(elderRef),
      rows: summaries,
      summary: {
        total: summaries.length,
        cancelled: summaries.filter((s) => s.status === 'cancelled').length,
        responded: responded.length,
        medianResponseMs: med === null ? null : Math.round(med),
      },
    },
    rows: rows.map((a) => ({ alert: a, elder: byId.get(a.elderId)! })),
  };
}
