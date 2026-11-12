/**
 * Motor de alertas (docs/ARQUITETURA.md, "Motor de alertas"; DECISOES D02, D04, D13, D18).
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  DEFAULTS,
  triggerMatches,
  withinSchedule,
  type CallTarget,
  type AlertCancelledDeviceEvent,
  type AlertDeviceEvent,
  type AlertOutcome,
  type TelemetryRequest,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  alertEvents,
  alertNotifications,
  alerts,
  elders,
  readings,
  users,
  type AlertRow,
  type DeviceRow,
  type ElderRow,
} from '../../db/schema.js';
import { conflict, notFound } from '../../errors.js';
import { getAccessibleElder, isAdmin, usersWithAccess, type AuthUser } from '../../auth/access.js';
import { lockAlert } from '../../db/locks.js';
import { activeContactsOf } from '../contacts/service.js';
import { dispatchDueNotifications } from '../../notifications/dispatcher.js';

/** Evento SSE de alerta. Alertas em modo de teste só chegam aos administradores (D18). */
export function publishAlert(
  ctx: Pick<AppContext, 'bus'>,
  a: Pick<AlertRow, 'id' | 'elderId' | 'testMode'>,
  change: 'created' | 'updated' | 'closed',
): void {
  ctx.bus.publish({ type: 'alert', alertId: a.id, elderId: a.elderId, change }, a.elderId, { adminOnly: a.testMode });
}

/** Horários antes de 2020 indicam relógio da pulseira ainda não sincronizado. */
const MIN_VALID_TS = Date.UTC(2020, 0, 1);
/** Tolerância para relógio da pulseira adiantado. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

export type PostCommit = Array<() => Promise<void> | void>;

export interface IngestResult {
  status: 'created' | 'duplicate' | 'ignored';
  alertId?: string;
  reason?: string;
}

/** Normaliza os horários vindos da pulseira (D12). */
function deviceTimes(triggeredAtMs: number, endMs: number, receivedAt: Date, windowS: number) {
  const recv = receivedAt.getTime();
  let end = endMs;
  let start = triggeredAtMs;
  if (end < MIN_VALID_TS || end > recv + FUTURE_TOLERANCE_MS) end = recv;
  if (start < MIN_VALID_TS || start > end) start = end - windowS * 1000;
  return { triggeredAt: new Date(start), endedAt: new Date(end) };
}

async function ensureActiveDevice(tx: DbOrTx, device: DeviceRow): Promise<{ elder: ElderRow } | { reason: string }> {
  if (device.status !== 'active') return { reason: device.elderId ? 'device_inactive' : 'device_unassigned' };
  if (!device.elderId) return { reason: 'device_unassigned' };
  const [elder] = await tx.select().from(elders).where(eq(elders.id, device.elderId));
  if (!elder) return { reason: 'device_unassigned' };
  return { elder };
}

/**
 * Registra um alerta enviado pela pulseira (fim da janela de 15 s sem toque). Deve rodar dentro
 * da transação do evento; o despacho das notificações e o SSE ficam para depois do commit.
 */
export async function ingestAlert(
  ctx: AppContext,
  tx: Tx,
  device: DeviceRow,
  ev: AlertDeviceEvent,
  receivedAt: Date,
  after: PostCommit,
): Promise<IngestResult> {
  const check = await ensureActiveDevice(tx, device);
  if ('reason' in check) return { status: 'ignored', reason: check.reason };
  const { elder } = check;
  const { triggeredAt, endedAt } = deviceTimes(ev.triggeredAt, ev.windowEndedAt, receivedAt, DEFAULTS.cancelWindowS);
  const id = ctx.newId();
  const inserted = await tx
    .insert(alerts)
    .values({
      id,
      elderId: elder.id,
      deviceId: device.id,
      deviceEventId: ev.id,
      trigger: ev.trigger,
      status: 'open',
      testMode: device.testMode,
      triggeredAt,
      windowEndedAt: endedAt,
      receivedAt,
      impactG: ev.fall?.impactG ?? null,
      freeFallMs: ev.fall?.freeFallMs ?? null,
      stillS: ev.fall?.stillS ?? null,
      orientationChangeDeg: ev.fall?.orientationDeg ?? null,
      impactThresholdG: ev.fall?.thresholdG ?? null,
      hrAtTrigger: ev.hr ?? null,
      spo2AtTrigger: ev.spo2 ?? null,
      batteryPct: ev.battery ?? null,
      fwVersion: ev.fw,
      // numa queda, a imobilidade começa no impacto ("Sem se mexer … desde a queda")
      stillSince: ev.trigger === 'fall' ? triggeredAt : null,
      createdAt: receivedAt,
    })
    .onConflictDoNothing({ target: [alerts.deviceId, alerts.deviceEventId] })
    .returning();
  if (inserted.length === 0) {
    const [existing] = await tx
      .select({ id: alerts.id })
      .from(alerts)
      .where(and(eq(alerts.deviceId, device.id), eq(alerts.deviceEventId, ev.id)));
    return { status: 'duplicate', ...(existing ? { alertId: existing.id } : {}) };
  }
  const alert = inserted[0]!;
  // Os batimentos e a oxigenação que a pulseira informa no gatilho viram uma leitura no horário da
  // queda/SOS: sem ela, os gráficos ligariam a última leitura de rotina (até 10 min antes) direto à
  // primeira leitura pós-queda, como se o coração tivesse acelerado antes do evento.
  if (ev.hr != null || ev.spo2 != null) {
    await tx
      .insert(readings)
      .values({ elderId: elder.id, deviceId: device.id, measuredAt: triggeredAt, hr: ev.hr ?? null, spo2: ev.spo2 ?? null, mode: 'alert' })
      .onConflictDoNothing({ target: [readings.deviceId, readings.measuredAt] });
  }
  await tx.insert(alertEvents).values([
    {
      alertId: alert.id,
      type: 'detected',
      at: triggeredAt,
      data: {
        trigger: ev.trigger,
        ...(ev.fall
          ? {
              impactG: ev.fall.impactG,
              freeFallMs: ev.fall.freeFallMs,
              orientationDeg: ev.fall.orientationDeg,
              thresholdG: ev.fall.thresholdG,
            }
          : {}),
        cancelWindowS: Math.round((endedAt.getTime() - triggeredAt.getTime()) / 1000),
      },
    },
    {
      alertId: alert.id,
      type: 'sent',
      at: endedAt,
      // enviado bem depois do fim da janela = ficou na fila sem rede (RF07)
      data: { queued: receivedAt.getTime() - endedAt.getTime() > 30_000 },
    },
  ]);
  await planNotifications(ctx, tx, alert, elder, receivedAt);
  after.push(() => {
    publishAlert(ctx, alert, 'created');
    ctx.bus.publish({ type: 'person', elderId: elder.id }, elder.id);
    ctx.bus.publish({ type: 'feed', elderId: elder.id }, elder.id);
  });
  after.push(async () => {
    await dispatchDueNotifications(ctx, { alertId: alert.id });
  });
  return { status: 'created', alertId: alert.id };
}

/** Registro de cancelamento na pulseira (D02): sem notificação, aparece no histórico. */
export async function ingestCancelled(
  ctx: AppContext,
  tx: Tx,
  device: DeviceRow,
  ev: AlertCancelledDeviceEvent,
  receivedAt: Date,
  after: PostCommit,
): Promise<IngestResult> {
  const check = await ensureActiveDevice(tx, device);
  if ('reason' in check) return { status: 'ignored', reason: check.reason };
  const { elder } = check;
  const { triggeredAt, endedAt: cancelledAt } = deviceTimes(ev.triggeredAt, ev.cancelledAt, receivedAt, 1);
  const inserted = await tx
    .insert(alerts)
    .values({
      id: ctx.newId(),
      elderId: elder.id,
      deviceId: device.id,
      deviceEventId: ev.id,
      trigger: ev.trigger,
      status: 'cancelled',
      testMode: device.testMode,
      triggeredAt,
      cancelledAt,
      cancelAfterMs: Math.max(0, cancelledAt.getTime() - triggeredAt.getTime()),
      receivedAt,
      impactG: ev.fall?.impactG ?? null,
      freeFallMs: ev.fall?.freeFallMs ?? null,
      stillS: ev.fall?.stillS ?? null,
      orientationChangeDeg: ev.fall?.orientationDeg ?? null,
      impactThresholdG: ev.fall?.thresholdG ?? null,
      fwVersion: ev.fw,
      createdAt: receivedAt,
    })
    .onConflictDoNothing({ target: [alerts.deviceId, alerts.deviceEventId] })
    .returning({ id: alerts.id });
  if (inserted.length === 0) return { status: 'duplicate' };
  const alertId = inserted[0]!.id;
  await tx.insert(alertEvents).values({
    alertId,
    type: 'detected',
    at: triggeredAt,
    data: { trigger: ev.trigger, cancelledAt: cancelledAt.toISOString(), ...(ev.fall ? { impactG: ev.fall.impactG } : {}) },
  });
  // Registro silencioso: só atualiza o resumo do dia e o histórico (sem evento `alert`).
  after.push(() => ctx.bus.publish({ type: 'feed', elderId: elder.id }, elder.id));
  return { status: 'created', alertId };
}

/**
 * Cria as notificações do alerta: uma por contato × canal, agendadas para o envio + atraso.
 * Em modo de teste, só os administradores são avisados (D18).
 */
export async function planNotifications(ctx: AppContext, tx: Tx, alert: AlertRow, elder: ElderRow, base: Date): Promise<void> {
  const rows: Array<typeof alertNotifications.$inferInsert> = [];
  if (alert.testMode) {
    const admins = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.active, true)));
    for (const a of admins) {
      for (const channel of ['panel', 'push'] as const) {
        rows.push({ id: ctx.newId(), alertId: alert.id, userId: a.id, contactName: a.name, channel, status: 'scheduled', escalation: false, scheduledAt: base });
      }
    }
  } else {
    const all = await activeContactsOf(tx, elder.id);
    let chosen = all.filter(
      (c) =>
        triggerMatches(c.triggerFilter, alert.trigger) &&
        withinSchedule(base, c.scheduleStart, c.scheduleEnd, ctx.config.APP_TIMEZONE),
    );
    if (chosen.length === 0) {
      // ninguém casou com as regras: avisa todos os contatos ativos em vez de ninguém
      chosen = all;
      if (all.length === 0) ctx.log.warn({ alertId: alert.id, elderId: elder.id }, 'Alerta sem contatos de emergência ativos');
    }
    const order = { panel: 0, push: 1, sms: 2 } as const;
    // painel e celular só para contas ativas que ainda acompanham a pessoa (RN08)
    const allowed = await usersWithAccess(tx, elder.id, chosen.map((c) => c.userId).filter((x): x is string => !!x));
    for (const c of chosen) {
      for (const channel of [...c.channels].sort((a, b) => order[a] - order[b])) {
        if ((channel === 'panel' || channel === 'push') && (!c.userId || !allowed.has(c.userId))) continue;
        if (channel === 'sms' && !c.phone) continue;
        rows.push({
          id: ctx.newId(),
          alertId: alert.id,
          contactId: c.id,
          userId: c.userId,
          contactName: c.name,
          channel,
          status: 'scheduled',
          escalation: c.delaySeconds > 0,
          scheduledAt: new Date(base.getTime() + c.delaySeconds * 1000),
        });
      }
    }
  }
  if (rows.length > 0) await tx.insert(alertNotifications).values(rows);
}

// ---------------------------------------------------------------------------
// Ações de quem cuida
// ---------------------------------------------------------------------------

async function loadAlert(db: DbOrTx, alertId: string): Promise<AlertRow> {
  const [a] = await db.select().from(alerts).where(eq(alerts.id, alertId)).limit(1);
  if (!a) throw notFound('Alerta não encontrado.');
  return a;
}

/**
 * Carrega o alerta verificando o acesso do usuário ao idoso (RN08). Alertas em modo de teste só
 * existem para administradores (D18): para os demais, a resposta é a mesma de alerta inexistente.
 */
export async function getAlertForUser(db: DbOrTx, user: AuthUser, alertId: string): Promise<AlertRow> {
  const a = await loadAlert(db, alertId);
  if (a.testMode && !isAdmin(user)) throw notFound('Alerta não encontrado.');
  try {
    await getAccessibleElder(db, user, a.elderId);
  } catch {
    throw notFound('Alerta não encontrado.');
  }
  return a;
}

/** Avisos que já saíram (o que ainda está agendado ou foi cancelado não conta como recebido). */
const DISPATCHED = ['sent', 'delivered', 'opened', 'skipped', 'failed'] as const;

async function wasNotified(db: DbOrTx, alertId: string, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: alertNotifications.id })
    .from(alertNotifications)
    .where(
      and(eq(alertNotifications.alertId, alertId), eq(alertNotifications.userId, userId), inArray(alertNotifications.status, [...DISPATCHED])),
    )
    .limit(1);
  return rows.length > 0;
}

/** "Quem respondeu" é a primeira pessoa já avisada a abrir: um contato de reserva com o painel aberto não conta. */
async function claimFirstSeen(tx: DbOrTx, alertId: string, userId: string, now: Date): Promise<boolean> {
  if (!(await wasNotified(tx, alertId, userId))) return false;
  // atualização condicional: a primeira pessoa a abrir vence, mesmo com pedidos simultâneos
  const won = await tx
    .update(alerts)
    .set({ firstSeenAt: now, firstSeenBy: userId })
    .where(and(eq(alerts.id, alertId), isNull(alerts.firstSeenAt)))
    .returning({ id: alerts.id });
  return won.length > 0;
}

async function isRecipient(db: DbOrTx, alertId: string, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: alertNotifications.id })
    .from(alertNotifications)
    .where(and(eq(alertNotifications.alertId, alertId), eq(alertNotifications.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Primeira abertura por quem recebeu (D04): define "Quem respondeu" e o tempo de resposta.
 * Também marca as notificações dessa pessoa como abertas. Idempotente.
 */
async function recordSeen(ctx: AppContext, tx: DbOrTx, alert: AlertRow, user: AuthUser, now: Date): Promise<boolean> {
  // só conta enquanto o alerta está aberto (consultas posteriores no histórico não são resposta)
  if (alert.status !== 'open') return false;
  if (!(await isRecipient(tx, alert.id, user.id))) return false;
  let changed = await claimFirstSeen(tx, alert.id, user.id, now);
  const opened = await tx
    .select({ id: alertEvents.id })
    .from(alertEvents)
    .where(and(eq(alertEvents.alertId, alert.id), eq(alertEvents.type, 'opened'), eq(alertEvents.userId, user.id)))
    .limit(1);
  if (opened.length === 0) {
    await tx.insert(alertEvents).values({ alertId: alert.id, type: 'opened', at: now, userId: user.id, data: {} });
    changed = true;
  }
  await tx
    .update(alertNotifications)
    .set({ openedAt: now })
    .where(
      and(
        eq(alertNotifications.alertId, alert.id),
        eq(alertNotifications.userId, user.id),
        inArray(alertNotifications.status, [...DISPATCHED]),
        isNull(alertNotifications.openedAt),
      ),
    );
  await tx
    .update(alertNotifications)
    .set({ status: 'opened' })
    .where(
      and(
        eq(alertNotifications.alertId, alert.id),
        eq(alertNotifications.userId, user.id),
        inArray(alertNotifications.status, ['sent', 'delivered']),
      ),
    );
  return changed;
}

export async function markSeen(ctx: AppContext, user: AuthUser, alertId: string): Promise<void> {
  const alert = await getAlertForUser(ctx.db, user, alertId);
  const now = ctx.clock.now();
  // trava o alerta: aberturas simultâneas da mesma pessoa (painel e celular) não duplicam a linha do tempo
  const changed = await ctx.db.transaction(async (tx) => recordSeen(ctx, tx, await lockAlert(tx, alert.id), user, now));
  if (changed) publishAlert(ctx, alert, 'updated');
}

/** O painel de quem recebeu exibiu o alerta: entrega (RN03, D13). */
export async function markDisplayed(ctx: AppContext, user: AuthUser, alertId: string): Promise<void> {
  const alert = await getAlertForUser(ctx.db, user, alertId);
  if (alert.status === 'cancelled') return;
  const now = ctx.clock.now();
  const changed = await ctx.db.transaction(async (tx) => {
    await lockAlert(tx, alert.id);
    if (!(await isRecipient(tx, alert.id, user.id))) return false;
    let any = false;
    const first = await tx
      .update(alerts)
      .set({ displayedAt: now })
      .where(and(eq(alerts.id, alert.id), isNull(alerts.displayedAt)))
      .returning({ id: alerts.id });
    if (first.length > 0) {
      any = true;
      await tx.insert(alertEvents).values({ alertId: alert.id, type: 'displayed', at: now, userId: user.id, data: {} });
    }
    const delivered = await tx
      .update(alertNotifications)
      .set({ status: 'delivered', deliveredAt: now })
      .where(
        and(
          eq(alertNotifications.alertId, alert.id),
          eq(alertNotifications.userId, user.id),
          eq(alertNotifications.channel, 'panel'),
          eq(alertNotifications.status, 'sent'),
        ),
      )
      .returning({ id: alertNotifications.id });
    return any || delivered.length > 0;
  });
  if (changed) publishAlert(ctx, alert, 'updated');
}

function assertOpen(alert: AlertRow): void {
  if (alert.status === 'cancelled') throw conflict('alert_cancelled', 'Este alerta foi cancelado na pulseira.');
  if (alert.status === 'closed') throw conflict('alert_closed', 'Este alerta já foi encerrado.');
}

/** "Estou a caminho": assume o atendimento e interrompe o escalonamento (D04). */
export async function onTheWay(ctx: AppContext, user: AuthUser, alertId: string): Promise<void> {
  const alert = await getAlertForUser(ctx.db, user, alertId);
  assertOpen(alert);
  const now = ctx.clock.now();
  await ctx.db.transaction(async (tx) => {
    // trava o alerta: quem chegar primeiro assume; os demais veem quem assumiu
    const locked = await lockAlert(tx, alert.id);
    assertOpen(locked);
    // abrir vem antes de assumir na linha do tempo
    await recordSeen(ctx, tx, locked, user, now);
    const won = await tx
      .update(alerts)
      .set({ ackAt: now, ackBy: user.id })
      .where(and(eq(alerts.id, alert.id), eq(alerts.status, 'open'), isNull(alerts.ackAt)))
      .returning({ id: alerts.id });
    if (won.length > 0) {
      const cancelled = await tx
        .update(alertNotifications)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(alertNotifications.alertId, alert.id),
            eq(alertNotifications.status, 'scheduled'),
            eq(alertNotifications.escalation, true),
          ),
        )
        .returning({ contactId: alertNotifications.contactId, name: alertNotifications.contactName });
      const seen = new Set<string>();
      const cancelledContacts = cancelled
        .filter((c) => {
          const k = c.contactId ?? c.name;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .map((c) => ({ id: c.contactId, name: c.name }));
      await tx.insert(alertEvents).values({ alertId: alert.id, type: 'on_the_way', at: now, userId: user.id, data: { cancelledContacts } });
    }
    // sem vitória: outra pessoa já tinha assumido (responde com o detalhe mostrando quem assumiu)
  });
  publishAlert(ctx, alert, 'updated');
  ctx.bus.publish({ type: 'person', elderId: alert.elderId }, alert.elderId);
}

export async function logCall(ctx: AppContext, user: AuthUser, alertId: string, target: CallTarget): Promise<void> {
  const alert = await getAlertForUser(ctx.db, user, alertId);
  assertOpen(alert);
  const now = ctx.clock.now();
  await ctx.db.transaction(async (tx) => {
    const locked = await lockAlert(tx, alert.id);
    assertOpen(locked);
    await recordSeen(ctx, tx, locked, user, now);
    await tx.insert(alertEvents).values({ alertId: alert.id, type: 'called', at: now, userId: user.id, data: { target } });
  });
  publishAlert(ctx, alert, 'updated');
}

/** Encerra o alerta com o desfecho (RF15, UC03; "Alarme falso" alimenta a calibração — UC03 4a). */
export async function closeAlert(
  ctx: AppContext,
  user: AuthUser,
  alertId: string,
  outcome: AlertOutcome,
  note: string | undefined,
): Promise<void> {
  const alert = await getAlertForUser(ctx.db, user, alertId);
  assertOpen(alert);
  const now = ctx.clock.now();
  const cleanNote = note?.trim() ? note.trim() : null;
  await ctx.db.transaction(async (tx) => {
    // trava o alerta: encerramentos simultâneos não se sobrepõem
    const locked = await lockAlert(tx, alert.id);
    assertOpen(locked);
    const won = await tx
      .update(alerts)
      .set({ status: 'closed', closedAt: now, closedBy: user.id, outcome, outcomeNote: cleanNote })
      .where(and(eq(alerts.id, alert.id), eq(alerts.status, 'open')))
      .returning({ id: alerts.id });
    if (won.length === 0) throw conflict('alert_closed', 'Este alerta já foi encerrado.');
    await tx
      .update(alertNotifications)
      .set({ status: 'cancelled' })
      .where(and(eq(alertNotifications.alertId, alert.id), eq(alertNotifications.status, 'scheduled')));
    await recordSeen(ctx, tx, locked, user, now);
    await tx.insert(alertEvents).values({
      alertId: alert.id,
      type: 'closed',
      at: now,
      userId: user.id,
      data: { outcome, note: cleanNote },
    });
  });
  publishAlert(ctx, alert, 'closed');
  ctx.bus.publish({ type: 'person', elderId: alert.elderId }, alert.elderId);
  ctx.bus.publish({ type: 'feed', elderId: alert.elderId }, alert.elderId);
}

// ---------------------------------------------------------------------------
// Acompanhamento pela telemetria (leituras a cada 20 s e imobilidade)
// ---------------------------------------------------------------------------

export async function openAlertForDevice(db: DbOrTx, deviceId: string): Promise<AlertRow | null> {
  const [a] = await db
    .select()
    .from(alerts)
    .where(and(eq(alerts.deviceId, deviceId), eq(alerts.status, 'open')))
    .orderBy(desc(alerts.receivedAt))
    .limit(1);
  return a ?? null;
}

/** Margem para considerar a mesma parada entre duas telemetrias (arredondamentos do relógio). */
const SAME_STILL_MS = 3000;

interface MotionState {
  stillSince: number | null;
  movedAt: number | null;
}

interface MotionUpdate extends MotionState {
  movedEvent: number | null;
}

/** Começo da parada atual, ou null se a pessoa se mexeu depois da última parada. */
function currentStill(s: MotionState): number | null {
  if (s.stillSince === null) return null;
  if (s.movedAt !== null && s.movedAt > s.stillSince) return null;
  return s.stillSince;
}

function nextWhenStill(s: MotionState, lastMove: number): MotionUpdate | null {
  const since = currentStill(s);
  if (since === null) return { stillSince: Math.max(lastMove, s.movedAt ?? lastMove), movedAt: s.movedAt, movedEvent: null };
  if (lastMove - since < SAME_STILL_MS) return null;
  // a pulseira se mexeu entre duas telemetrias e já parou de novo
  return { stillSince: lastMove, movedAt: lastMove - 1, movedEvent: lastMove - 1 };
}

function nextWhenMoving(s: MotionState, lastMove: number): MotionUpdate | null {
  const since = currentStill(s);
  if (since !== null) {
    const at = Math.max(lastMove, since + 1);
    return { stillSince: s.stillSince, movedAt: at, movedEvent: at };
  }
  if (s.movedAt === null) return { stillSince: s.stillSince, movedAt: lastMove, movedEvent: lastMove };
  if (lastMove - s.movedAt < SAME_STILL_MS) return null;
  return { stillSince: s.stillSince, movedAt: lastMove, movedEvent: null };
}

const toDate = (ms: number | null) => (ms === null ? null : new Date(ms));

/**
 * Acompanha o movimento enquanto o alerta está aberto. A cada telemetria a pulseira diz se está
 * parada e há quanto tempo não se mexe: `stillSince` guarda o começo da parada atual e `movedAt`, o
 * último movimento. Cada vez que a pessoa volta a se mexer depois de uma parada, a linha do tempo
 * ganha "moved"; se parar de novo, "Sem se mexer" volta a contar desde a nova parada.
 */
export async function applyMotion(
  ctx: AppContext,
  tx: DbOrTx,
  alert: AlertRow,
  motion: NonNullable<TelemetryRequest['motion']>,
  deviceNow: Date,
): Promise<boolean> {
  const state: MotionState = { stillSince: alert.stillSince?.getTime() ?? null, movedAt: alert.movedAt?.getTime() ?? null };
  const lastMove = deviceNow.getTime() - motion.stillMs;
  const next = motion.still ? nextWhenStill(state, lastMove) : nextWhenMoving(state, lastMove);
  if (!next) return false;
  await tx.update(alerts).set({ stillSince: toDate(next.stillSince), movedAt: toDate(next.movedAt) }).where(eq(alerts.id, alert.id));
  if (next.movedEvent !== null) {
    await tx.insert(alertEvents).values({ alertId: alert.id, type: 'moved', at: new Date(next.movedEvent), data: {} });
  }
  return true;
}
