/**
 * Processamento da telemetria da pulseira (PROTOCOLO.md, seção 1): estado atual, histórico,
 * leituras, avisos, acompanhamento de alerta aberto e oferta de atualização.
 */
import { eq } from 'drizzle-orm';
import { DEFAULTS, type PpgDiag, type TelemetryRequest, type TelemetryResponse } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { deviceHeartbeats, devices, elders, readings, type DeviceRow } from '../../db/schema.js';
import { applyMotion, openAlertForDevice, publishAlert, type PostCommit } from '../alerts/engine.js';
import type { AlertRow } from '../../db/schema.js';
import { otaOfferFor } from '../firmware/service.js';
import { effectiveConfig } from './config.js';
import { batteryLowPush, closeOfflineNotices, closeOffWristNotice, createNotice, pushNoticeToContacts } from './notices.js';

const MIN_VALID_TS = Date.UTC(2020, 0, 1);
const MAX_FUTURE_MS = 5 * 60_000;
const MAX_PAST_MS = 7 * 24 * 3600_000;

/** Limita a frequência dos eventos "person" (a telemetria chega a cada 20–60 s por pulseira). */
const lastPersonEvent = new Map<string, number>();

/** Último diagnóstico do sensor óptico de cada pulseira (só em memória: serve para calibrar). */
const lastPpg = new Map<string, PpgDiag & { at: string }>();
export function lastPpgDiag(deviceId: string): (PpgDiag & { at: string }) | null {
  return lastPpg.get(deviceId) ?? null;
}
function publishPersonThrottled(ctx: AppContext, elderId: string, force = false): void {
  const now = Date.now();
  const last = lastPersonEvent.get(elderId) ?? 0;
  if (!force && now - last < 5000) return;
  lastPersonEvent.set(elderId, now);
  ctx.bus.publish({ type: 'person', elderId }, elderId);
}

export async function processTelemetry(ctx: AppContext, device: DeviceRow, body: TelemetryRequest): Promise<TelemetryResponse> {
  const now = ctx.clock.now();
  if (body.ppg) lastPpg.set(device.id, { ...body.ppg, at: now.toISOString() });
  const deviceNow = body.ts >= MIN_VALID_TS && Math.abs(body.ts - now.getTime()) < MAX_PAST_MS ? new Date(body.ts) : now;
  const after: PostCommit = [];
  let feedChanged = false;
  let followUpAlertChanged: AlertRow | null = null;

  const response = await ctx.db.transaction(async (tx) => {
    const [prev] = await tx.select().from(devices).where(eq(devices.id, device.id));
    if (!prev) throw new Error('pulseira removida');
    const monitored = prev.status === 'active' && !!prev.elderId;
    const elder = monitored ? ((await tx.select().from(elders).where(eq(elders.id, prev.elderId!)))[0] ?? null) : null;

    const update: Partial<typeof devices.$inferInsert> = {
      fwVersion: body.fw,
      batteryPct: body.battery.pct,
      batteryMv: body.battery.mv,
      charging: body.battery.charging,
      onWrist: body.onWrist,
      wifiSsid: body.wifi.ssid,
      rssi: body.wifi.rssi,
      lastSeenAt: now,
      bootCount: body.boot,
      updatedAt: now,
    };
    if (prev.fwVersion && prev.fwVersion !== body.fw) update.fwUpdatedAt = now;
    if (!prev.fwVersion) update.fwUpdatedAt = prev.fwUpdatedAt ?? now;
    if (body.onWrist !== prev.onWrist) update.onWristChangedAt = now;

    // Bateria baixa: uma vez por descarga; rearma ao carregar ou passar de 30%.
    const charging = body.battery.charging === true;
    if (charging || body.battery.pct > DEFAULTS.batteryLowRearmPct) {
      update.batteryLowNotifiedAt = null;
    } else if (monitored && elder && body.battery.pct <= DEFAULTS.batteryLowPct && !prev.batteryLowNotifiedAt) {
      update.batteryLowNotifiedAt = now;
      await createNotice(ctx, tx, { elderId: elder.id, deviceId: prev.id, type: 'battery_low', at: now, data: { batteryPct: body.battery.pct } });
      feedChanged = true;
      const pct = body.battery.pct;
      after.push(() => pushNoticeToContacts(ctx, elder, batteryLowPush(ctx, elder, pct), `battery-${prev.id}`));
    }

    // Volta depois de "sem sinal": o aviso é encerrado e passa a dizer quanto tempo durou.
    if (prev.offlineNotifiedAt) {
      update.offlineNotifiedAt = null;
      if (monitored && elder) {
        await closeOfflineNotices(tx, [prev.id], now);
        feedChanged = true;
      }
    }

    // Fora do pulso / de volta (D17).
    if (monitored && elder && body.onWrist !== prev.onWrist) {
      if (body.onWrist === false) {
        await createNotice(ctx, tx, { elderId: elder.id, deviceId: prev.id, type: 'off_wrist', at: now });
        feedChanged = true;
      } else if (body.onWrist === true && prev.onWrist === false) {
        await closeOffWristNotice(tx, prev.id, now);
        feedChanged = true;
      }
    }

    const [updated] = await tx.update(devices).set(update).where(eq(devices.id, prev.id)).returning();

    await tx.insert(deviceHeartbeats).values({
      deviceId: prev.id,
      receivedAt: now,
      deviceTs: body.ts >= MIN_VALID_TS ? new Date(body.ts) : null,
      batteryPct: body.battery.pct,
      batteryMv: body.battery.mv,
      charging: body.battery.charging,
      onWrist: body.onWrist,
      rssi: body.wifi.rssi,
      uptimeS: body.uptime,
      freeHeap: body.heap ?? null,
      queueLen: body.queue,
    });

    const open = await openAlertForDevice(tx, prev.id);

    // Leituras só com a pulseira ativa, que exige consentimento (LGPD): vinculada e inativa não grava.
    if (monitored && body.readings.length) {
      const valid = body.readings.filter(
        (r) => r.ts >= MIN_VALID_TS && r.ts <= now.getTime() + MAX_FUTURE_MS && r.ts >= now.getTime() - MAX_PAST_MS,
      );
      if (valid.length) {
        await tx
          .insert(readings)
          .values(
            valid.map((r) => ({
              elderId: prev.elderId!,
              deviceId: prev.id,
              measuredAt: new Date(r.ts),
              hr: r.hr,
              spo2: r.spo2,
              quality: r.q ?? null,
              mode: open ? ('alert' as const) : r.mode,
            })),
          )
          .onConflictDoNothing();
        if (open) followUpAlertChanged = open;
      }
    }

    // Acompanhamento do alerta aberto ("Sem se mexer", voltou a se mexer).
    if (open && body.motion) {
      if (await applyMotion(ctx, tx, open, body.motion, deviceNow)) followUpAlertChanged = open;
    }

    const cfg = effectiveConfig(updated!);
    const ota = await otaOfferFor(ctx, tx, updated!, body.battery.pct, !!open);
    return {
      serverTime: now.getTime(),
      ...(body.cfg !== cfg.version ? { cfg } : {}),
      followUp: open ? { alertId: open.id } : null,
      ota,
    } satisfies TelemetryResponse;
  });

  for (const fn of after) {
    try {
      await fn();
    } catch (err) {
      ctx.log.warn({ err }, 'Falha em tarefa pós-telemetria');
    }
  }
  if (device.elderId) {
    publishPersonThrottled(ctx, device.elderId, feedChanged);
    if (feedChanged) ctx.bus.publish({ type: 'feed', elderId: device.elderId }, device.elderId);
    if (followUpAlertChanged) publishAlert(ctx, followUpAlertChanged, 'updated');
  }
  ctx.bus.publish({ type: 'device', deviceId: device.id, elderId: device.elderId }, device.elderId);
  return response;
}
