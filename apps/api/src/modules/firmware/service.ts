/**
 * Versões de firmware e atualizações remotas (RF09, RF10, RF18, RN06, RNF08, RNF09, UC04, D10).
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  OTA_ACTIVE_STATUSES,
  SEMVER_RE,
  type FirmwareRelease,
  type OtaDeviceEvent,
  type OtaFaultInjection,
  type OtaJob,
  type OtaOffer,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  devices,
  firmwareBinaries,
  firmwareReleases,
  otaJobs,
  type DeviceRow,
  type FirmwareReleaseRow,
  type OtaJobRow,
} from '../../db/schema.js';
import { badRequest, conflict, notFound } from '../../errors.js';
import { requireAdmin, type AuthUser } from '../../auth/access.js';
import { sha256Hex } from '../../lib/crypto.js';
import { compareSemver, isNewer } from '../../lib/semver.js';
import { loadUsers, userRef } from '../serializers.js';
import { audit } from '../privacy/audit.js';
import { openAlertForDevice, type PostCommit } from '../alerts/engine.js';
import { createNotice } from '../devices/notices.js';

/** Tamanho da partição de aplicação (OTA) da tabela de partições do firmware: 0x1C0000. */
export const OTA_PARTITION_BYTES = 0x1c0000;
/** Identificador do chip ESP32-C3 no cabeçalho estendido da imagem. */
export const ESP32C3_CHIP_ID = 0x0005;
export const VERSION_MARKER = 'ELDERWATCH_FW_VERSION=';
const ACTIVE = OTA_ACTIVE_STATUSES as readonly OtaJobRow['status'][];
const IN_FLIGHT: readonly OtaJobRow['status'][] = ['downloading', 'installing', 'rebooting'];
const STALE_MS = 15 * 60_000;

/** Lê a versão gravada no binário pelo firmware (`ELDERWATCH_FW_VERSION=x.y.z`). */
export function readVersionMarker(data: Buffer): string | null {
  const idx = data.indexOf(VERSION_MARKER, 0, 'latin1');
  if (idx < 0) return null;
  const start = idx + VERSION_MARKER.length;
  let end = start;
  while (end < data.length && end - start < 16 && /[0-9.]/.test(String.fromCharCode(data[end]!))) end++;
  const v = data.subarray(start, end).toString('latin1');
  return SEMVER_RE.test(v) ? v : null;
}

/** Validação do binário antes de aceitar o upload (RNF08). */
export function validateFirmwareImage(data: Buffer, declaredVersion: string): { sha256: string } {
  if (!SEMVER_RE.test(declaredVersion)) throw badRequest('invalid_version', 'Use uma versão no formato 1.2.3.');
  if (data.length === 0) throw badRequest('empty_file', 'O arquivo está vazio.');
  if (data.length > OTA_PARTITION_BYTES) {
    throw badRequest('file_too_large', `O firmware tem ${data.length} bytes e não cabe na partição de ${OTA_PARTITION_BYTES} bytes.`);
  }
  if (data.length < 64 || data[0] !== 0xe9) {
    throw badRequest('invalid_image', 'O arquivo não é uma imagem de firmware do ESP32 (cabeçalho inválido).');
  }
  const chipId = data.readUInt16LE(12);
  if (chipId !== ESP32C3_CHIP_ID) {
    throw badRequest('wrong_chip', 'Este firmware não foi compilado para o ESP32-C3.');
  }
  const marker = readVersionMarker(data);
  if (!marker) throw badRequest('missing_version_marker', 'O binário não contém a marca de versão do ElderWatch.');
  if (marker !== declaredVersion) {
    throw badRequest('version_mismatch', `O binário é da versão ${marker}, mas foi informada a versão ${declaredVersion}.`);
  }
  return { sha256: sha256Hex(data) };
}

// ---------------------------------------------------------------------------
// Versões (administração)
// ---------------------------------------------------------------------------

async function releaseStats(db: DbOrTx, rel: FirmwareReleaseRow) {
  const [onVersion] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(devices)
    .where(eq(devices.fwVersion, rel.version));
  const jobs = await db.select({ status: otaJobs.status }).from(otaJobs).where(eq(otaJobs.releaseId, rel.id));
  return {
    devicesOnVersion: onVersion?.n ?? 0,
    inProgress: jobs.filter((j) => ACTIVE.includes(j.status)).length,
    succeeded: jobs.filter((j) => j.status === 'succeeded').length,
    failed: jobs.filter((j) => j.status === 'failed').length,
    rolledBack: jobs.filter((j) => j.status === 'rolled_back').length,
  };
}

async function releaseDto(db: DbOrTx, rel: FirmwareReleaseRow): Promise<FirmwareRelease> {
  const by = rel.uploadedBy ? (await loadUsers(db, [rel.uploadedBy])).get(rel.uploadedBy) : undefined;
  return {
    id: rel.id,
    version: rel.version,
    notes: rel.notes,
    sha256: rel.sha256,
    sizeBytes: rel.sizeBytes,
    status: rel.status,
    uploadedBy: by ? userRef(by) : null,
    createdAt: rel.createdAt.toISOString(),
    publishedAt: rel.publishedAt?.toISOString() ?? null,
    stats: await releaseStats(db, rel),
  };
}

export async function listReleases(ctx: AppContext, user: AuthUser): Promise<FirmwareRelease[]> {
  requireAdmin(user);
  const rows = await ctx.db.select().from(firmwareReleases);
  rows.sort((a, b) => compareSemver(b.version, a.version));
  return Promise.all(rows.map((r) => releaseDto(ctx.db, r)));
}

export async function uploadRelease(
  ctx: AppContext,
  user: AuthUser,
  input: { version: string; notes: string | null; data: Buffer },
  ip?: string,
): Promise<FirmwareRelease> {
  requireAdmin(user);
  const version = input.version.trim();
  const { sha256 } = validateFirmwareImage(input.data, version);
  const [dup] = await ctx.db.select({ id: firmwareReleases.id }).from(firmwareReleases).where(eq(firmwareReleases.version, version));
  if (dup) throw conflict('version_exists', `A versão ${version} já foi enviada.`);
  const id = ctx.newId();
  const now = ctx.clock.now();
  const rel = await ctx.db.transaction(async (tx) => {
    const [r] = await tx
      .insert(firmwareReleases)
      .values({ id, version, notes: input.notes?.trim() || null, sha256, sizeBytes: input.data.length, status: 'draft', uploadedBy: user.id, createdAt: now })
      .returning();
    await tx.insert(firmwareBinaries).values({ releaseId: id, data: input.data });
    await audit(ctx, tx, { userId: user.id, action: 'firmware_uploaded', entity: 'firmware', entityId: id, ip: ip ?? null, data: { version, sha256 } });
    return r!;
  });
  ctx.bus.publish({ type: 'firmware' }, null);
  return releaseDto(ctx.db, rel);
}

async function loadRelease(db: DbOrTx, id: string): Promise<FirmwareReleaseRow> {
  const [r] = await db.select().from(firmwareReleases).where(eq(firmwareReleases.id, id));
  if (!r) throw notFound('Versão de firmware não encontrada.');
  return r;
}

export async function publishRelease(ctx: AppContext, user: AuthUser, id: string, ip?: string): Promise<FirmwareRelease> {
  requireAdmin(user);
  const rel = await loadRelease(ctx.db, id);
  if (rel.status === 'retired') throw conflict('release_retired', 'Esta versão foi retirada e não pode ser publicada de novo.');
  if (rel.status === 'published') return releaseDto(ctx.db, rel);
  const [r] = await ctx.db
    .update(firmwareReleases)
    .set({ status: 'published', publishedAt: ctx.clock.now() })
    .where(eq(firmwareReleases.id, id))
    .returning();
  await audit(ctx, ctx.db, { userId: user.id, action: 'firmware_published', entity: 'firmware', entityId: id, ip: ip ?? null, data: { version: rel.version } });
  ctx.bus.publish({ type: 'firmware' }, null);
  return releaseDto(ctx.db, r!);
}

export async function retireRelease(ctx: AppContext, user: AuthUser, id: string): Promise<FirmwareRelease> {
  requireAdmin(user);
  await loadRelease(ctx.db, id);
  const now = ctx.clock.now();
  const r = await ctx.db.transaction(async (tx) => {
    const [row] = await tx.update(firmwareReleases).set({ status: 'retired', retiredAt: now }).where(eq(firmwareReleases.id, id)).returning();
    // ofertas ainda não iniciadas desta versão são canceladas
    await tx
      .update(otaJobs)
      .set({ status: 'cancelled', error: 'release_retired', updatedAt: now, finishedAt: now })
      .where(and(eq(otaJobs.releaseId, id), inArray(otaJobs.status, ['pending', 'offered', 'postponed'])));
    return row!;
  });
  ctx.bus.publish({ type: 'firmware' }, null);
  return releaseDto(ctx.db, r);
}

export async function deleteRelease(ctx: AppContext, user: AuthUser, id: string): Promise<void> {
  requireAdmin(user);
  const rel = await loadRelease(ctx.db, id);
  if (rel.status !== 'draft') throw conflict('release_not_draft', 'Só é possível excluir versões em rascunho.');
  const [job] = await ctx.db.select({ id: otaJobs.id }).from(otaJobs).where(eq(otaJobs.releaseId, id)).limit(1);
  if (job) throw conflict('release_in_use', 'Esta versão já foi usada em uma atualização e não pode ser excluída.');
  await ctx.db.delete(firmwareReleases).where(eq(firmwareReleases.id, id));
  ctx.bus.publish({ type: 'firmware' }, null);
}

// ---------------------------------------------------------------------------
// Jobs de OTA
// ---------------------------------------------------------------------------

export async function otaJobDtos(db: DbOrTx, jobs: OtaJobRow[]): Promise<OtaJob[]> {
  if (jobs.length === 0) return [];
  const rels = await db
    .select({ id: firmwareReleases.id, version: firmwareReleases.version })
    .from(firmwareReleases)
    .where(inArray(firmwareReleases.id, [...new Set(jobs.map((j) => j.releaseId))]));
  const relById = new Map(rels.map((r) => [r.id, r]));
  const byId = await loadUsers(db, jobs.map((j) => j.requestedBy));
  return jobs.map((j) => {
    const u = j.requestedBy ? byId.get(j.requestedBy) : undefined;
    return {
      id: j.id,
      deviceId: j.deviceId,
      release: relById.get(j.releaseId) ?? { id: j.releaseId, version: '?' },
      fromVersion: j.fromVersion,
      status: j.status,
      error: j.error,
      faultInjection: j.faultInjection,
      requestedBy: u ? userRef(u) : null,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
      finishedAt: j.finishedAt?.toISOString() ?? null,
    };
  });
}

export async function activeJobFor(db: DbOrTx, deviceId: string): Promise<OtaJobRow | null> {
  const [j] = await db
    .select()
    .from(otaJobs)
    .where(and(eq(otaJobs.deviceId, deviceId), inArray(otaJobs.status, [...ACTIVE])))
    .limit(1);
  return j ?? null;
}

/** O administrador manda uma versão para uma pulseira específica. */
export async function requestOta(
  ctx: AppContext,
  user: AuthUser,
  deviceId: string,
  releaseId: string,
  faultInjection: OtaFaultInjection | null,
  ip?: string,
): Promise<OtaJob> {
  requireAdmin(user);
  const [device] = await ctx.db.select().from(devices).where(eq(devices.id, deviceId));
  if (!device) throw notFound('Pulseira não encontrada.');
  const rel = await loadRelease(ctx.db, releaseId);
  if (rel.status === 'retired') throw conflict('release_retired', 'Esta versão foi retirada.');
  if (await openAlertForDevice(ctx.db, device.id)) {
    throw conflict('alert_open', 'Há um alerta aberto desta pulseira. A atualização só pode começar depois que ele for encerrado.');
  }
  if (device.fwVersion === rel.version && !faultInjection) {
    throw conflict('same_version', `A pulseira já está na versão ${rel.version}.`);
  }
  const now = ctx.clock.now();
  const job = await ctx.db.transaction(async (tx) => {
    if (await activeJobFor(tx, device.id)) {
      throw conflict('ota_in_progress', 'Já existe uma atualização em andamento para esta pulseira.');
    }
    const [j] = await tx
      .insert(otaJobs)
      .values({
        id: ctx.newId(),
        deviceId: device.id,
        releaseId: rel.id,
        fromVersion: device.fwVersion,
        status: 'pending',
        faultInjection,
        requestedBy: user.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await audit(ctx, tx, { userId: user.id, action: 'ota_requested', entity: 'device', entityId: device.id, ip: ip ?? null, data: { version: rel.version, faultInjection } });
    return j!;
  });
  ctx.bus.publish({ type: 'device', deviceId: device.id, elderId: device.elderId }, device.elderId);
  return (await otaJobDtos(ctx.db, [job]))[0]!;
}

export async function cancelOta(ctx: AppContext, user: AuthUser, deviceId: string): Promise<void> {
  requireAdmin(user);
  const job = await activeJobFor(ctx.db, deviceId);
  if (!job) throw notFound('Não há atualização pendente para esta pulseira.');
  if (IN_FLIGHT.includes(job.status)) {
    throw conflict('ota_running', 'A pulseira já está baixando ou instalando esta versão; não dá para cancelar agora.');
  }
  const now = ctx.clock.now();
  await ctx.db
    .update(otaJobs)
    .set({ status: 'cancelled', updatedAt: now, finishedAt: now })
    .where(and(eq(otaJobs.id, job.id), inArray(otaJobs.status, ['pending', 'offered', 'postponed'])));
  const [d] = await ctx.db.select({ elderId: devices.elderId }).from(devices).where(eq(devices.id, deviceId));
  ctx.bus.publish({ type: 'device', deviceId, elderId: d?.elderId ?? null }, d?.elderId ?? null);
}

/**
 * Decide se a resposta da telemetria leva uma oferta de atualização. Cria automaticamente o job
 * quando há versão publicada mais nova. Condições (RN06, RNF09): bateria ≥ OTA_MIN_BATTERY_PCT
 * (40% por padrão; 0 desliga) e nenhum alerta aberto da pulseira.
 */
export async function otaOfferFor(
  ctx: AppContext,
  tx: Tx,
  device: DeviceRow,
  batteryPct: number,
  hasOpenAlert: boolean,
): Promise<OtaOffer | null> {
  const now = ctx.clock.now();
  let job = await activeJobFor(tx, device.id);
  if (job && IN_FLIGHT.includes(job.status) && now.getTime() - job.updatedAt.getTime() > STALE_MS) {
    await tx.update(otaJobs).set({ status: 'failed', error: 'timeout', updatedAt: now, finishedAt: now }).where(eq(otaJobs.id, job.id));
    job = null;
  }
  if (!job) {
    const published = await tx.select().from(firmwareReleases).where(eq(firmwareReleases.status, 'published'));
    const newest = published
      .filter((r) => isNewer(r.version, device.fwVersion))
      .sort((a, b) => compareSemver(b.version, a.version))[0];
    if (!newest) return null;
    // uma versão que já falhou nesta pulseira, ou cuja atualização o administrador cancelou, não é
    // oferecida de novo automaticamente (o administrador ainda pode mandá-la de propósito)
    const tried = await tx
      .select({ id: otaJobs.id })
      .from(otaJobs)
      .where(
        and(
          eq(otaJobs.deviceId, device.id),
          eq(otaJobs.releaseId, newest.id),
          inArray(otaJobs.status, ['failed', 'rolled_back', 'cancelled']),
        ),
      )
      .limit(1);
    if (tried.length) return null;
    const [created] = await tx
      .insert(otaJobs)
      .values({ id: ctx.newId(), deviceId: device.id, releaseId: newest.id, fromVersion: device.fwVersion, status: 'pending', createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .returning();
    if (!created) return null;
    job = created;
  }
  if (!['pending', 'offered', 'postponed'].includes(job.status)) return null;
  // OTA_MIN_BATTERY_PCT=0 desliga a regra, inclusive para a pulseira que não lê a bateria (manda -1)
  const minBattery = ctx.config.OTA_MIN_BATTERY_PCT;
  if ((minBattery > 0 && batteryPct < minBattery) || hasOpenAlert) return null;
  const rel = await loadRelease(tx, job.releaseId);
  if (rel.status === 'retired') return null;
  if (job.status !== 'offered') {
    await tx.update(otaJobs).set({ status: 'offered', offeredAt: now, updatedAt: now }).where(eq(otaJobs.id, job.id));
  }
  return {
    jobId: job.id,
    version: rel.version,
    url: `/api/device/v1/firmware/${job.id}`,
    size: rel.sizeBytes,
    sha256: rel.sha256,
  };
}

/** Eventos de OTA enviados pela pulseira. */
export async function applyOtaEvent(
  ctx: AppContext,
  tx: Tx,
  device: DeviceRow,
  ev: OtaDeviceEvent,
  after: PostCommit,
): Promise<{ status: 'created' | 'ignored'; reason?: string }> {
  const [job] = await tx.select().from(otaJobs).where(and(eq(otaJobs.id, ev.jobId), eq(otaJobs.deviceId, device.id)));
  if (!job) return { status: 'ignored', reason: 'unknown_job' };
  const terminal = ['succeeded', 'failed', 'rolled_back', 'cancelled'].includes(job.status);
  const now = ctx.clock.now();
  const at = ev.at > Date.UTC(2020, 0, 1) && ev.at <= now.getTime() + 5 * 60_000 ? new Date(ev.at) : now;
  const set = (status: OtaJobRow['status'], extra: Partial<typeof otaJobs.$inferInsert> = {}) =>
    tx.update(otaJobs).set({ status, updatedAt: now, ...extra }).where(eq(otaJobs.id, job.id));
  const rel = await loadRelease(tx, job.releaseId);

  switch (ev.status) {
    case 'downloading':
      if (terminal) return { status: 'ignored', reason: 'job_finished' };
      await set('downloading', { startedAt: job.startedAt ?? at });
      break;
    case 'installed':
      if (terminal) return { status: 'ignored', reason: 'job_finished' };
      await set('rebooting');
      break;
    case 'postponed':
      if (terminal) return { status: 'ignored', reason: 'job_finished' };
      await set('postponed', { error: ev.error ?? null });
      break;
    case 'failed':
      if (job.status === 'succeeded' || job.status === 'rolled_back') return { status: 'ignored', reason: 'job_finished' };
      await set('failed', { error: ev.error ?? 'download_failed', finishedAt: at });
      break;
    case 'succeeded': {
      if (job.status === 'rolled_back') return { status: 'ignored', reason: 'job_finished' };
      await set('succeeded', { finishedAt: at, error: null });
      await tx.update(devices).set({ fwVersion: ev.version, fwUpdatedAt: at, updatedAt: now }).where(eq(devices.id, device.id));
      if (device.elderId) {
        await createNotice(ctx, tx, {
          elderId: device.elderId,
          deviceId: device.id,
          type: 'firmware_updated',
          at,
          data: { version: ev.version, fromVersion: job.fromVersion },
        });
      }
      break;
    }
    case 'rolled_back': {
      await set('rolled_back', { error: ev.error ?? 'self_test_failed', finishedAt: at });
      if (job.fromVersion) {
        await tx.update(devices).set({ fwVersion: job.fromVersion, updatedAt: now }).where(eq(devices.id, device.id));
      }
      if (device.elderId) {
        await createNotice(ctx, tx, {
          elderId: device.elderId,
          deviceId: device.id,
          type: 'firmware_rollback',
          at,
          data: { version: rel.version, currentVersion: job.fromVersion, error: ev.error ?? 'self_test_failed' },
        });
      }
      break;
    }
  }
  after.push(() => {
    ctx.bus.publish({ type: 'device', deviceId: device.id, elderId: device.elderId }, device.elderId);
    ctx.bus.publish({ type: 'firmware' }, null);
    if (device.elderId && (ev.status === 'succeeded' || ev.status === 'rolled_back')) {
      ctx.bus.publish({ type: 'feed', elderId: device.elderId }, device.elderId);
      ctx.bus.publish({ type: 'person', elderId: device.elderId }, device.elderId);
    }
  });
  return { status: 'created' };
}

/** Download do binário pela pulseira dona do job. */
export async function firmwareForDownload(
  ctx: AppContext,
  device: DeviceRow,
  jobId: string,
): Promise<{ data: Buffer; sha256: string; version: string; corrupt: boolean } | null> {
  const [job] = await ctx.db.select().from(otaJobs).where(and(eq(otaJobs.id, jobId), eq(otaJobs.deviceId, device.id)));
  if (!job || !['offered', 'downloading', 'postponed', 'pending'].includes(job.status)) return null;
  const rel = await loadRelease(ctx.db, job.releaseId);
  const [bin] = await ctx.db.select().from(firmwareBinaries).where(eq(firmwareBinaries.releaseId, rel.id));
  if (!bin) return null;
  const now = ctx.clock.now();
  if (job.status !== 'downloading') {
    await ctx.db
      .update(otaJobs)
      .set({ status: 'downloading', startedAt: job.startedAt ?? now, updatedAt: now })
      .where(eq(otaJobs.id, job.id));
    ctx.bus.publish({ type: 'device', deviceId: device.id, elderId: device.elderId }, device.elderId);
  }
  let data = bin.data;
  const corrupt = job.faultInjection === 'corrupt_download';
  if (corrupt) {
    // teste do PI: altera bytes no meio da imagem, mantendo o tamanho e o SHA-256 anunciado
    data = Buffer.from(data);
    const mid = Math.floor(data.length / 2);
    for (let i = mid; i < Math.min(data.length, mid + 64); i++) data[i] = data[i]! ^ 0xff;
  }
  return { data, sha256: rel.sha256, version: rel.version, corrupt };
}

export async function jobsForDevice(db: DbOrTx, deviceId: string, limit = 20): Promise<OtaJobRow[]> {
  return db.select().from(otaJobs).where(eq(otaJobs.deviceId, deviceId)).orderBy(desc(otaJobs.createdAt)).limit(limit);
}

