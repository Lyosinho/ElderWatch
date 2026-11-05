/**
 * Roteiro dos slides (docs/CENARIO_SLIDES.md) reproduzido pelas regras reais do servidor.
 *
 * Cada acontecimento é um passo com horário. Os passos rodam em ordem com o relógio fixado no
 * horário de cada um (telemetria, eventos da pulseira e ações de quem cuida passam pelos mesmos
 * serviços usados em produção). Entre um passo e outro, as notificações agendadas saem no
 * horário exato, como faria a tarefa de escalonamento. Só entram os passos até o horário de corte.
 *
 * O mesmo roteiro serve à demonstração "relativa a hoje": basta deslocar todas as datas.
 */
import { and, asc, eq, isNotNull, lte } from 'drizzle-orm';
import { zonedParts, type DeviceEvent, type TelemetryRequest } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { ManualClock } from '../clock.js';
import {
  alertNotifications,
  contacts,
  deviceHeartbeats,
  devices,
  elderCaregivers,
  elders,
  firmwareBinaries,
  firmwareReleases,
  otaJobs,
  readings,
  users,
  type DeviceRow,
} from '../db/schema.js';
import { hashPassword, sha256Hex, uuidFromSeed } from '../lib/crypto.js';
import { FakePushSender } from '../notifications/push.js';
import { FakeSmsSender } from '../notifications/sms.js';
import { dispatchDueNotifications } from '../notifications/dispatcher.js';
import { processTelemetry } from '../modules/devices/telemetry.js';
import { processDeviceEvents } from '../modules/device-api/events.js';
import { closeAlert, markDisplayed, markSeen, onTheWay } from '../modules/alerts/engine.js';
import type { AuthUser } from '../auth/access.js';
import {
  DEMO_PASSWORD,
  SEED_CONTACTS,
  SEED_ELDERS,
  SEED_USERS,
  demoDeviceSecret,
  demoDeviceToken,
  demoFirmwareBinary,
  eventId,
  type SeedElder,
  type SeedUserKey,
} from './data.js';
import seriesJson from './slides-series.json' with { type: 'json' };

/** Cópia de tools/pixel/data/slides-series.json (curvas digitalizadas das telas). */
interface SlidesSeries {
  maria: { hrRoutine: Array<[string, number]>; spo2Routine: Array<[string, number]>; hrAlert: Array<[string, number]>; spo2Alert: Array<[string, number]> };
  jose: { hr6h: Array<[string, number]> };
  helena: { hr6h: Array<[string, number]> };
}
const series = seriesJson as unknown as SlidesSeries;

const MIN = 60_000;
const HOUR = 60 * MIN;

export interface ScenarioOptions {
  /** Deslocamento aplicado a todas as datas do roteiro (0 = dia dos slides). */
  shiftMs: number;
  /** Horário de corte (já deslocado): nada depois dele é gravado. */
  cutoff: Date;
}

export interface SeedSummary {
  logins: Array<{ email: string; password: string; role: string }>;
  devices: Array<{ serial: string; elder: string; token: string }>;
  cutoff: string;
}

/** PRNG determinístico (mulberry32). */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Step = { at: Date; label: string; run: () => Promise<void> };

export async function seedScenario(base: AppContext, opts: ScenarioOptions): Promise<SeedSummary> {
  const { shiftMs, cutoff } = opts;
  /** Horário do roteiro (Brasília) → instante real (deslocado). */
  const T = (local: string) => new Date(new Date(`${local}-03:00`).getTime() + shiftMs);
  const fromSeries = (isoUtc: string) => new Date(new Date(isoUtc).getTime() + shiftMs);
  const clock = new ManualClock(T('2026-08-17T10:00:00'));
  let counter = 0;
  const ctx: AppContext = {
    ...base,
    clock,
    newId: () => uuidFromSeed(`elderwatch-seed:${++counter}`),
    push: new FakePushSender(false, null),
    sms: new FakeSmsSender(),
  };
  const db = ctx.db;
  const tz = ctx.config.APP_TIMEZONE;

  // -------------------------------------------------------------------------
  // Base: contas, pessoas, vínculos, contatos, consentimento, pulseiras, firmware
  // -------------------------------------------------------------------------
  const t0 = T('2026-08-17T10:00:00');
  const userIds = {} as Record<SeedUserKey, string>;
  for (const [key, u] of Object.entries(SEED_USERS) as Array<[SeedUserKey, (typeof SEED_USERS)[SeedUserKey]]>) {
    const id = ctx.newId();
    userIds[key] = id;
    await db.insert(users).values({
      id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      passwordHash: await hashPassword(DEMO_PASSWORD),
      role: u.role,
      createdAt: t0,
      updatedAt: t0,
      lastLoginAt: key === 'equipe' ? T('2026-09-20T09:05:00') : T('2026-09-27T08:02:00'),
    });
  }
  const authUser = (key: SeedUserKey): AuthUser => ({
    id: userIds[key],
    name: SEED_USERS[key].name,
    email: SEED_USERS[key].email,
    phone: SEED_USERS[key].phone,
    role: SEED_USERS[key].role,
  });

  const elderIds = {} as Record<SeedElder['key'], string>;
  const deviceIds = {} as Record<SeedElder['key'], string>;
  for (const [i, e] of SEED_ELDERS.entries()) {
    const id = ctx.newId();
    elderIds[e.key] = id;
    const created = new Date(t0.getTime() + i * 1000);
    await db.insert(elders).values({
      id,
      name: e.name,
      shortName: e.shortName,
      pronoun: e.pronoun,
      birthDate: e.birthDate,
      livingSituation: e.livingSituation,
      phone: e.phone,
      addressLine: e.addressLine,
      district: e.district,
      city: e.city,
      accessNotes: e.accessNotes,
      accessNotesShort: e.accessNotesShort,
      homeWifiSsid: e.homeWifiSsid,
      consentAt: T('2026-08-17T10:30:00'),
      consentBy: 'Ana Souza',
      consentNotes: 'Termo assinado na residência, com explicação sobre os dados coletados.',
      createdAt: created,
      updatedAt: created,
    });
    await db.insert(elderCaregivers).values([
      { elderId: id, userId: userIds.ana, createdAt: t0 },
      { elderId: id, userId: userIds.pedro, createdAt: t0 },
    ]);
    for (const [pos, c] of SEED_CONTACTS.entries()) {
      await db.insert(contacts).values({
        id: ctx.newId(),
        elderId: id,
        userId: c.user ? userIds[c.user] : null,
        name: c.name,
        phone: c.phone,
        relationship: c.relationship,
        channels: c.channels,
        delaySeconds: c.delaySeconds,
        triggerFilter: c.triggerFilter,
        position: pos,
        createdAt: new Date(created.getTime() + pos),
        updatedAt: created,
      });
    }
    const secret = demoDeviceSecret(e.serial);
    const devId = ctx.newId();
    deviceIds[e.key] = devId;
    await db.insert(devices).values({
      id: devId,
      serial: e.serial,
      label: `Pulseira ${e.shortName === 'José' ? 'do' : 'da'} ${e.shortName}`,
      elderId: id,
      status: 'active',
      tokenHash: sha256Hex(secret),
      tokenHint: secret.slice(-4),
      fwVersion: '1.0.2',
      fwUpdatedAt: T('2026-08-19T18:00:00'),
      batteryPct: 90,
      batteryMv: 4100,
      charging: false,
      onWrist: true,
      wifiSsid: e.homeWifiSsid,
      rssi: -58,
      lastSeenAt: T('2026-08-20T09:00:00'),
      bootCount: 12,
      activatedAt: T('2026-08-20T09:00:00'),
      createdAt: T('2026-08-19T17:30:00'),
      updatedAt: T('2026-08-20T09:00:00'),
    });
  }

  // Versões de firmware e a atualização de 20/09 (1.0.2 → 1.0.3)
  const rel102 = ctx.newId();
  const rel103 = ctx.newId();
  for (const [id, version, created, published] of [
    [rel102, '1.0.2', T('2026-08-19T16:40:00'), T('2026-08-19T17:00:00')],
    [rel103, '1.0.3', T('2026-09-19T21:00:00'), T('2026-09-20T09:00:00')],
  ] as const) {
    const bin = demoFirmwareBinary(version);
    await db.insert(firmwareReleases).values({
      id,
      version,
      notes:
        version === '1.0.2'
          ? 'Versão do protótipo de bancada.'
          : 'Ajuste dos limiares de queda após as simulações e leitura de batimentos mais estável.',
      sha256: sha256Hex(bin),
      sizeBytes: bin.length,
      status: 'published',
      uploadedBy: userIds.equipe,
      createdAt: created,
      publishedAt: published,
    });
    await db.insert(firmwareBinaries).values({ releaseId: id, data: bin });
  }
  for (const [i, e] of SEED_ELDERS.entries()) {
    const start = new Date(T('2026-09-20T10:00:00').getTime() + i * 4 * MIN);
    const done = new Date(start.getTime() + 2 * MIN + 13_000);
    await db.insert(otaJobs).values({
      id: ctx.newId(),
      deviceId: deviceIds[e.key],
      releaseId: rel103,
      fromVersion: '1.0.2',
      status: 'succeeded',
      createdAt: T('2026-09-20T09:00:00'),
      updatedAt: done,
      offeredAt: start,
      startedAt: start,
      finishedAt: done,
    });
    await db.update(devices).set({ fwVersion: '1.0.3', fwUpdatedAt: done }).where(eq(devices.id, deviceIds[e.key]));
  }

  // -------------------------------------------------------------------------
  // Leituras e telemetria em lote (história); o dia 27/09 vem das telas digitalizadas
  // -------------------------------------------------------------------------
  const rng = prng(20260927);
  const readingRows: Array<typeof readings.$inferInsert> = [];
  const day27 = T('2026-09-27T00:00:00').getTime();
  const synth = (e: SeedElder, from: number, to: number, stepMin: number, phaseMin: number, skip?: (t: number) => boolean) => {
    let walk = 0;
    const first = Math.ceil((from - phaseMin * MIN) / (stepMin * MIN)) * stepMin * MIN + phaseMin * MIN;
    for (let t = first; t <= to; t += stepMin * MIN) {
      if (skip?.(t)) continue;
      const p = zonedParts(new Date(t), tz);
      const h = p.hour + p.minute / 60;
      const night = -7 * Math.exp(-((h - 3.5) ** 2) / 7);
      const afternoon = 2.5 * Math.exp(-((h - 16) ** 2) / 10);
      walk = walk * 0.85 + (rng() - 0.5) * 2.2;
      const hr = Math.round(e.hrBase + night + afternoon + walk + (rng() - 0.5) * 2);
      const spo2 = Math.min(100, Math.round(e.spo2Base - (rng() < 0.18 ? 1 : 0) - (h < 6 && rng() < 0.25 ? 1 : 0)));
      readingRows.push({ elderId: elderIds[e.key], deviceId: deviceIds[e.key], measuredAt: new Date(t), hr, spo2, quality: 0.9, mode: 'routine' });
    }
  };
  const [maria, jose, helena] = SEED_ELDERS as [SeedElder, SeedElder, SeedElder];
  const historyStart = T('2026-08-28T00:00:00').getTime();
  const tenMinFrom = T('2026-09-20T00:00:00').getTime();

  // Maria: histórico sintético até 26/09 16:04; depois as curvas do slide 7 (até 27/09 16:05).
  const mariaSeriesStart = fromSeries(series.maria.hrRoutine[0]![0]).getTime();
  synth(maria, historyStart, tenMinFrom - 1, 30, 5);
  synth(maria, tenMinFrom, mariaSeriesStart - 1, 10, 5);
  const spo2ByTime = new Map(series.maria.spo2Routine.map(([t, v]) => [fromSeries(t).getTime(), v]));
  const reading1425 = T('2026-09-27T14:25:00').getTime();
  for (const [t, v] of series.maria.hrRoutine) {
    const at = fromSeries(t);
    // 14:25 → 74 bpm ("Tudo bem, 74 bpm" às 14:30); os 75 de "Antes da queda" vêm da própria pulseira no alerta
    const hr = at.getTime() === reading1425 ? 74 : v;
    readingRows.push({ elderId: elderIds.maria, deviceId: deviceIds.maria, measuredAt: at, hr, spo2: spo2ByTime.get(at.getTime()) ?? 97, quality: 0.92, mode: 'routine' });
  }
  // Depois das 16:05: volta aos 74 bpm do fim da tarde (slide 8)
  const after = [72, 73, 73, 74, 73, 74, 74, 74, 74, 74, 74, 74];
  const mariaAfterStart = fromSeries(series.maria.hrRoutine[series.maria.hrRoutine.length - 1]![0]).getTime() + 10 * MIN;
  after.forEach((hr, i) =>
    readingRows.push({ elderId: elderIds.maria, deviceId: deviceIds.maria, measuredAt: new Date(mariaAfterStart + i * 10 * MIN), hr, spo2: 97, quality: 0.92, mode: 'routine' }),
  );
  synth(maria, mariaAfterStart + after.length * 10 * MIN, day27 + 48 * HOUR, 10, 5);

  // José e Helena: sintético até 08:28 de 27/09; das 08:29 às 14:29, as curvas do slide 4.
  const offWristFrom = T('2026-09-27T08:14:39').getTime();
  const offWristTo = T('2026-09-27T08:44:39').getTime();
  for (const [e, curve, spo2Last] of [
    [jose, series.jose.hr6h, 96],
    [helena, series.helena.hr6h, 98],
  ] as const) {
    const curveStart = fromSeries(curve[0]![0]).getTime() - MIN;
    synth(e, historyStart, tenMinFrom - 1, 30, 29);
    synth(e, tenMinFrom, curveStart - 1, 10, 9, (t) => e.key === 'helena' && t >= offWristFrom && t <= offWristTo);
    curve.forEach(([t, v], i) => {
      const at = fromSeries(t).getTime() - MIN; // 08:29 … 14:29
      if (e.key === 'helena' && at >= offWristFrom && at <= offWristTo) return; // fora do pulso: sem leitura
      const spo2 = i === curve.length - 1 ? spo2Last : spo2Last - (rng() < 0.2 ? 1 : 0);
      readingRows.push({ elderId: elderIds[e.key], deviceId: deviceIds[e.key], measuredAt: new Date(at), hr: Math.round(v), spo2, quality: 0.9, mode: 'routine' });
    });
    const afterStart = fromSeries(curve[curve.length - 1]![0]).getTime() - MIN + 10 * MIN;
    for (let t = afterStart, i = 0; t <= day27 + 48 * HOUR; t += 10 * MIN, i++) {
      const hr = e.key === 'jose' ? 69 : 71 + (i % 3 === 1 ? 1 : 0);
      readingRows.push({ elderId: elderIds[e.key], deviceId: deviceIds[e.key], measuredAt: new Date(t), hr, spo2: spo2Last, quality: 0.9, mode: 'routine' });
    }
  }
  const cutMs = cutoff.getTime();
  const readingsToInsert = readingRows.filter((r) => (r.measuredAt as Date).getTime() <= cutMs);
  for (let i = 0; i < readingsToInsert.length; i += 1000) {
    await db.insert(readings).values(readingsToInsert.slice(i, i + 1000)).onConflictDoNothing();
  }

  // Bateria ao longo do dia 27/09 (a estimativa "Dura até amanhã, por volta das 19h" sai daqui)
  const battery = (key: SeedElder['key'], at: Date): number => {
    const t = at.getTime();
    if (key === 'maria') return Math.max(1, Math.min(100, Math.floor(61 + 2.266 * ((T('2026-09-27T16:05:00').getTime() - t) / HOUR))));
    if (key === 'jose') return Math.max(1, Math.min(100, Math.floor(82 + 1.53 * ((T('2026-09-27T14:29:51').getTime() - t) / HOUR))));
    return Math.max(14, Math.min(100, Math.floor(14 + 6.25 * ((T('2026-09-27T14:29:39').getTime() - t) / HOUR))));
  };
  const beatRows: Array<typeof deviceHeartbeats.$inferInsert> = [];
  for (const e of SEED_ELDERS) {
    for (let t = T('2026-09-27T06:00:00').getTime() + e.phaseS * 1000; t <= cutMs; t += 10 * MIN) {
      const at = new Date(t);
      beatRows.push({
        deviceId: deviceIds[e.key],
        receivedAt: at,
        deviceTs: at,
        batteryPct: battery(e.key, at),
        batteryMv: 3300 + battery(e.key, at) * 9,
        charging: false,
        onWrist: !(e.key === 'helena' && t >= offWristFrom && t < offWristTo),
        rssi: -58,
        uptimeS: Math.round((t - T('2026-09-27T05:58:00').getTime()) / 1000),
        freeHeap: 151_000,
        queueLen: 0,
      });
    }
  }
  for (let i = 0; i < beatRows.length; i += 1000) await db.insert(deviceHeartbeats).values(beatRows.slice(i, i + 1000));

  // -------------------------------------------------------------------------
  // Passos com horário
  // -------------------------------------------------------------------------
  const steps: Step[] = [];
  const step = (at: Date, label: string, run: () => Promise<void>) => steps.push({ at, label, run });
  const device = async (key: SeedElder['key']): Promise<DeviceRow> =>
    (await db.select().from(devices).where(eq(devices.id, deviceIds[key])))[0]!;
  const sendEvents = async (key: SeedElder['key'], events: DeviceEvent[]) => {
    const res = await processDeviceEvents(ctx, await device(key), events as unknown as Array<Record<string, unknown>>);
    for (const r of res) if (r.status !== 'created') throw new Error(`Evento do roteiro não registrado: ${r.id} ${r.status} ${r.reason ?? ''}`);
  };
  const telemetry = (key: SeedElder['key'], at: Date, extra: Partial<TelemetryRequest> = {}): TelemetryRequest => {
    const e = SEED_ELDERS.find((x) => x.key === key)!;
    const pct = battery(key, at);
    return {
      fw: '1.0.3',
      boot: 12,
      uptime: Math.max(0, Math.round((at.getTime() - T('2026-09-27T05:58:00').getTime()) / 1000)),
      ts: at.getTime(),
      battery: { pct, mv: 3300 + pct * 9, charging: false },
      wifi: { ssid: e.homeWifiSsid, rssi: -58 },
      onWrist: true,
      queue: 0,
      heap: 151_000,
      cfg: 1,
      readings: [],
      ...extra,
    };
  };
  const sendTelemetry = async (key: SeedElder['key'], body: TelemetryRequest) => {
    await processTelemetry(ctx, await device(key), body);
  };
  const ana = authUser('ana');
  const pedro = authUser('pedro');
  const fallFeatures = (impactG: number, freeFallMs: number, stillS: number, orientationDeg: number) => ({
    impactG,
    freeFallMs,
    stillS,
    orientationDeg,
    thresholdG: 2.5,
  });

  /** Alerta completo: envio, exibição, abertura, "a caminho" e encerramento. */
  const fullAlert = (o: {
    name: string;
    key: SeedElder['key'];
    trigger: 'fall' | 'sos';
    triggered: string;
    fw: string;
    fall?: ReturnType<typeof fallFeatures>;
    responder: AuthUser;
    displayedAfterMs: number;
    responseMs: number;
    onTheWayAfterMs?: number;
    close: { afterMs: number; outcome: 'ok' | 'helped' | 'false_alarm'; note: string };
  }) => {
    const triggered = T(o.triggered);
    const windowEnd = new Date(triggered.getTime() + 15_000);
    const received = new Date(windowEnd.getTime() + 400);
    let alertId = '';
    step(received, `${o.name}: alerta enviado`, async () => {
      const res = await processDeviceEvents(ctx, await device(o.key), [
        {
          id: eventId(o.name),
          type: 'alert',
          trigger: o.trigger,
          triggeredAt: triggered.getTime(),
          windowEndedAt: windowEnd.getTime(),
          fw: o.fw,
          battery: battery(o.key, triggered),
          hr: o.key === 'maria' ? 75 : null,
          spo2: o.key === 'maria' ? 97 : null,
          ...(o.fall ? { fall: o.fall } : {}),
        },
      ]);
      if (res[0]?.status !== 'created' || !res[0].alertId) throw new Error(`Alerta do roteiro não criado: ${o.name}`);
      alertId = res[0].alertId;
    });
    step(new Date(windowEnd.getTime() + o.displayedAfterMs), `${o.name}: exibido no painel`, async () => {
      await markDisplayed(ctx, o.responder, alertId);
    });
    // tempo de resposta é contado do registro no servidor (D04)
    step(new Date(received.getTime() + o.responseMs), `${o.name}: aberto`, async () => {
      await markSeen(ctx, o.responder, alertId);
    });
    if (o.onTheWayAfterMs !== undefined) {
      step(new Date(windowEnd.getTime() + o.onTheWayAfterMs), `${o.name}: a caminho`, async () => {
        await onTheWay(ctx, o.responder, alertId);
      });
    }
    step(new Date(windowEnd.getTime() + o.close.afterMs), `${o.name}: encerrado`, async () => {
      await closeAlert(ctx, o.responder, alertId, o.close.outcome, o.close.note);
    });
    return { windowEnd, getId: () => alertId };
  };

  const cancelled = (name: string, key: SeedElder['key'], trigger: 'fall' | 'sos', triggered: string, afterMs: number, fw: string, fall?: ReturnType<typeof fallFeatures>) => {
    const t = T(triggered);
    const c = new Date(t.getTime() + afterMs);
    step(new Date(c.getTime() + 500), `${name}: cancelado na pulseira`, () =>
      sendEvents(key, [
        { id: eventId(name), type: 'alert_cancelled', trigger, triggeredAt: t.getTime(), cancelledAt: c.getTime(), fw, ...(fall ? { fall } : {}) },
      ]),
    );
  };

  // Setembro (slide 8)
  cancelled('2026-09-03 José queda', 'jose', 'fall', '2026-09-03T11:05:50', 6000, '1.0.2', fallFeatures(2.9, 120, 3.2, 35));
  fullAlert({
    name: '2026-09-06 Maria SOS',
    key: 'maria',
    trigger: 'sos',
    triggered: '2026-09-06T02:40:15',
    fw: '1.0.2',
    responder: pedro,
    displayedAfterMs: 93_600,
    responseMs: 94_000,
    onTheWayAfterMs: 120_000,
    close: { afterMs: 25 * MIN, outcome: 'helped', note: 'Sentiu tontura ao levantar de madrugada. Pedro foi até lá e ficou com ela até amanhecer.' },
  });
  cancelled('2026-09-11 Maria queda', 'maria', 'fall', '2026-09-11T16:20:40', 9000, '1.0.2', fallFeatures(3.1, 140, 2.1, 48));
  fullAlert({
    name: '2026-09-15 Helena queda',
    key: 'helena',
    trigger: 'fall',
    triggered: '2026-09-15T07:58:10',
    fw: '1.0.2',
    fall: fallFeatures(3.4, 210, 15, 81),
    responder: ana,
    displayedAfterMs: 1000,
    responseMs: 35_000,
    onTheWayAfterMs: 47_000,
    close: { afterMs: 22 * MIN, outcome: 'ok', note: 'Escorregou no tapete do quarto e levantou sozinha. Sem dor.' },
  });
  fullAlert({
    name: '2026-09-22 José SOS',
    key: 'jose',
    trigger: 'sos',
    triggered: '2026-09-22T19:47:30',
    fw: '1.0.3',
    responder: ana,
    displayedAfterMs: 1000,
    responseMs: 41_000,
    close: { afterMs: 55_000, outcome: 'false_alarm', note: 'Encostou no botão sem querer enquanto lavava a louça.' },
  });

  // Domingo, 27/09
  step(T('2026-09-27T08:14:39'), 'Helena tira a pulseira', () => sendTelemetry('helena', telemetry('helena', T('2026-09-27T08:14:39'), { onWrist: false })));
  step(T('2026-09-27T08:44:39'), 'Helena recoloca a pulseira', () => sendTelemetry('helena', telemetry('helena', T('2026-09-27T08:44:39'))));
  cancelled('2026-09-27 José SOS', 'jose', 'sos', '2026-09-27T10:02:12', 4000, '1.0.3');
  step(T('2026-09-27T13:50:39'), 'Bateria da Helena em 18%', () => sendTelemetry('helena', telemetry('helena', T('2026-09-27T13:50:39'))));

  // A queda da Maria (slides 5, 6, 7 e 9)
  const fall = fullAlert({
    name: '2026-09-27 Maria queda',
    key: 'maria',
    trigger: 'fall',
    triggered: '2026-09-27T14:32:05',
    fw: '1.0.3',
    fall: fallFeatures(3.8, 180, 15, 72),
    responder: ana,
    displayedAfterMs: 1000,
    responseMs: 20_000,
    onTheWayAfterMs: 45_000,
    close: { afterMs: 18 * MIN + 40_000, outcome: 'helped', note: 'Escorregou na cozinha. Cheguei às 14:47 e ela está sem ferimentos.' },
  });
  const movedAt = T('2026-09-27T14:48:00').getTime();
  series.maria.hrAlert.forEach(([t, hr], i) => {
    const at = fromSeries(t);
    const spo2 = series.maria.spo2Alert[i]![1];
    step(new Date(at.getTime() + 500), 'Maria: leitura de acompanhamento', () =>
      sendTelemetry(
        'maria',
        telemetry('maria', new Date(at.getTime() + 500), {
          readings: [{ ts: at.getTime(), hr, spo2, q: 0.85, mode: 'alert' }],
          motion: { still: at.getTime() < movedAt, stillMs: Math.max(0, at.getTime() - fall.windowEnd.getTime() + 15_000) },
        }),
      ),
    );
  });

  // Última telemetria de cada pulseira antes do corte ("há 12 s", "há 9 s", "há 21 s")
  for (const e of SEED_ELDERS) {
    const base = Math.floor(cutMs / MIN) * MIN + e.phaseS * 1000;
    const last = base > cutMs ? base - MIN : base;
    step(new Date(last), `${e.shortName}: telemetria`, () => sendTelemetry(e.key, telemetry(e.key, new Date(last))));
  }

  // -------------------------------------------------------------------------
  // Execução em ordem, com o escalonamento no horário exato
  // -------------------------------------------------------------------------
  const advanceTo = async (target: Date) => {
    for (;;) {
      const [next] = await db
        .select({ at: alertNotifications.scheduledAt })
        .from(alertNotifications)
        .where(and(eq(alertNotifications.status, 'scheduled'), lte(alertNotifications.scheduledAt, target), isNotNull(alertNotifications.scheduledAt)))
        .orderBy(asc(alertNotifications.scheduledAt))
        .limit(1);
      if (!next) return;
      clock.set(next.at);
      const n = await dispatchDueNotifications(ctx);
      if (n === 0) return;
    }
  };
  steps.sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const s of steps) {
    if (s.at.getTime() > cutMs) break;
    await advanceTo(s.at);
    clock.set(s.at);
    try {
      await s.run();
    } catch (err) {
      throw new Error(`Falha no passo "${s.label}" (${s.at.toISOString()}): ${(err as Error).message}`);
    }
  }
  await advanceTo(cutoff);
  clock.set(cutoff);

  return {
    logins: Object.values(SEED_USERS).map((u) => ({ email: u.email, password: DEMO_PASSWORD, role: u.role })),
    devices: SEED_ELDERS.map((e) => ({ serial: e.serial, elder: e.name, token: demoDeviceToken(e.serial) })),
    cutoff: cutoff.toISOString(),
  };
}
