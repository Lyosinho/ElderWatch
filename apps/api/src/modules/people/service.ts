/**
 * Pessoas acompanhadas: barra lateral, visão geral (slides 4 e 5), página da pessoa (slide 7),
 * leituras por período (RF14) e cadastro (administração, consentimento, LGPD).
 */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, max, ne, or } from 'drizzle-orm';
import {
  feedKindSchema,
  normalizePhone,
  type ElderAdminInput,
  type ElderDetail,
  type ElderFull,
  type FeedItem,
  type OverviewResponse,
  type PeopleResponse,
  type ReadingPeriod,
  type ReadingsResponse,
  type SeriesPoint,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import {
  alertEvents,
  alerts,
  contacts,
  deviceEvents,
  deviceHeartbeats,
  devices,
  elderCaregivers,
  elders,
  notices,
  readings,
  users,
  type AlertRow,
  type DeviceRow,
  type ElderRow,
} from '../../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../../errors.js';
import {
  assertKeepsCaregiver,
  canAccessElder,
  getAccessibleElder,
  isAdmin,
  listAccessibleElders,
  requireAdmin,
  type AuthUser,
} from '../../auth/access.js';
import { DAY, HOUR, MINUTE, startOfDay } from '../../lib/time.js';
import { alertSummary, alertUserIds, deviceState, elderAge, elderRef, loadUsers } from '../serializers.js';
import { aggregateRecipients } from '../contacts/service.js';
import { buildPersonSummaries, loadActiveAlerts } from './state.js';
import { audit } from '../privacy/audit.js';

async function hrSeries(db: DbOrTx, elderId: string, from: Date, to: Date, field: 'hr' | 'spo2'): Promise<SeriesPoint[]> {
  const col = field === 'hr' ? readings.hr : readings.spo2;
  const rows = await db
    .select({ t: readings.measuredAt, v: col })
    .from(readings)
    .where(and(eq(readings.elderId, elderId), isNotNull(col), gte(readings.measuredAt, from), lte(readings.measuredAt, to)))
    .orderBy(asc(readings.measuredAt));
  return rows.map((r) => [r.t.getTime(), r.v!] as SeriesPoint);
}

export async function getPeople(ctx: AppContext, user: AuthUser): Promise<PeopleResponse> {
  const now = ctx.clock.now();
  const list = await listAccessibleElders(ctx.db, user);
  return { serverTime: now.toISOString(), people: await buildPersonSummaries(ctx, ctx.db, list, now, { includeTest: isAdmin(user) }) };
}

/** Itens do resumo do dia ("Hoje"): avisos e alertas de hoje, mais recentes primeiro. */
/** Os `limit` registros mais recentes de hoje (avisos e alertas) e quantos há no total. */
async function todayFeed(
  ctx: AppContext,
  user: AuthUser,
  list: ElderRow[],
  now: Date,
  limit: number,
): Promise<{ items: FeedItem[]; total: number }> {
  if (list.length === 0) return { items: [], total: 0 };
  const byId = new Map(list.map((e) => [e.id, e]));
  const ids = [...byId.keys()];
  const from = startOfDay(now, ctx.config.APP_TIMEZONE);
  const noticeWhere = and(
    inArray(notices.elderId, ids),
    gte(notices.at, from),
    lte(notices.at, now),
    ne(notices.type, 'device_online'),
  );
  const noticeRows = await ctx.db.select().from(notices).where(noticeWhere).orderBy(desc(notices.at)).limit(limit);
  const [noticeCount] = await ctx.db.select({ n: count() }).from(notices).where(noticeWhere);
  const alertConds = [inArray(alerts.elderId, ids), gte(alerts.triggeredAt, from), lte(alerts.receivedAt, now)];
  if (!isAdmin(user)) alertConds.push(eq(alerts.testMode, false));
  const alertWhere = and(...alertConds);
  const alertRows = await ctx.db.select().from(alerts).where(alertWhere).orderBy(desc(alerts.triggeredAt)).limit(limit);
  const [alertCount] = await ctx.db.select({ n: count() }).from(alerts).where(alertWhere);
  const users = await loadUsers(ctx.db, alertRows.flatMap(alertUserIds));
  const items: FeedItem[] = [];
  for (const n of noticeRows) {
    const kind = feedKindSchema.safeParse(n.type);
    if (!kind.success) continue;
    const elder = byId.get(n.elderId)!;
    const ended = n.endedAt && n.endedAt <= now ? n.endedAt : null;
    items.push({
      id: `notice:${n.id}`,
      at: n.at.toISOString(),
      elder: elderRef(elder),
      kind: kind.data,
      endedAt: ended?.toISOString() ?? null,
      alert: null,
      data: { ...n.data, ...(ended ? { durationMs: ended.getTime() - n.at.getTime() } : {}) },
    });
  }
  for (const a of alertRows) {
    const elder = byId.get(a.elderId)!;
    items.push({
      id: `alert:${a.id}`,
      at: a.triggeredAt.toISOString(),
      elder: elderRef(elder),
      kind: a.status === 'cancelled' ? 'alert_cancelled' : 'alert',
      endedAt: null,
      alert: alertSummary(a, elder, users),
      data: {},
    });
  }
  items.sort((x, y) => y.at.localeCompare(x.at));
  return { items: items.slice(0, limit), total: (noticeCount?.n ?? 0) + (alertCount?.n ?? 0) };
}

export async function getOverview(ctx: AppContext, user: AuthUser, todayLimit: number): Promise<OverviewResponse> {
  const now = ctx.clock.now();
  const list = await listAccessibleElders(ctx.db, user);
  const ids = list.map((e) => e.id);
  // alertas em modo de teste só existem para administradores (D18)
  const includeTest = isAdmin(user);
  const people = await buildPersonSummaries(ctx, ctx.db, list, now, { includeTest });
  const withSeries = [];
  for (const p of people) {
    withSeries.push({ ...p, hr6h: await hrSeries(ctx.db, p.elder.id, new Date(now.getTime() - 6 * HOUR), now, 'hr') });
  }
  // todos os alertas abertos (uma pessoa pode ter mais de um), do mais antigo para o mais novo
  const openRows = await loadActiveAlerts(ctx.db, ids, now, includeTest);
  const openUsers = await loadUsers(ctx.db, openRows.flatMap(alertUserIds));
  const elderById = new Map(list.map((e) => [e.id, e]));
  const activeAlerts = openRows
    .map((a) => alertSummary(a, elderById.get(a.elderId)!, openUsers))
    .sort((x, y) => x.receivedAt.localeCompare(y.receivedAt));

  let lastFall: OverviewResponse['lastFall'] = null;
  let lastSyncAt: string | null = null;
  if (ids.length) {
    const [fall] = await ctx.db
      .select({ elderId: alerts.elderId, at: alerts.triggeredAt })
      .from(alerts)
      .where(
        and(
          inArray(alerts.elderId, ids),
          eq(alerts.trigger, 'fall'),
          ne(alerts.status, 'cancelled'),
          eq(alerts.testMode, false),
          or(isNull(alerts.outcome), ne(alerts.outcome, 'false_alarm')),
          lte(alerts.triggeredAt, now),
        ),
      )
      .orderBy(desc(alerts.triggeredAt))
      .limit(1);
    if (fall) {
      const elder = list.find((e) => e.id === fall.elderId)!;
      lastFall = { elder: elderRef(elder), at: fall.at.toISOString() };
    }
    const [sync] = await ctx.db
      .select({ last: max(devices.lastSeenAt) })
      .from(devices)
      .where(and(inArray(devices.elderId, ids), eq(devices.status, 'active'), lte(devices.lastSeenAt, now)));
    lastSyncAt = sync?.last ? new Date(sync.last).toISOString() : null;
  }
  const today = await todayFeed(ctx, user, list, now, todayLimit);
  return {
    serverTime: now.toISOString(),
    people: withSeries,
    activeAlerts,
    today: today.items,
    todayTotal: today.total,
    recipients: await aggregateRecipients(ctx.db, ids, user),
    lastFall,
    lastSyncAt,
  };
}

/**
 * Estimativa de quando a bateria acaba: regressão linear das últimas 6 h de telemetria sem
 * carregar, extrapolada a partir da carga atual até 0%.
 */
export async function estimateBatteryEmptyAt(db: DbOrTx, device: DeviceRow, now: Date): Promise<Date | null> {
  if (device.charging === true || device.batteryPct === null || !device.lastSeenAt) return null;
  const rows = await db
    .select({ t: deviceHeartbeats.receivedAt, pct: deviceHeartbeats.batteryPct, charging: deviceHeartbeats.charging })
    .from(deviceHeartbeats)
    .where(
      and(
        eq(deviceHeartbeats.deviceId, device.id),
        gte(deviceHeartbeats.receivedAt, new Date(now.getTime() - 6 * HOUR)),
        lte(deviceHeartbeats.receivedAt, now),
        isNotNull(deviceHeartbeats.batteryPct),
      ),
    )
    .orderBy(asc(deviceHeartbeats.receivedAt));
  // usa só o trecho depois da última carga
  let start = 0;
  rows.forEach((r, i) => {
    if (r.charging === true) start = i + 1;
  });
  const pts = rows.slice(start).filter((r) => r.pct !== null);
  if (pts.length < 3) return null;
  const t0 = pts[0]!.t.getTime();
  const span = pts[pts.length - 1]!.t.getTime() - t0;
  if (span < 30 * MINUTE) return null;
  const xs = pts.map((p) => (p.t.getTime() - t0) / HOUR);
  const ys = pts.map((p) => p.pct!);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  if (den === 0) return null;
  const slope = num / den; // %/h
  if (slope > -0.05) return null; // praticamente estável: sem estimativa
  const hoursLeft = device.batteryPct / -slope;
  return new Date(device.lastSeenAt.getTime() + hoursLeft * HOUR);
}

function elderFull(e: ElderRow, caregiverIds: string[], now: Date, tz: string): ElderFull {
  return {
    ...elderRef(e),
    phone: e.phone,
    livingSituation: e.livingSituation,
    addressLine: e.addressLine,
    district: e.district,
    city: e.city,
    accessNotes: e.accessNotes,
    accessNotesShort: e.accessNotesShort,
    homeWifiSsid: e.homeWifiSsid,
    hrNormalMin: e.hrNormalMin,
    hrNormalMax: e.hrNormalMax,
    spo2NormalMin: e.spo2NormalMin,
    birthDate: e.birthDate,
    age: elderAge(e, now, tz),
    consentAt: e.consentAt?.toISOString() ?? null,
    consentBy: e.consentBy,
    caregiverIds,
  };
}

async function caregiverIdsOf(db: DbOrTx, elderId: string): Promise<string[]> {
  const rows = await db.select({ userId: elderCaregivers.userId }).from(elderCaregivers).where(eq(elderCaregivers.elderId, elderId));
  return rows.map((r) => r.userId);
}

export async function getElderDetail(ctx: AppContext, user: AuthUser, elderId: string): Promise<ElderDetail> {
  const elder = await getAccessibleElder(ctx.db, user, elderId);
  const now = ctx.clock.now();
  const includeTest = isAdmin(user); // D18: modo de teste só para administradores
  const [person] = await buildPersonSummaries(ctx, ctx.db, [elder], now, { includeTest });
  const from = new Date(now.getTime() - DAY);
  const [device] = await ctx.db.select().from(devices).where(eq(devices.elderId, elder.id));
  const fallRows = await fallsBetween(ctx.db, elder.id, from, now, includeTest);
  const recentConds = [eq(alerts.elderId, elder.id), lte(alerts.receivedAt, now)];
  if (!isAdmin(user)) recentConds.push(eq(alerts.testMode, false));
  const recent = await ctx.db.select().from(alerts).where(and(...recentConds)).orderBy(desc(alerts.triggeredAt)).limit(3);
  const users = await loadUsers(ctx.db, recent.flatMap(alertUserIds));
  return {
    serverTime: now.toISOString(),
    person: person!,
    elder: elderFull(elder, await caregiverIdsOf(ctx.db, elder.id), now, ctx.config.APP_TIMEZONE),
    hr24h: await hrSeries(ctx.db, elder.id, from, now, 'hr'),
    spo2_24h: await hrSeries(ctx.db, elder.id, from, now, 'spo2'),
    falls: fallRows.map((f) => ({ alertId: f.id, at: f.at.toISOString() })),
    device: device
      ? {
          ...deviceState(device, now),
          batteryEmptyAt: (await estimateBatteryEmptyAt(ctx.db, device, now))?.toISOString() ?? null,
          atHome: elder.homeWifiSsid && device.wifiSsid ? elder.homeWifiSsid === device.wifiSsid : null,
        }
      : null,
    recentAlerts: recent.map((a) => alertSummary(a, elder, users)),
    canEdit: await canAccessElder(ctx.db, user, elder.id),
  };
}

/** Quedas não canceladas da pessoa no intervalo (marcadores dos gráficos). Modo de teste só para administradores (D18). */
async function fallsBetween(db: DbOrTx, elderId: string, from: Date, to: Date, includeTest: boolean) {
  const conds = [
    eq(alerts.elderId, elderId),
    eq(alerts.trigger, 'fall'),
    ne(alerts.status, 'cancelled'),
    gte(alerts.triggeredAt, from),
    lte(alerts.triggeredAt, to),
  ];
  if (!includeTest) conds.push(eq(alerts.testMode, false));
  return db
    .select({ id: alerts.id, at: alerts.triggeredAt })
    .from(alerts)
    .where(and(...conds))
    .orderBy(asc(alerts.triggeredAt));
}

const BUCKETS: Record<ReadingPeriod, number> = { 1: 10, 7: 60, 30: 240, 90: 720 };

/** Batimentos e oxigenação por período (RF14): médias por intervalo e estatísticas. */
export async function getReadings(ctx: AppContext, user: AuthUser, elderId: string, days: ReadingPeriod): Promise<ReadingsResponse> {
  const elder = await getAccessibleElder(ctx.db, user, elderId);
  const now = ctx.clock.now();
  const from = new Date(now.getTime() - days * DAY);
  const rows = await ctx.db
    .select({ t: readings.measuredAt, hr: readings.hr, spo2: readings.spo2 })
    .from(readings)
    .where(and(eq(readings.elderId, elder.id), gte(readings.measuredAt, from), lte(readings.measuredAt, now)))
    .orderBy(asc(readings.measuredAt));
  const bucketMs = BUCKETS[days] * MINUTE;
  const agg = (field: 'hr' | 'spo2'): SeriesPoint[] => {
    const sums = new Map<number, { s: number; n: number }>();
    for (const r of rows) {
      const v = r[field];
      if (v === null) continue;
      const b = Math.floor((r.t.getTime() - from.getTime()) / bucketMs);
      const cur = sums.get(b) ?? { s: 0, n: 0 };
      cur.s += v;
      cur.n += 1;
      sums.set(b, cur);
    }
    return [...sums.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([b, { s, n }]) => [from.getTime() + b * bucketMs + bucketMs / 2, Math.round((s / n) * 10) / 10] as SeriesPoint);
  };
  const hrs = rows.map((r) => r.hr).filter((v): v is number => v !== null);
  const sps = rows.map((r) => r.spo2).filter((v): v is number => v !== null);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    serverTime: now.toISOString(),
    from: from.toISOString(),
    to: now.toISOString(),
    bucketMinutes: BUCKETS[days],
    hr: agg('hr'),
    spo2: agg('spo2'),
    falls: (await fallsBetween(ctx.db, elder.id, from, now, isAdmin(user))).map((f) => ({ alertId: f.id, at: f.at.toISOString() })),
    stats: {
      hrAvg: avg(hrs),
      hrMin: hrs.length ? Math.min(...hrs) : null,
      hrMax: hrs.length ? Math.max(...hrs) : null,
      spo2Avg: avg(sps),
      spo2Min: sps.length ? Math.min(...sps) : null,
      count: rows.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Cadastro
// ---------------------------------------------------------------------------

const ADMIN_ONLY_FIELDS = ['name', 'shortName', 'pronoun', 'birthDate', 'caregiverIds'] as const;

function careColumns(input: Partial<ElderAdminInput>) {
  const out: Partial<typeof elders.$inferInsert> = {};
  if (input.phone !== undefined) out.phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.livingSituation !== undefined) out.livingSituation = input.livingSituation || null;
  if (input.addressLine !== undefined) out.addressLine = input.addressLine || null;
  if (input.district !== undefined) out.district = input.district || null;
  if (input.city !== undefined) out.city = input.city || null;
  if (input.accessNotes !== undefined) out.accessNotes = input.accessNotes || null;
  if (input.accessNotesShort !== undefined) out.accessNotesShort = input.accessNotesShort || null;
  if (input.homeWifiSsid !== undefined) out.homeWifiSsid = input.homeWifiSsid || null;
  if (input.hrNormalMin !== undefined) out.hrNormalMin = input.hrNormalMin;
  if (input.hrNormalMax !== undefined) out.hrNormalMax = input.hrNormalMax;
  if (input.spo2NormalMin !== undefined) out.spo2NormalMin = input.spo2NormalMin;
  if (input.name !== undefined) out.name = input.name;
  if (input.shortName !== undefined) out.shortName = input.shortName;
  if (input.pronoun !== undefined) out.pronoun = input.pronoun;
  if (input.birthDate !== undefined) out.birthDate = input.birthDate;
  return out;
}

async function setCaregivers(db: DbOrTx, elderId: string, ids: string[], now: Date): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length) {
    const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, unique));
    if (found.length !== unique.length) throw badRequest('invalid_user', 'Uma das contas escolhidas não existe.');
  }
  await db.delete(elderCaregivers).where(eq(elderCaregivers.elderId, elderId));
  if (unique.length) await db.insert(elderCaregivers).values(unique.map((userId) => ({ elderId, userId, createdAt: now })));
}

export async function updateElder(ctx: AppContext, user: AuthUser, elderId: string, input: Partial<ElderAdminInput>): Promise<void> {
  const elder = await getAccessibleElder(ctx.db, user, elderId);
  if (!isAdmin(user) && ADMIN_ONLY_FIELDS.some((f) => input[f] !== undefined)) {
    throw forbidden('Somente a equipe administradora pode alterar nome, data de nascimento e vínculos.');
  }
  const min = input.hrNormalMin ?? elder.hrNormalMin;
  const maxV = input.hrNormalMax ?? elder.hrNormalMax;
  if (min >= maxV) throw badRequest('invalid_range', 'A faixa normal precisa ter o mínimo menor que o máximo.');
  const now = ctx.clock.now();
  await ctx.db.transaction(async (tx) => {
    const cols = careColumns(input);
    if (Object.keys(cols).length) await tx.update(elders).set({ ...cols, updatedAt: now }).where(eq(elders.id, elder.id));
    if (input.caregiverIds) {
      await assertKeepsCaregiver(tx, [elder.id], { caregiverIds: input.caregiverIds }); // RN04
      await setCaregivers(tx, elder.id, input.caregiverIds, now);
    }
  });
  if (input.caregiverIds) ctx.bus.accessChanged();
  ctx.bus.publish({ type: 'person', elderId: elder.id }, elder.id);
}

export async function createElder(ctx: AppContext, user: AuthUser, input: ElderAdminInput): Promise<string> {
  requireAdmin(user);
  if (input.hrNormalMin >= input.hrNormalMax) throw badRequest('invalid_range', 'A faixa normal precisa ter o mínimo menor que o máximo.');
  const now = ctx.clock.now();
  const id = ctx.newId();
  await ctx.db.transaction(async (tx) => {
    await tx.insert(elders).values({ id, ...(careColumns(input) as typeof elders.$inferInsert), createdAt: now, updatedAt: now });
    await setCaregivers(tx, id, input.caregiverIds, now);
  });
  ctx.bus.accessChanged();
  return id;
}

export async function deleteElder(ctx: AppContext, user: AuthUser, elderId: string, ip?: string): Promise<void> {
  requireAdmin(user);
  const [elder] = await ctx.db.select().from(elders).where(eq(elders.id, elderId));
  if (!elder) throw notFound('Pessoa não encontrada.');
  const [dev] = await ctx.db.select({ id: devices.id }).from(devices).where(eq(devices.elderId, elderId));
  if (dev) throw conflict('device_linked', 'Desvincule a pulseira antes de excluir os dados desta pessoa.');
  await ctx.db.transaction(async (tx) => {
    // Os eventos brutos dos alertas (com batimentos, oxigenação e medidas da queda) ficam ligados à
    // pulseira, não à pessoa: sem apagá-los aqui, sobreviveriam à exclusão definitiva (LGPD, D14).
    const raw = await tx
      .select({ deviceId: alerts.deviceId, eventId: alerts.deviceEventId })
      .from(alerts)
      .where(and(eq(alerts.elderId, elderId), isNotNull(alerts.deviceId)));
    const byDevice = new Map<string, string[]>();
    for (const r of raw) byDevice.set(r.deviceId!, [...(byDevice.get(r.deviceId!) ?? []), r.eventId]);
    for (const [deviceId, eventIds] of byDevice) {
      for (let i = 0; i < eventIds.length; i += 500) {
        await tx
          .delete(deviceEvents)
          .where(and(eq(deviceEvents.deviceId, deviceId), inArray(deviceEvents.eventId, eventIds.slice(i, i + 500))));
      }
    }
    await tx.delete(elders).where(eq(elders.id, elderId));
    // só o id: depois da exclusão nada identifica a pessoa (LGPD, art. 16)
    await audit(ctx, tx, { userId: user.id, action: 'delete_elder', entity: 'elder', entityId: elderId, ip: ip ?? null });
  });
  ctx.bus.accessChanged();
}

export async function recordConsent(ctx: AppContext, user: AuthUser, elderId: string, givenBy: string, notes?: string, ip?: string): Promise<void> {
  const elder = await getAccessibleElder(ctx.db, user, elderId);
  const now = ctx.clock.now();
  await ctx.db.transaction(async (tx) => {
    await tx.update(elders).set({ consentAt: now, consentBy: givenBy, consentNotes: notes ?? null, updatedAt: now }).where(eq(elders.id, elder.id));
    await audit(ctx, tx, { userId: user.id, action: 'consent_recorded', entity: 'elder', entityId: elder.id, ip: ip ?? null });
  });
  ctx.bus.publish({ type: 'person', elderId: elder.id }, elder.id);
}

/**
 * Revogação (LGPD, art. 8 §5): a pulseira para de monitorar na hora e só volta com um novo
 * consentimento. O que já foi guardado fica até alguém pedir a exclusão.
 */
export async function revokeConsent(ctx: AppContext, user: AuthUser, elderId: string, ip?: string): Promise<void> {
  const elder = await getAccessibleElder(ctx.db, user, elderId);
  const now = ctx.clock.now();
  const paused = await ctx.db.transaction(async (tx) => {
    await tx.update(elders).set({ consentAt: null, consentBy: null, consentNotes: null, updatedAt: now }).where(eq(elders.id, elder.id));
    const rows = await tx
      .update(devices)
      .set({ status: 'inactive', activatedAt: null, updatedAt: now })
      .where(and(eq(devices.elderId, elder.id), eq(devices.status, 'active')))
      .returning({ id: devices.id });
    await audit(ctx, tx, { userId: user.id, action: 'consent_revoked', entity: 'elder', entityId: elder.id, ip: ip ?? null });
    return rows;
  });
  for (const d of paused) ctx.bus.publish({ type: 'device', deviceId: d.id, elderId: elder.id }, elder.id);
  ctx.bus.publish({ type: 'person', elderId: elder.id }, elder.id);
}

/** Portabilidade (LGPD): todos os dados de um idoso em JSON. */
export async function exportElder(ctx: AppContext, user: AuthUser, elderId: string, ip?: string) {
  requireAdmin(user);
  const [elder] = await ctx.db.select().from(elders).where(eq(elders.id, elderId));
  if (!elder) throw notFound('Pessoa não encontrada.');
  const db = ctx.db;
  const alertRows: AlertRow[] = await db.select().from(alerts).where(eq(alerts.elderId, elderId)).orderBy(asc(alerts.triggeredAt));
  const alertIds = alertRows.map((a) => a.id);
  const data = {
    exportedAt: ctx.clock.now().toISOString(),
    elder,
    caregivers: await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .innerJoin(elderCaregivers, eq(elderCaregivers.userId, users.id))
      .where(eq(elderCaregivers.elderId, elderId)),
    contacts: await db.select().from(contacts).where(eq(contacts.elderId, elderId)),
    device: (await db.select({ id: devices.id, serial: devices.serial, fwVersion: devices.fwVersion }).from(devices).where(eq(devices.elderId, elderId)))[0] ?? null,
    readings: await db
      .select({ measuredAt: readings.measuredAt, hr: readings.hr, spo2: readings.spo2, mode: readings.mode })
      .from(readings)
      .where(eq(readings.elderId, elderId))
      .orderBy(asc(readings.measuredAt)),
    alerts: alertRows,
    alertEvents: alertIds.length ? await db.select().from(alertEvents).where(inArray(alertEvents.alertId, alertIds)) : [],
    notices: await db.select().from(notices).where(eq(notices.elderId, elderId)),
  };
  await audit(ctx, ctx.db, { userId: user.id, action: 'export_elder', entity: 'elder', entityId: elderId, ip: ip ?? null });
  return data;
}

