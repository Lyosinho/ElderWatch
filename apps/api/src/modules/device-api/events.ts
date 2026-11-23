/**
 * Lote de eventos da pulseira (PROTOCOLO.md, seção 2). Cada evento é validado e processado em
 * sua própria transação, junto com o registro de idempotência: ou tudo é gravado, ou nada é,
 * e a pulseira reenvia. Assim um alerta nunca se perde nem é duplicado (UC01 6a).
 */
import { and, eq } from 'drizzle-orm';
import { deviceEventSchema, type DeviceEvent, type EventResult } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { alerts, deviceEvents, devices, type DeviceRow } from '../../db/schema.js';
import { ingestAlert, ingestCancelled, type PostCommit } from '../alerts/engine.js';
import { applyOtaEvent } from '../firmware/service.js';

function eventTime(ev: DeviceEvent, fallback: Date): Date {
  const t = ev.type === 'alert' || ev.type === 'alert_cancelled' ? ev.triggeredAt : ev.at;
  return t > Date.UTC(2020, 0, 1) ? new Date(t) : fallback;
}

/**
 * Resultado guardado junto do registro de idempotência quando o evento não foi registrado
 * (`ignored`). Um reenvio do mesmo id (resposta perdida no caminho) precisa receber a mesma
 * resposta: `duplicate` faria a pulseira vibrar "registrado" para um alerta que ninguém recebeu.
 */
const RESULT_KEY = '_result';

export async function processDeviceEvents(ctx: AppContext, device: DeviceRow, raw: Array<Record<string, unknown>>): Promise<EventResult[]> {
  const results: EventResult[] = [];
  for (const item of raw) {
    const parsed = deviceEventSchema.safeParse(item);
    if (!parsed.success) {
      const id = typeof item.id === 'string' ? item.id.slice(0, 64) : '';
      results.push({ id, status: 'invalid', reason: parsed.error.issues[0]?.message ?? 'evento inválido' });
      continue;
    }
    const ev = parsed.data;
    const after: PostCommit = [];
    const receivedAt = ctx.clock.now();
    const result = await ctx.db.transaction(async (tx): Promise<EventResult> => {
      // relê a pulseira dentro da transação (estado atual: ativa, vínculo, modo de teste)
      const [current] = await tx.select().from(devices).where(eq(devices.id, device.id));
      if (!current) return { id: ev.id, status: 'ignored', reason: 'device_removed' };
      const inserted = await tx
        .insert(deviceEvents)
        .values({
          deviceId: current.id,
          eventId: ev.id,
          type: ev.type,
          at: eventTime(ev, receivedAt),
          receivedAt,
          data: ev as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing({ target: [deviceEvents.deviceId, deviceEvents.eventId] })
        .returning({ id: deviceEvents.id });
      if (inserted.length === 0) {
        const [prior] = await tx
          .select({ data: deviceEvents.data })
          .from(deviceEvents)
          .where(and(eq(deviceEvents.deviceId, current.id), eq(deviceEvents.eventId, ev.id)));
        const original = prior?.data[RESULT_KEY] as { status?: string; reason?: string } | undefined;
        if (original?.status === 'ignored') {
          return { id: ev.id, status: 'ignored', ...(original.reason ? { reason: original.reason } : {}) };
        }
        if (ev.type === 'alert' || ev.type === 'alert_cancelled') {
          const [a] = await tx
            .select({ id: alerts.id })
            .from(alerts)
            .where(and(eq(alerts.deviceId, current.id), eq(alerts.deviceEventId, ev.id)));
          return { id: ev.id, status: 'duplicate', ...(a ? { alertId: a.id } : {}) };
        }
        return { id: ev.id, status: 'duplicate' };
      }
      const outcome = await (async (): Promise<EventResult> => {
        switch (ev.type) {
          case 'alert': {
            const r = await ingestAlert(ctx, tx, current, ev, receivedAt, after);
            return { id: ev.id, ...r };
          }
          case 'alert_cancelled': {
            const r = await ingestCancelled(ctx, tx, current, ev, receivedAt, after);
            return { id: ev.id, ...r };
          }
          case 'boot': {
            await tx
              .update(devices)
              .set({ lastBootAt: eventTime(ev, receivedAt), lastResetReason: ev.reset, updatedAt: receivedAt })
              .where(eq(devices.id, current.id));
            after.push(() => ctx.bus.publish({ type: 'device', deviceId: current.id, elderId: current.elderId }, current.elderId));
            return { id: ev.id, status: 'created' };
          }
          case 'ota': {
            const r = await applyOtaEvent(ctx, tx, current, ev, after);
            return { id: ev.id, ...r };
          }
        }
      })();
      if (outcome.status === 'ignored') {
        await tx
          .update(deviceEvents)
          .set({
            data: {
              ...(ev as unknown as Record<string, unknown>),
              [RESULT_KEY]: { status: 'ignored', ...(outcome.reason ? { reason: outcome.reason } : {}) },
            },
          })
          .where(eq(deviceEvents.id, inserted[0]!.id));
      }
      return outcome;
    });
    if (result.status === 'duplicate') ctx.metrics.duplicatesIgnored += 1;
    results.push(result);
    for (const fn of after) {
      try {
        await fn();
      } catch (err) {
        ctx.log.error({ err, eventId: ev.id }, 'Falha em tarefa após registrar evento da pulseira');
      }
    }
  }
  return results;
}
