/**
 * Saúde do sistema (administrador): instância, banco, fila de avisos, tempos (p50/p95/p99),
 * pulseiras e tarefas periódicas. Os percentis do caminho do alerta saem direto do banco.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { and, count, eq, gt, gte, inArray, isNotNull, lte, ne, sql, type SQLWrapper } from 'drizzle-orm';
import { DEFAULTS, LatencyMetric, type LatencyStats, type SystemHealth } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { alertNotifications, alerts, devices } from '../db/schema.js';
import { HttpGroup } from './metrics.js';

export const API_VERSION = '1.0.0';

const DAY_MS = 86_400_000;
const LATENCY_WINDOW_DAYS = 30;
const MB = 1_048_576;

const backupStatusFile = z.object({ lastAt: z.iso.datetime(), sizeBytes: z.number(), uploaded: z.boolean() });
const restoreStatusFile = z.object({ at: z.iso.datetime(), ok: z.boolean() });

const dbInfoResult = z.object({
  rows: z.array(z.object({ version: z.string(), size: z.coerce.number() })).min(1),
});

/** Milissegundos entre dois instantes, sem negativos (relógio da pulseira um pouco adiantado). */
function msBetween(later: SQLWrapper, earlier: SQLWrapper) {
  return sql`greatest(0, extract(epoch from (${later} - ${earlier})) * 1000)`;
}

function percentiles(expr: SQLWrapper) {
  return {
    n: sql<number>`count(${expr})`.mapWith(Number),
    p50: sql<number | null>`percentile_cont(0.5) within group (order by ${expr})`.mapWith(Number),
    p95: sql<number | null>`percentile_cont(0.95) within group (order by ${expr})`.mapWith(Number),
    p99: sql<number | null>`percentile_cont(0.99) within group (order by ${expr})`.mapWith(Number),
  };
}

interface PercentileRow {
  n: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
}

function roundOrNull(v: number | null | undefined): number | null {
  return v === null || v === undefined ? null : Math.round(v);
}

function toStats(row: PercentileRow | undefined): LatencyStats {
  return { n: row?.n ?? 0, p50Ms: roundOrNull(row?.p50), p95Ms: roundOrNull(row?.p95), p99Ms: roundOrNull(row?.p99) };
}

async function alertLatencies(ctx: AppContext, now: Date) {
  const since = new Date(now.getTime() - LATENCY_WINDOW_DAYS * DAY_MS);
  const recent = and(gte(alerts.receivedAt, since), lte(alerts.receivedAt, now), isNotNull(alerts.windowEndedAt));
  const firstNotice = ctx.db
    .select({ ms: msBetween(sql`min(${alertNotifications.sentAt})`, alerts.receivedAt).as('ms') })
    .from(alerts)
    .innerJoin(alertNotifications, eq(alertNotifications.alertId, alerts.id))
    .where(
      and(
        gte(alerts.receivedAt, since),
        lte(alerts.receivedAt, now),
        isNotNull(alertNotifications.sentAt),
        inArray(alertNotifications.channel, ['push', 'sms']),
      ),
    )
    .groupBy(alerts.id, alerts.receivedAt)
    .as('first_notice');
  const [[deviceToServer], [serverToNotice], [fallToPhone]] = await Promise.all([
    ctx.db
      .select(percentiles(msBetween(alerts.receivedAt, alerts.windowEndedAt)))
      .from(alerts)
      .where(and(recent, ne(alerts.status, 'cancelled'))),
    ctx.db.select(percentiles(firstNotice.ms)).from(firstNotice),
    ctx.db
      .select(percentiles(msBetween(alerts.displayedAt, alerts.windowEndedAt)))
      .from(alerts)
      .where(and(recent, isNotNull(alerts.displayedAt))),
  ]);
  return { deviceToServer: toStats(deviceToServer), serverToNotice: toStats(serverToNotice), fallToPhone: toStats(fallToPhone) };
}

async function queueState(ctx: AppContext, now: Date): Promise<SystemHealth['queue']> {
  const [pending] = await ctx.db
    .select({
      due: sql<number>`count(*) filter (where ${lte(alertNotifications.scheduledAt, now)})`.mapWith(Number),
      upcoming: sql<number>`count(*) filter (where ${gt(alertNotifications.scheduledAt, now)})`.mapWith(Number),
      oldestDue: sql<Date | null>`min(${alertNotifications.scheduledAt}) filter (where ${lte(alertNotifications.scheduledAt, now)})`.mapWith(
        alertNotifications.scheduledAt,
      ),
    })
    .from(alertNotifications)
    .where(eq(alertNotifications.status, 'scheduled'));
  const byStatus = await ctx.db
    .select({ status: alertNotifications.status, n: count() })
    .from(alertNotifications)
    .where(and(gte(alertNotifications.scheduledAt, new Date(now.getTime() - DAY_MS)), lte(alertNotifications.scheduledAt, now)))
    .groupBy(alertNotifications.status);
  const total = (status: (typeof byStatus)[number]['status']) => byStatus.find((r) => r.status === status)?.n ?? 0;
  const oldestDue = pending?.oldestDue ?? null;
  return {
    due: pending?.due ?? 0,
    oldestDueS: oldestDue ? Math.max(0, Math.round((now.getTime() - oldestDue.getTime()) / 1000)) : null,
    upcoming: pending?.upcoming ?? 0,
    last24h: {
      sent: total('sent'),
      delivered: total('delivered'),
      opened: total('opened'),
      failed: total('failed'),
      skipped: total('skipped'),
      cancelled: total('cancelled'),
    },
  };
}

async function databaseState(ctx: AppContext): Promise<SystemHealth['database']> {
  const t0 = performance.now();
  try {
    await ctx.db.execute(sql`select 1`);
  } catch {
    return { ok: false, pingMs: null, version: null, sizeMb: null };
  }
  const pingMs = Math.round((performance.now() - t0) * 10) / 10;
  const info = dbInfoResult.safeParse(
    await ctx.db
      .execute(sql`select current_setting('server_version') as version, pg_database_size(current_database()) as size`)
      .catch(() => null),
  );
  if (!info.success) return { ok: true, pingMs, version: null, sizeMb: null };
  const [row] = info.data.rows;
  return { ok: true, pingMs, version: row?.version ?? null, sizeMb: row ? Math.round((row.size / MB) * 10) / 10 : null };
}

async function deviceState(ctx: AppContext, now: Date): Promise<SystemHealth['devices']> {
  const onlineSince = new Date(now.getTime() - DEFAULTS.offlineAfterS * 1000);
  const [row] = await ctx.db
    .select({
      active: count(),
      online: sql<number>`count(*) filter (where ${gte(devices.lastSeenAt, onlineSince)})`.mapWith(Number),
    })
    .from(devices)
    .where(eq(devices.status, 'active'));
  return { active: row?.active ?? 0, online: row?.online ?? 0, duplicatesIgnored: ctx.metrics.duplicatesIgnored };
}

async function readStatus<T>(dir: string, file: string, schema: z.ZodType<T>): Promise<T | null> {
  const text = await fs.readFile(path.join(dir, file), 'utf8').catch(() => null);
  if (text === null) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function backupState(ctx: AppContext): Promise<SystemHealth['backup']> {
  const dir = ctx.config.BACKUP_STATUS_DIR;
  const [backup, restore] = dir
    ? await Promise.all([readStatus(dir, 'backup-status.json', backupStatusFile), readStatus(dir, 'restore-status.json', restoreStatusFile)])
    : [null, null];
  return {
    lastAt: backup?.lastAt ?? null,
    sizeMb: backup ? Math.round((backup.sizeBytes / MB) * 10) / 10 : null,
    offsite: backup?.uploaded ?? null,
    restoreTestAt: restore?.at ?? null,
    restoreOk: restore?.ok ?? null,
  };
}

export async function getSystemHealth(ctx: AppContext): Promise<SystemHealth> {
  const now = ctx.clock.now();
  const [database, queue, alertPath, deviceSummary, backup] = await Promise.all([
    databaseState(ctx),
    queueState(ctx, now),
    alertLatencies(ctx, now),
    deviceState(ctx, now),
    backupState(ctx),
  ]);
  const metrics = ctx.metrics;
  const { errors: deviceErrors, ...apiDevice } = metrics.httpStats(HttpGroup.Device);
  const { errors: panelErrors, ...apiPanel } = metrics.httpStats(HttpGroup.Panel);
  return {
    at: new Date().toISOString(),
    instance: {
      name: ctx.config.INSTANCE_NAME ?? os.hostname(),
      startedAt: metrics.startedAt.toISOString(),
      version: API_VERSION,
      revision: ctx.config.APP_REVISION ?? null,
      node: process.version,
      rssMb: Math.round(process.memoryUsage().rss / MB),
      leader: metrics.isLeader(),
      streams: ctx.bus.size,
    },
    database,
    queue,
    latency: {
      [LatencyMetric.DeviceToServer]: alertPath.deviceToServer,
      [LatencyMetric.ServerToNotice]: alertPath.serverToNotice,
      [LatencyMetric.FallToPhone]: alertPath.fallToPhone,
      [LatencyMetric.ApiDevice]: apiDevice,
      [LatencyMetric.ApiPanel]: apiPanel,
    },
    http: { requests15m: apiDevice.n + apiPanel.n, errors15m: deviceErrors + panelErrors },
    devices: deviceSummary,
    backup,
    jobs: metrics.jobList().map((j) => ({
      name: j.name,
      everyS: j.everyS,
      runs: j.runs,
      lastRunAt: j.lastRunAt?.toISOString() ?? null,
      lastMs: j.lastMs,
      lastError: j.lastError,
    })),
  };
}
