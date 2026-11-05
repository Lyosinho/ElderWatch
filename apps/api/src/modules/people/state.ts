/**
 * Estado resumido de cada pessoa (anel verde/roxo/laranja da barra lateral) e leituras recentes.
 */
import { and, desc, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import { DEFAULTS, type PersonSummary } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import { alerts, devices, readings, type AlertRow, type DeviceRow, type ElderRow } from '../../db/schema.js';
import { DAY } from '../../lib/time.js';
import { alertSummary, alertUserIds, deviceState, elderAge, elderRef, isDeviceOnline, loadUsers } from '../serializers.js';

export interface PersonBundle {
  elder: ElderRow;
  device: DeviceRow | null;
  activeAlert: AlertRow | null;
}

export async function loadDevicesByElder(db: DbOrTx, elderIds: string[]): Promise<Map<string, DeviceRow>> {
  const map = new Map<string, DeviceRow>();
  if (elderIds.length === 0) return map;
  const rows = await db.select().from(devices).where(inArray(devices.elderId, elderIds));
  for (const d of rows) if (d.elderId) map.set(d.elderId, d);
  return map;
}

/**
 * Alertas abertos por idoso (o mais recente de cada um), até o instante `now`. Os de modo de
 * teste só entram para administradores (`includeTest`, D18).
 */
export async function loadActiveAlerts(db: DbOrTx, elderIds: string[], now: Date, includeTest: boolean): Promise<AlertRow[]> {
  if (elderIds.length === 0) return [];
  const conds = [inArray(alerts.elderId, elderIds), eq(alerts.status, 'open'), lte(alerts.receivedAt, now)];
  if (!includeTest) conds.push(eq(alerts.testMode, false));
  return db
    .select()
    .from(alerts)
    .where(and(...conds))
    .orderBy(desc(alerts.receivedAt));
}

export async function latestHr(db: DbOrTx, elderId: string, now: Date): Promise<{ bpm: number; at: Date } | null> {
  const [r] = await db
    .select({ hr: readings.hr, at: readings.measuredAt })
    .from(readings)
    .where(
      and(
        eq(readings.elderId, elderId),
        isNotNull(readings.hr),
        lte(readings.measuredAt, now),
        gte(readings.measuredAt, new Date(now.getTime() - DAY)),
      ),
    )
    .orderBy(desc(readings.measuredAt))
    .limit(1);
  return r && r.hr !== null ? { bpm: r.hr, at: r.at } : null;
}

export async function latestSpo2(db: DbOrTx, elderId: string, now: Date): Promise<{ pct: number; at: Date } | null> {
  const [r] = await db
    .select({ spo2: readings.spo2, at: readings.measuredAt })
    .from(readings)
    .where(
      and(
        eq(readings.elderId, elderId),
        isNotNull(readings.spo2),
        lte(readings.measuredAt, now),
        gte(readings.measuredAt, new Date(now.getTime() - DAY)),
      ),
    )
    .orderBy(desc(readings.measuredAt))
    .limit(1);
  return r && r.spo2 !== null ? { pct: r.spo2, at: r.at } : null;
}

/**
 * Atenção com a pulseira (roxo). Prioridade: sem sinal > fora do pulso > bateria baixa, porque
 * sem sinal nada é monitorado e fora do pulso as quedas não são detectadas.
 */
export function attentionFor(device: DeviceRow | null, now: Date): PersonSummary['attention'] {
  if (!device || device.status !== 'active') return { kind: 'no_device', since: null, batteryPct: null };
  if (!isDeviceOnline(device, now)) {
    return { kind: 'offline', since: device.lastSeenAt?.toISOString() ?? null, batteryPct: device.batteryPct };
  }
  if (device.onWrist === false) {
    return { kind: 'off_wrist', since: device.onWristChangedAt?.toISOString() ?? null, batteryPct: device.batteryPct };
  }
  if (device.batteryPct !== null && device.batteryPct <= DEFAULTS.batteryLowPct && device.charging !== true) {
    return { kind: 'battery_low', since: device.batteryLowNotifiedAt?.toISOString() ?? null, batteryPct: device.batteryPct };
  }
  return null;
}

export async function buildPersonSummaries(
  ctx: AppContext,
  db: DbOrTx,
  elderRows: ElderRow[],
  now: Date,
  opts: { includeTest: boolean },
): Promise<PersonSummary[]> {
  const ids = elderRows.map((e) => e.id);
  const devicesByElder = await loadDevicesByElder(db, ids);
  const open = await loadActiveAlerts(db, ids, now, opts.includeTest);
  const openByElder = new Map<string, AlertRow>();
  for (const a of open) if (!openByElder.has(a.elderId)) openByElder.set(a.elderId, a);
  const users = await loadUsers(db, open.flatMap(alertUserIds));
  const out: PersonSummary[] = [];
  for (const e of elderRows) {
    const device = devicesByElder.get(e.id) ?? null;
    const active = openByElder.get(e.id) ?? null;
    const attention = attentionFor(device, now);
    const hr = await latestHr(db, e.id, now);
    const spo2 = await latestSpo2(db, e.id, now);
    const state: PersonSummary['state'] = active
      ? 'alert'
      : attention?.kind === 'no_device'
        ? 'inactive'
        : attention
          ? 'attention'
          : 'ok';
    out.push({
      elder: { ...elderRef(e), age: elderAge(e, now, ctx.config.APP_TIMEZONE), livingSituation: e.livingSituation },
      state,
      attention,
      activeAlert: active ? alertSummary(active, e, users) : null,
      lastHr: hr ? { bpm: hr.bpm, at: hr.at.toISOString() } : null,
      lastSpo2: spo2 ? { pct: spo2.pct, at: spo2.at.toISOString() } : null,
      device: device ? deviceState(device, now) : null,
    });
  }
  return out;
}
