/**
 * Pulseiras no painel (RF17, RF20): listagem, detalhe, cadastro, vínculo, ativação (RN04, RN05),
 * modo de teste (D18), configuração e token.
 */
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import {
  median,
  percentile,
  type DeviceDetail,
  type DeviceSummary,
  type DeviceTokenResponse,
  type DeviceUpdate,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import {
  alerts,
  contacts,
  deviceEvents,
  deviceHeartbeats,
  devices,
  elderCaregivers,
  elders,
  users,
  type DeviceRow,
  type ElderRow,
} from '../../db/schema.js';
import { conflict, notFound } from '../../errors.js';
import { isAdmin, listAccessibleElders, requireAdmin, type AuthUser } from '../../auth/access.js';
import { randomToken, sha256Hex } from '../../lib/crypto.js';
import { DAY } from '../../lib/time.js';
import { deviceState, elderRef } from '../serializers.js';
import { audit } from '../privacy/audit.js';
import { activeJobFor, jobsForDevice, otaJobDtos } from '../firmware/service.js';
import { effectiveConfig, mergeOverrides } from './config.js';
import { lastPpgDiag } from './telemetry.js';
import { lockElders } from '../../db/locks.js';

export function makeDeviceToken(serial: string, secret = randomToken(32)): { token: string; hash: string; hint: string } {
  return { token: `ewd.${serial}.${secret}`, hash: sha256Hex(secret), hint: secret.slice(-4) };
}

async function summaries(ctx: AppContext, rows: DeviceRow[]): Promise<DeviceSummary[]> {
  const now = ctx.clock.now();
  const elderIds = rows.map((d) => d.elderId).filter((x): x is string => !!x);
  const elderRows = elderIds.length ? await ctx.db.select().from(elders).where(inArray(elders.id, elderIds)) : [];
  const elderById = new Map(elderRows.map((e) => [e.id, e]));
  const out: DeviceSummary[] = [];
  for (const d of rows) {
    const job = await activeJobFor(ctx.db, d.id);
    const e = d.elderId ? elderById.get(d.elderId) : undefined;
    out.push({
      ...deviceState(d, now),
      label: d.label,
      elder: e ? elderRef(e) : null,
      tokenHint: d.tokenHint,
      activatedAt: d.activatedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
      activeOtaJob: job ? ((await otaJobDtos(ctx.db, [job]))[0] ?? null) : null,
    });
  }
  return out;
}

async function visibleDevices(ctx: AppContext, user: AuthUser): Promise<DeviceRow[]> {
  if (isAdmin(user)) return ctx.db.select().from(devices).orderBy(asc(devices.serial));
  const ids = (await listAccessibleElders(ctx.db, user)).map((e) => e.id);
  if (ids.length === 0) return [];
  return ctx.db.select().from(devices).where(inArray(devices.elderId, ids)).orderBy(asc(devices.serial));
}

export async function listDevices(ctx: AppContext, user: AuthUser): Promise<DeviceSummary[]> {
  return summaries(ctx, await visibleDevices(ctx, user));
}

async function loadVisible(ctx: AppContext, user: AuthUser, id: string): Promise<DeviceRow> {
  const [d] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  if (!d) throw notFound('Pulseira não encontrada.');
  if (!isAdmin(user)) {
    const ids = (await listAccessibleElders(ctx.db, user)).map((e) => e.id);
    if (!d.elderId || !ids.includes(d.elderId)) throw notFound('Pulseira não encontrada.');
  }
  return d;
}

export async function getDeviceDetail(ctx: AppContext, user: AuthUser, id: string): Promise<DeviceDetail> {
  const d = await loadVisible(ctx, user, id);
  const now = ctx.clock.now();
  const [summary] = await summaries(ctx, [d]);
  const since30 = new Date(now.getTime() - 30 * DAY);
  // alertas em modo de teste só entram nas contas e na lista para administradores (D18)
  const testFilter = isAdmin(user) ? [] : [eq(alerts.testMode, false)];
  const alertRows = await ctx.db
    .select()
    .from(alerts)
    .where(and(eq(alerts.deviceId, d.id), gte(alerts.triggeredAt, since30), lte(alerts.triggeredAt, now), ...testFilter))
    .orderBy(desc(alerts.triggeredAt));
  const sent = alertRows.filter((a) => a.status !== 'cancelled');
  const latencies = sent
    .filter((a) => a.windowEndedAt)
    .map((a) => Math.max(0, a.receivedAt.getTime() - a.windowEndedAt!.getTime()));
  const med = median(latencies);
  const p95 = percentile(latencies, 95);
  const beats = await ctx.db
    .select({ t: deviceHeartbeats.receivedAt, pct: deviceHeartbeats.batteryPct })
    .from(deviceHeartbeats)
    .where(and(eq(deviceHeartbeats.deviceId, d.id), gte(deviceHeartbeats.receivedAt, new Date(now.getTime() - DAY)), lte(deviceHeartbeats.receivedAt, now)))
    .orderBy(asc(deviceHeartbeats.receivedAt));
  const boots = await ctx.db
    .select()
    .from(deviceEvents)
    .where(and(eq(deviceEvents.deviceId, d.id), eq(deviceEvents.type, 'boot')))
    .orderBy(desc(deviceEvents.at))
    .limit(10);
  const falls = await ctx.db
    .select()
    .from(alerts)
    .where(and(eq(alerts.deviceId, d.id), eq(alerts.trigger, 'fall'), lte(alerts.triggeredAt, now), ...testFilter))
    .orderBy(desc(alerts.triggeredAt))
    .limit(20);
  return {
    ...summary!,
    config: effectiveConfig(d),
    ppgDiag: lastPpgDiag(d.id),
    otaJobs: await otaJobDtos(ctx.db, await jobsForDevice(ctx.db, d.id)),
    batteryHistory: beats.filter((b) => b.pct !== null).map((b) => [b.t.getTime(), b.pct!] as [number, number]),
    boots: boots.map((b) => ({ at: b.at.toISOString(), reason: String(b.data.reset ?? 'other'), fw: String(b.data.fw ?? '') })),
    stats: {
      alerts30d: sent.length,
      falls30d: sent.filter((a) => a.trigger === 'fall').length,
      sos30d: sent.filter((a) => a.trigger === 'sos').length,
      cancelled30d: alertRows.filter((a) => a.status === 'cancelled').length,
      falseAlarms30d: alertRows.filter((a) => a.outcome === 'false_alarm').length,
      medianLatencyMs: med === null ? null : Math.round(med),
      p95LatencyMs: p95 === null ? null : Math.round(p95),
    },
    detections: falls.map((a) => ({
      alertId: a.id,
      at: a.triggeredAt.toISOString(),
      status: a.status,
      outcome: a.outcome,
      impactG: a.impactG,
      freeFallMs: a.freeFallMs,
      orientationDeg: a.orientationChangeDeg,
      testMode: a.testMode,
    })),
    apiBaseUrl: ctx.config.apiPublicUrl,
  };
}

export async function createDevice(
  ctx: AppContext,
  user: AuthUser,
  input: { serial: string; label: string | null },
  ip?: string,
): Promise<DeviceTokenResponse> {
  requireAdmin(user);
  const serial = input.serial.trim().toUpperCase();
  const [dup] = await ctx.db.select({ id: devices.id }).from(devices).where(eq(devices.serial, serial));
  if (dup) throw conflict('serial_exists', `Já existe uma pulseira com o número de série ${serial}.`);
  const t = makeDeviceToken(serial);
  const now = ctx.clock.now();
  const id = ctx.newId();
  await ctx.db.transaction(async (tx) => {
    await tx.insert(devices).values({
      id,
      serial,
      label: input.label?.trim() || null,
      status: 'unassigned',
      tokenHash: t.hash,
      tokenHint: t.hint,
      createdAt: now,
      updatedAt: now,
    });
    await audit(ctx, tx, { userId: user.id, action: 'device_created', entity: 'device', entityId: id, ip: ip ?? null, data: { serial } });
  });
  const [row] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  ctx.bus.publish({ type: 'device', deviceId: id, elderId: null }, null);
  return { device: (await summaries(ctx, [row!]))[0]!, token: t.token };
}

export async function rotateDeviceToken(ctx: AppContext, user: AuthUser, id: string, ip?: string): Promise<DeviceTokenResponse> {
  requireAdmin(user);
  const [d] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  if (!d) throw notFound('Pulseira não encontrada.');
  const t = makeDeviceToken(d.serial);
  await ctx.db.transaction(async (tx) => {
    await tx.update(devices).set({ tokenHash: t.hash, tokenHint: t.hint, updatedAt: ctx.clock.now() }).where(eq(devices.id, id));
    await audit(ctx, tx, { userId: user.id, action: 'device_token_rotated', entity: 'device', entityId: id, ip: ip ?? null });
  });
  const [row] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  return { device: (await summaries(ctx, [row!]))[0]!, token: t.token };
}

/** Condições para ativar a pulseira (RN04, RN05 e consentimento — premissa da ERS). */
async function assertCanActivate(db: DbOrTx, elder: ElderRow): Promise<void> {
  // conta desativada não acompanha ninguém: só cuidadores com conta ativa contam (RN04)
  const care = await db
    .select({ u: elderCaregivers.userId })
    .from(elderCaregivers)
    .innerJoin(users, eq(users.id, elderCaregivers.userId))
    .where(and(eq(elderCaregivers.elderId, elder.id), eq(users.active, true)))
    .limit(1);
  if (care.length === 0) {
    throw conflict('no_caregiver', `Vincule pelo menos um cuidador a ${elder.shortName} antes de ativar a pulseira.`);
  }
  const active = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.elderId, elder.id), eq(contacts.active, true)))
    .limit(1);
  if (active.length === 0) {
    throw conflict('no_contact', `Cadastre pelo menos um contato de emergência para ${elder.shortName} antes de ativar a pulseira.`);
  }
  if (!elder.consentAt) {
    throw conflict('no_consent', `Registre o consentimento de ${elder.shortName} (ou do responsável) antes de ativar a pulseira.`);
  }
}

export async function updateDevice(ctx: AppContext, user: AuthUser, id: string, input: DeviceUpdate): Promise<DeviceSummary> {
  requireAdmin(user);
  const now = ctx.clock.now();
  const before = await ctx.db.transaction(async (tx) => {
    const [d] = await tx.select().from(devices).where(eq(devices.id, id));
    if (!d) throw notFound('Pulseira não encontrada.');
    const set: Partial<typeof devices.$inferInsert> = { updatedAt: now };
    let elderId = d.elderId;
    let status = d.status;
    if (input.elderId !== undefined && input.elderId !== d.elderId) {
      if (input.elderId) {
        const [e] = await tx.select().from(elders).where(eq(elders.id, input.elderId));
        if (!e) throw notFound('Pessoa não encontrada.');
        const [other] = await tx.select({ id: devices.id, serial: devices.serial }).from(devices).where(eq(devices.elderId, input.elderId));
        if (other) throw conflict('elder_has_device', `${e.shortName} já usa a pulseira ${other.serial}.`);
        status = 'inactive';
      } else {
        status = 'unassigned';
      }
      elderId = input.elderId;
      set.elderId = input.elderId;
      set.activatedAt = null;
    }
    if (input.status !== undefined) {
      if (input.status === 'active') {
        if (!elderId) throw conflict('no_elder', 'Vincule a pulseira a uma pessoa antes de ativar.');
        await lockElders(tx, [elderId]); // RN04/RN05: contagem de cuidadores e contatos sem mudança no meio
        const [e] = await tx.select().from(elders).where(eq(elders.id, elderId));
        await assertCanActivate(tx, e!);
        if (status !== 'active') set.activatedAt = now;
        status = 'active';
      } else {
        status = elderId ? 'inactive' : 'unassigned';
      }
    }
    set.status = status;
    // a rede da casa, o "no pulso" e o histórico técnico da pessoa anterior não passam adiante (LGPD)
    const leavesPerson = d.elderId !== null && elderId !== d.elderId;
    if (leavesPerson) {
      set.wifiSsid = null;
      set.onWrist = null;
      await tx.delete(deviceHeartbeats).where(eq(deviceHeartbeats.deviceId, d.id));
    }
    if (input.label !== undefined) set.label = input.label?.trim() || null;
    if (input.testMode !== undefined) set.testMode = input.testMode;
    if (input.config !== undefined) {
      set.config = mergeOverrides(d.config, input.config) as Record<string, unknown>;
      set.configVersion = d.configVersion + 1;
    }
    await tx.update(devices).set(set).where(eq(devices.id, id));
    return d;
  });
  const [row] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  for (const e of new Set([before.elderId, row!.elderId])) {
    ctx.bus.publish({ type: 'device', deviceId: id, elderId: e }, e);
    if (e) ctx.bus.publish({ type: 'person', elderId: e }, e);
  }
  return (await summaries(ctx, [row!]))[0]!;
}

export async function deleteDevice(ctx: AppContext, user: AuthUser, id: string, ip?: string): Promise<void> {
  requireAdmin(user);
  const [d] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  if (!d) throw notFound('Pulseira não encontrada.');
  if (d.status === 'active') throw conflict('device_active', 'Desative a pulseira antes de excluí-la.');
  await ctx.db.transaction(async (tx) => {
    await tx.delete(devices).where(eq(devices.id, id));
    await audit(ctx, tx, { userId: user.id, action: 'device_deleted', entity: 'device', entityId: id, ip: ip ?? null, data: { serial: d.serial } });
  });
  ctx.bus.publish({ type: 'device', deviceId: id, elderId: d.elderId }, d.elderId);
  if (d.elderId) ctx.bus.publish({ type: 'person', elderId: d.elderId }, d.elderId);
}
