/**
 * Despacho das notificações de alerta (painel, celular e SMS) e escalonamento (D04).
 *
 * As notificações nascem como `scheduled` com o horário em que devem sair. Este módulo é
 * chamado logo depois da criação do alerta (as imediatas) e a cada segundo pela tarefa de
 * escalonamento (as agendadas). O banco é a fonte da verdade: se o processo cair, as pendentes
 * saem na próxima volta. Cada notificação é "reservada" com um UPDATE condicional, então duas
 * execuções simultâneas nunca enviam a mesma notificação.
 */
import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { alertPushText, alertSmsText, type PushPayload } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { lockAlert } from '../db/locks.js';
import {
  alertEvents,
  alertNotifications,
  alerts,
  contacts,
  elders,
  pushSubscriptions,
  type AlertNotificationRow,
  type AlertRow,
  type ElderRow,
} from '../db/schema.js';

type NotificationOutcome = { status: AlertNotificationRow['status']; error?: string | null; providerRef?: string | null; deliveredAt?: Date | null };

export function alertUrl(ctx: AppContext, alertId: string): string {
  return `${ctx.config.APP_URL.replace(/\/+$/, '')}/alertas/${alertId}`;
}

export function alertPushPayload(ctx: AppContext, alert: AlertRow, elder: ElderRow): PushPayload {
  const { title, body } = alertPushText({
    name: elder.name,
    shortName: elder.shortName,
    pronoun: elder.pronoun,
    trigger: alert.trigger,
    triggeredAt: alert.triggeredAt,
    tz: ctx.config.APP_TIMEZONE,
  });
  return {
    kind: 'alert',
    title: alert.testMode ? `[Teste] ${title}` : title,
    body,
    url: alertUrl(ctx, alert.id),
    tag: `alert-${alert.id}`,
    critical: !alert.testMode,
    alertId: alert.id,
    sentAt: ctx.clock.nowMs(),
  };
}

/** Envia um push para todas as assinaturas de um usuário. Remove as expiradas. */
export async function pushToUser(
  ctx: AppContext,
  userId: string,
  payload: PushPayload,
  opts: { urgency: 'high' | 'normal'; ttlS: number; topic?: string },
): Promise<{ sent: number; failed: number; error: string | null; noSubscriptions: boolean }> {
  if (!ctx.push.enabled) return { sent: 0, failed: 0, error: 'push_not_configured', noSubscriptions: false };
  const subs = await ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  if (subs.length === 0) return { sent: 0, failed: 0, error: 'no_subscriptions', noSubscriptions: true };
  // em paralelo: um aparelho que não responde não atrasa os outros nem o escalonamento
  const results = await Promise.all(
    subs.map(async (s) => {
      const res = await ctx.push.send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, payload, opts);
      if (res.ok) {
        await ctx.db.update(pushSubscriptions).set({ lastSuccessAt: ctx.clock.now(), failureCount: 0 }).where(eq(pushSubscriptions.id, s.id));
        return null;
      }
      if (res.gone) {
        await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      } else {
        await ctx.db
          .update(pushSubscriptions)
          .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
          .where(eq(pushSubscriptions.id, s.id));
      }
      return res.error ?? 'push_failed';
    }),
  );
  const errors = results.filter((e): e is string => e !== null);
  const sent = results.length - errors.length;
  const failed = errors.length;
  const lastError = errors.at(-1) ?? null;
  return { sent, failed, error: sent > 0 ? null : lastError, noSubscriptions: false };
}

async function userAlreadyOpened(ctx: AppContext, alertId: string, userId: string): Promise<boolean> {
  const rows = await ctx.db
    .select({ id: alertEvents.id })
    .from(alertEvents)
    .where(and(eq(alertEvents.alertId, alertId), eq(alertEvents.type, 'opened'), eq(alertEvents.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

async function deliver(ctx: AppContext, n: AlertNotificationRow, alert: AlertRow, elder: ElderRow, now: Date): Promise<NotificationOutcome> {
  switch (n.channel) {
    case 'panel':
      // O painel recebe o alerta pelo SSE; a entrega é confirmada quando o painel exibe (D13).
      return { status: 'sent' };
    case 'push': {
      if (!n.userId) return { status: 'skipped', error: 'no_account' };
      if (n.escalation && (await userAlreadyOpened(ctx, alert.id, n.userId))) return { status: 'skipped', error: 'already_seen' };
      const res = await pushToUser(ctx, n.userId, alertPushPayload(ctx, alert, elder), {
        urgency: 'high',
        ttlS: 15 * 60,
        topic: `alert-${alert.id}`,
      });
      if (res.sent > 0) return { status: 'sent' };
      if (res.error === 'push_not_configured' || res.noSubscriptions) return { status: 'skipped', error: res.error };
      return { status: 'failed', error: res.error };
    }
    case 'sms': {
      const [c] = n.contactId ? await ctx.db.select().from(contacts).where(eq(contacts.id, n.contactId)) : [];
      const phone = c?.phone;
      if (!phone) return { status: 'skipped', error: 'no_phone' };
      const text = alertSmsText({
        name: elder.name,
        shortName: elder.shortName,
        pronoun: elder.pronoun,
        trigger: alert.trigger,
        triggeredAt: alert.triggeredAt,
        addressLine: elder.addressLine,
        accessNotesShort: elder.accessNotesShort,
        tz: ctx.config.APP_TIMEZONE,
      });
      const callback = ctx.config.apiPublicUrl.startsWith('https://')
        ? `${ctx.config.apiPublicUrl}/api/webhooks/twilio/status`
        : undefined;
      const res = await ctx.sms.send(phone, alert.testMode ? `[Teste] ${text}` : text, callback ? { statusCallbackUrl: callback } : {});
      if (!res.ok) return { status: 'failed', error: res.error ?? 'sms_failed' };
      if (res.skipped) return { status: 'skipped', error: 'sms_not_configured' };
      if (res.deliveredAfterMs !== undefined) {
        return { status: 'delivered', providerRef: res.ref ?? null, deliveredAt: new Date(now.getTime() + res.deliveredAfterMs) };
      }
      return { status: 'sent', providerRef: res.ref ?? null };
    }
  }
}

/**
 * Envia as notificações vencidas. Retorna quantas foram processadas.
 * `alertId` restringe a um alerta (usado logo após criar o alerta).
 */
export async function dispatchDueNotifications(ctx: AppContext, opts: { alertId?: string; limit?: number } = {}): Promise<number> {
  const now = ctx.clock.now();
  const conds = [eq(alertNotifications.status, 'scheduled'), lte(alertNotifications.scheduledAt, now)];
  if (opts.alertId) conds.push(eq(alertNotifications.alertId, opts.alertId));
  const due = await ctx.db
    .select()
    .from(alertNotifications)
    .where(and(...conds))
    .orderBy(asc(alertNotifications.scheduledAt), asc(alertNotifications.id))
    .limit(opts.limit ?? 200);
  if (due.length === 0) return 0;

  const alertIds = [...new Set(due.map((n) => n.alertId))];
  const alertRows = await ctx.db
    .select({ alert: alerts, elder: elders })
    .from(alerts)
    .innerJoin(elders, eq(elders.id, alerts.elderId))
    .where(inArray(alerts.id, alertIds));
  const byAlert = new Map(alertRows.map((r) => [r.alert.id, r]));
  const touched = new Map<string, AlertRow>();
  let processed = 0;

  for (const n of due) {
    const pair = byAlert.get(n.alertId);
    if (!pair) continue;
    const { alert, elder } = pair;
    const shouldCancel = alert.status !== 'open' || (n.escalation && alert.ackAt !== null);
    if (shouldCancel) {
      await ctx.db
        .update(alertNotifications)
        .set({ status: 'cancelled' })
        .where(and(eq(alertNotifications.id, n.id), eq(alertNotifications.status, 'scheduled')));
      processed += 1;
      continue;
    }
    // reserva: só um despachante envia esta notificação
    const claimed = await ctx.db
      .update(alertNotifications)
      .set({ status: 'sent', sentAt: now })
      .where(and(eq(alertNotifications.id, n.id), eq(alertNotifications.status, 'scheduled')))
      .returning({ id: alertNotifications.id });
    if (claimed.length === 0) continue;
    processed += 1;
    touched.set(alert.id, alert);

    // linha do tempo: um evento por destinatário (não por canal). A trava do alerta impede que dois
    // despachantes simultâneos (logo após o alerta e a tarefa de 1 s) criem o mesmo evento duas vezes.
    const evType = n.escalation ? 'escalated' : 'notified';
    const who = n.contactId ? eq(alertEvents.contactId, n.contactId) : n.userId ? eq(alertEvents.userId, n.userId) : undefined;
    if (who) {
      await ctx.db.transaction(async (tx) => {
        await lockAlert(tx, alert.id);
        const existing = await tx
          .select({ id: alertEvents.id, data: alertEvents.data })
          .from(alertEvents)
          .where(and(eq(alertEvents.alertId, alert.id), eq(alertEvents.type, evType), who))
          .limit(1);
        if (existing.length === 0) {
          await tx.insert(alertEvents).values({
            alertId: alert.id,
            type: evType,
            at: now,
            userId: n.userId,
            contactId: n.contactId,
            data: { channels: [n.channel], name: n.contactName },
          });
        } else {
          const prev = (existing[0]!.data.channels as string[] | undefined) ?? [];
          if (!prev.includes(n.channel)) {
            await tx
              .update(alertEvents)
              .set({ data: { ...existing[0]!.data, channels: [...prev, n.channel] } })
              .where(eq(alertEvents.id, existing[0]!.id));
          }
        }
      });
    }

    let outcome: NotificationOutcome;
    try {
      outcome = await deliver(ctx, n, alert, elder, now);
    } catch (err) {
      ctx.log.error({ err, notificationId: n.id }, 'Falha ao enviar notificação');
      outcome = { status: 'failed', error: (err as Error).message.slice(0, 200) };
    }
    if (outcome.status !== 'sent' || outcome.providerRef || outcome.error) {
      await ctx.db
        .update(alertNotifications)
        .set({
          status: outcome.status,
          error: outcome.error ?? null,
          providerRef: outcome.providerRef ?? null,
          deliveredAt: outcome.deliveredAt ?? null,
        })
        .where(eq(alertNotifications.id, n.id));
    }
  }

  for (const a of touched.values()) {
    // alertas em modo de teste só aparecem para administradores (D18)
    ctx.bus.publish({ type: 'alert', alertId: a.id, elderId: a.elderId, change: 'updated' }, a.elderId, { adminOnly: a.testMode });
  }
  return processed;
}

/** Confirmação de entrega vinda do provedor de SMS (webhook). */
export async function markSmsDelivery(
  ctx: AppContext,
  providerRef: string,
  status: 'delivered' | 'failed',
  error?: string,
): Promise<boolean> {
  const rows = await ctx.db
    .update(alertNotifications)
    .set(
      status === 'delivered'
        ? { status: 'delivered', deliveredAt: ctx.clock.now() }
        : { status: 'failed', error: error ?? 'sms_undelivered' },
    )
    .where(
      and(
        eq(alertNotifications.providerRef, providerRef),
        eq(alertNotifications.channel, 'sms'),
        inArray(alertNotifications.status, ['sent', 'delivered']),
      ),
    )
    .returning({ alertId: alertNotifications.alertId });
  for (const r of rows) {
    const [a] = await ctx.db.select({ elderId: alerts.elderId, testMode: alerts.testMode }).from(alerts).where(eq(alerts.id, r.alertId));
    if (a) ctx.bus.publish({ type: 'alert', alertId: r.alertId, elderId: a.elderId, change: 'updated' }, a.elderId, { adminOnly: a.testMode });
  }
  return rows.length > 0;
}

/** Notificações agendadas que ainda vão sair (para "avisamos o Pedro às 14:33:20"). */
export async function pendingEscalations(ctx: AppContext, alertId: string) {
  return ctx.db
    .select()
    .from(alertNotifications)
    .where(
      and(
        eq(alertNotifications.alertId, alertId),
        eq(alertNotifications.status, 'scheduled'),
        eq(alertNotifications.escalation, true),
        isNotNull(alertNotifications.scheduledAt),
      ),
    )
    .orderBy(asc(alertNotifications.scheduledAt));
}
