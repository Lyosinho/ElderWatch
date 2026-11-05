/**
 * Avisos do resumo do dia (bateria baixa, fora do pulso, sem sinal, firmware) e os pushes
 * correspondentes (docs/ARQUITETURA.md, "Avisos").
 */
import { and, desc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import {
  DEFAULTS,
  batteryLowPushText,
  offlinePushText,
  type NoticeType,
  type PushPayload,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import { contacts, devices, elders, notices, type DeviceRow, type ElderRow, type NoticeRow } from '../../db/schema.js';
import { pushToUser } from '../../notifications/dispatcher.js';
import { usersWithAccess } from '../../auth/access.js';

export async function createNotice(
  ctx: AppContext,
  db: DbOrTx,
  n: { elderId: string; deviceId: string | null; type: NoticeType; at: Date; data?: Record<string, unknown>; endedAt?: Date | null },
): Promise<NoticeRow> {
  const [row] = await db
    .insert(notices)
    .values({ id: ctx.newId(), elderId: n.elderId, deviceId: n.deviceId, type: n.type, at: n.at, endedAt: n.endedAt ?? null, data: n.data ?? {} })
    .returning();
  return row!;
}

/** Push de aviso para quem recebe alertas desta pessoa pelo celular. */
export async function pushNoticeToContacts(
  ctx: AppContext,
  elder: ElderRow,
  content: { title: string; body: string },
  tag: string,
): Promise<void> {
  if (!ctx.push.enabled) return;
  const rows = await ctx.db
    .select({ userId: contacts.userId, channels: contacts.channels })
    .from(contacts)
    .where(and(eq(contacts.elderId, elder.id), eq(contacts.active, true), isNotNull(contacts.userId)));
  const candidates = [...new Set(rows.filter((r) => r.channels.includes('push')).map((r) => r.userId!))];
  const allowed = await usersWithAccess(ctx.db, elder.id, candidates);
  const userIds = candidates.filter((id) => allowed.has(id));
  const payload: PushPayload = {
    kind: 'notice',
    title: content.title,
    body: content.body,
    url: `${ctx.config.APP_URL.replace(/\/+$/, '')}/pessoas/${elder.id}`,
    tag,
    critical: false,
    sentAt: ctx.clock.nowMs(),
  };
  for (const userId of userIds) {
    try {
      await pushToUser(ctx, userId, payload, { urgency: 'normal', ttlS: 3600, topic: tag });
    } catch (err) {
      ctx.log.warn({ err, userId }, 'Falha ao enviar push de aviso');
    }
  }
}

export function batteryLowPush(ctx: AppContext, elder: ElderRow, pct: number) {
  return batteryLowPushText(elder, pct, ctx.clock.now(), ctx.config.APP_TIMEZONE);
}

/**
 * Pulseiras ativas sem telemetria há mais de 5 min: emite "sem sinal" uma vez (D20).
 * Retorna quantas pulseiras foram marcadas.
 */
export async function offlineTick(ctx: AppContext): Promise<number> {
  const now = ctx.clock.now();
  const limit = new Date(now.getTime() - DEFAULTS.offlineAfterS * 1000);
  const stale = await ctx.db
    .select({ device: devices, elder: elders })
    .from(devices)
    .innerJoin(elders, eq(elders.id, devices.elderId))
    .where(
      and(
        eq(devices.status, 'active'),
        isNull(devices.offlineNotifiedAt),
        isNotNull(devices.lastSeenAt),
        lt(devices.lastSeenAt, limit),
      ),
    );
  let count = 0;
  for (const { device, elder } of stale) {
    const marked = await ctx.db
      .update(devices)
      .set({ offlineNotifiedAt: now })
      .where(and(eq(devices.id, device.id), isNull(devices.offlineNotifiedAt)))
      .returning({ id: devices.id });
    if (marked.length === 0) continue;
    count += 1;
    await createNotice(ctx, ctx.db, {
      elderId: elder.id,
      deviceId: device.id,
      type: 'device_offline',
      at: device.lastSeenAt!,
      data: { detectedAt: now.toISOString(), lastSeenAt: device.lastSeenAt!.toISOString() },
    });
    ctx.bus.publish({ type: 'feed', elderId: elder.id }, elder.id);
    ctx.bus.publish({ type: 'person', elderId: elder.id }, elder.id);
    ctx.bus.publish({ type: 'device', deviceId: device.id, elderId: elder.id }, elder.id);
    await pushNoticeToContacts(ctx, elder, offlinePushText(elder, now.getTime() - device.lastSeenAt!.getTime()), `offline-${device.id}`);
  }
  return count;
}

/** Fecha o aviso "fora do pulso" aberto, registrando a duração. */
export async function closeOffWristNotice(db: DbOrTx, deviceId: string, at: Date): Promise<void> {
  const [open] = await db
    .select()
    .from(notices)
    .where(and(eq(notices.deviceId, deviceId), eq(notices.type, 'off_wrist'), isNull(notices.endedAt)))
    .orderBy(desc(notices.at))
    .limit(1);
  if (!open) return;
  await db
    .update(notices)
    .set({ endedAt: at, data: { ...open.data, durationMs: Math.max(0, at.getTime() - open.at.getTime()) } })
    .where(eq(notices.id, open.id));
}

/** Fecha o aviso "sem sinal" aberto (quando a pulseira volta). */
export async function closeOfflineNotices(db: DbOrTx, deviceIds: string[], at: Date): Promise<void> {
  if (deviceIds.length === 0) return;
  await db
    .update(notices)
    .set({ endedAt: at })
    .where(and(inArray(notices.deviceId, deviceIds), eq(notices.type, 'device_offline'), isNull(notices.endedAt)));
}

export type { DeviceRow };
