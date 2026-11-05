/**
 * Conversão de linhas do banco para os objetos do contrato (packages/shared/src/api.ts).
 */
import { inArray } from 'drizzle-orm';
import {
  DEFAULTS,
  ageFrom,
  initials,
  type AlertSummary,
  type DeviceState,
  type ElderRef,
  type UserRef,
} from '@elderwatch/shared';
import type { DbOrTx } from '../db/client.js';
import { users, type AlertRow, type DeviceRow, type ElderRow, type UserRow } from '../db/schema.js';
import { isoOrNull } from '../lib/time.js';

export function userRef(u: Pick<UserRow, 'id' | 'name'>): UserRef {
  return { id: u.id, name: u.name, initials: initials(u.name) };
}

export function elderRef(e: Pick<ElderRow, 'id' | 'name' | 'shortName' | 'pronoun'>): ElderRef {
  return { id: e.id, name: e.name, shortName: e.shortName, initials: initials(e.name), pronoun: e.pronoun };
}

export function elderAge(e: Pick<ElderRow, 'birthDate'>, now: Date, tz: string): number {
  return ageFrom(e.birthDate, now, tz);
}

export function isDeviceOnline(d: Pick<DeviceRow, 'lastSeenAt'>, now: Date): boolean {
  return !!d.lastSeenAt && now.getTime() - d.lastSeenAt.getTime() < DEFAULTS.offlineAfterS * 1000;
}

export function deviceState(d: DeviceRow, now: Date): DeviceState {
  return {
    id: d.id,
    serial: d.serial,
    status: d.status,
    testMode: d.testMode,
    batteryPct: d.batteryPct,
    charging: d.charging,
    onWrist: d.onWrist,
    lastSeenAt: isoOrNull(d.lastSeenAt),
    online: isDeviceOnline(d, now),
    wifiSsid: d.wifiSsid,
    rssi: d.rssi,
    fwVersion: d.fwVersion,
    fwUpdatedAt: isoOrNull(d.fwUpdatedAt),
  };
}

export type UsersById = Map<string, Pick<UserRow, 'id' | 'name'>>;

export async function loadUsers(db: DbOrTx, ids: Iterable<string | null | undefined>): Promise<UsersById> {
  const unique = [...new Set([...ids].filter((x): x is string => !!x))];
  const map: UsersById = new Map();
  if (unique.length === 0) return map;
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, unique));
  for (const r of rows) map.set(r.id, r);
  return map;
}

export function alertUserIds(a: AlertRow): Array<string | null> {
  return [a.firstSeenBy, a.ackBy, a.closedBy];
}

export function alertSummary(a: AlertRow, elder: Pick<ElderRow, 'id' | 'name' | 'shortName' | 'pronoun'>, byId: UsersById): AlertSummary {
  const seenBy = a.firstSeenBy ? byId.get(a.firstSeenBy) : undefined;
  const ackBy = a.ackBy ? byId.get(a.ackBy) : undefined;
  const closedBy = a.closedBy ? byId.get(a.closedBy) : undefined;
  const sentAt = a.windowEndedAt;
  return {
    id: a.id,
    elder: elderRef(elder),
    deviceId: a.deviceId,
    trigger: a.trigger,
    status: a.status,
    testMode: a.testMode,
    triggeredAt: a.triggeredAt.toISOString(),
    sentAt: isoOrNull(sentAt),
    receivedAt: a.receivedAt.toISOString(),
    cancelledAt: isoOrNull(a.cancelledAt),
    cancelAfterMs: a.cancelAfterMs,
    impactG: a.impactG,
    firstSeen: a.firstSeenAt && seenBy ? { by: userRef(seenBy), at: a.firstSeenAt.toISOString() } : null,
    ack: a.ackAt && ackBy ? { by: userRef(ackBy), at: a.ackAt.toISOString() } : null,
    closed:
      a.status === 'closed' && a.closedAt && a.outcome
        ? {
            by: closedBy ? userRef(closedBy) : null,
            at: a.closedAt.toISOString(),
            outcome: a.outcome,
            note: a.outcomeNote,
          }
        : null,
    responseMs: responseMs(a),
  };
}

/**
 * Tempo de resposta (D04): primeira abertura − registro do alerta no servidor. As duas pontas
 * usam o relógio do servidor; o fim da janela vem do relógio da pulseira e, num alerta que ficou
 * na fila sem rede, incluiria o tempo offline como se fosse demora de quem cuida.
 */
export function responseMs(a: Pick<AlertRow, 'firstSeenAt' | 'receivedAt'>): number | null {
  if (!a.firstSeenAt) return null;
  return Math.max(0, a.firstSeenAt.getTime() - a.receivedAt.getTime());
}
