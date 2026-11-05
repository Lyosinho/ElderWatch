// Fixtures da página da pessoa (slide 7), do histórico de alertas (slide 8) e da página de
// batimentos por período (RF14). Mesmo formato de web-build-fixtures.mjs.
// Rode a partir da raiz: node tools/pixel/scripts/web-build-fixtures-person.mjs
//
// Dados: docs/CENARIO_SLIDES.md (histórico de setembro) e tools/pixel/data/person-series.json
// (leituras digitalizadas do slide 7, geradas por web-person-series.py).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ELDERS,
  IDS,
  USERS,
  alertSummary,
  device,
  iso,
  me,
  ms,
  ref,
  root,
  slide04,
  writeFixtures,
} from './web-build-fixtures.mjs';

const personSeries = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'pixel', 'data', 'person-series.json'), 'utf8'));

/** Mesmos ids usados nos fixtures das telas de alerta (web-build-fixtures-alert.mjs). */
export const HISTORY_IDS = {
  mariaFall: 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1',
  joseSos2209: 'a3e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e3',
  helenaFall: IDS.alertHelenaFall,
  joseSosCancelled: IDS.alertJoseSos,
  mariaFallCancelled: 'a5e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e5',
  mariaSos0609: 'a6e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e6',
  joseFallCancelled: 'a8e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e8',
};

const BRT = (s) => `${s}-03:00`;
const plus = (s, seconds) => new Date(ms(s) + seconds * 1000).toISOString();

/** Os 7 alertas de setembro (slide 8), do mais recente para o mais antigo. */
export function septemberAlerts() {
  const closedAlert = (o) => {
    const sentAt = plus(o.triggeredAt, 15);
    return alertSummary({
      ...o,
      status: 'closed',
      sentAt,
      receivedAt: plus(sentAt, 1),
      firstSeen: { by: o.responder, at: plus(sentAt, o.responseS) },
      ack: o.ack ? { by: o.responder, at: plus(sentAt, o.ack) } : undefined,
      closed: { by: o.responder, at: o.closedAt, outcome: o.outcome, note: o.note },
    });
  };
  const cancelledAlert = (o) =>
    alertSummary({ ...o, status: 'cancelled', cancelledAt: plus(o.triggeredAt, o.cancelS), receivedAt: plus(o.triggeredAt, o.cancelS + 1) });
  return [
    closedAlert({
      id: HISTORY_IDS.mariaFall, elder: 'maria', trigger: 'fall', triggeredAt: BRT('2026-09-27T14:32:05'), impactG: 3.8,
      responder: 'ana', responseS: 20, ack: 45, closedAt: BRT('2026-09-27T14:51:00'), outcome: 'helped',
      note: 'Escorregou na cozinha. Cheguei às 14:47 e ela está sem ferimentos.',
    }),
    cancelledAlert({ id: HISTORY_IDS.joseSosCancelled, elder: 'jose', trigger: 'sos', triggeredAt: BRT('2026-09-27T10:02:12'), cancelS: 4 }),
    closedAlert({
      id: HISTORY_IDS.joseSos2209, elder: 'jose', trigger: 'sos', triggeredAt: BRT('2026-09-22T19:47:30'),
      responder: 'ana', responseS: 41, closedAt: BRT('2026-09-22T19:52:10'), outcome: 'false_alarm',
      note: 'Apertou sem querer enquanto lavava a louça.',
    }),
    closedAlert({
      id: HISTORY_IDS.helenaFall, elder: 'helena', trigger: 'fall', triggeredAt: BRT('2026-09-15T07:58:10'), impactG: 3.1,
      responder: 'ana', responseS: 35, closedAt: BRT('2026-09-15T08:12:00'), outcome: 'ok',
      note: 'Sentou no chão do banheiro para não cair. Sem ferimentos.',
    }),
    cancelledAlert({ id: HISTORY_IDS.mariaFallCancelled, elder: 'maria', trigger: 'fall', triggeredAt: BRT('2026-09-11T16:20:40'), cancelS: 9, impactG: 2.7 }),
    closedAlert({
      id: HISTORY_IDS.mariaSos0609, elder: 'maria', trigger: 'sos', triggeredAt: BRT('2026-09-06T02:40:15'),
      responder: 'pedro', responseS: 94, closedAt: BRT('2026-09-06T03:05:00'), outcome: 'helped',
      note: 'Sentiu tontura ao levantar à noite. Pedro foi até lá.',
    }),
    cancelledAlert({ id: HISTORY_IDS.joseFallCancelled, elder: 'jose', trigger: 'fall', triggeredAt: BRT('2026-09-03T11:05:50'), cancelS: 6, impactG: 2.6 }),
  ];
}

/** Barra lateral igual à dos slides 4, 7 e 8 (as três pessoas, Helena com bateria baixa). */
const peopleResponse = (time) => {
  const base = slide04().routes['GET /api/people'];
  return { ...base, serverTime: iso(time) };
};

const MARIA_CARE = {
  phone: '+5534998112040',
  livingSituation: 'mora sozinha',
  addressLine: 'Rua Olegário Maciel, 412',
  district: 'Centro',
  city: 'Patos de Minas',
  accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418',
  accessNotesShort: 'Chave com a Dona Célia, casa 418',
  homeWifiSsid: 'Souza_Casa',
  hrNormalMin: 60,
  hrNormalMax: 100,
  spo2NormalMin: 95,
};

const toSeries = (arr) => arr.map(([t, v]) => [ms(t), v]);

// ---------------------------------------------------------------------------
// Slide 7 — página da Maria, 27/09 16:05:00
// ---------------------------------------------------------------------------
export function slide07() {
  const time = BRT('2026-09-27T16:05:00');
  const hr = toSeries(personSeries.hr24h);
  const spo2 = toSeries(personSeries.spo2_24h);
  const lastHr = personSeries.hr24h[personSeries.hr24h.length - 1];
  const lastSpo2 = personSeries.spo2_24h[personSeries.spo2_24h.length - 1];
  const dev = device('maria', { battery: 61, lastSeen: BRT('2026-09-27T16:04:41') });
  const alerts = septemberAlerts();
  const recent = alerts.filter((a) => a.elder.id === IDS.maria).slice(0, 3);
  const person = {
    elder: { ...ELDERS.maria },
    state: 'ok',
    attention: null,
    activeAlert: null,
    lastHr: { bpm: Math.round(lastHr[1]), at: lastHr[0] },
    lastSpo2: { pct: Math.round(lastSpo2[1]), at: lastSpo2[0] },
    device: dev,
  };
  const elderDetail = {
    serverTime: iso(time),
    person,
    elder: {
      ...ref('maria'),
      ...MARIA_CARE,
      birthDate: '1948-03-10',
      age: 78,
      consentAt: iso(BRT('2026-08-17T10:00:00')),
      consentBy: 'Ana Souza',
      caregiverIds: [IDS.ana, IDS.pedro],
    },
    hr24h: hr,
    spo2_24h: spo2,
    falls: [{ alertId: HISTORY_IDS.mariaFall, at: iso(BRT('2026-09-27T14:32:05')) }],
    // "Dura até amanhã, por volta das 19h": ~2,23%/h de descarga a partir de 61%.
    device: { ...dev, batteryEmptyAt: iso(BRT('2026-09-28T19:26:00')), atHome: true },
    recentAlerts: recent,
    canEdit: true,
  };
  return {
    name: 'slide-07-person',
    reference: '04-pagina-pessoa.png',
    time: iso(time),
    path: `/pessoas/${IDS.maria}`,
    viewport: { width: 1440, height: 900, dpr: 2 },
    routes: {
      'GET /api/me': me(time),
      'GET /api/people': peopleResponse(time),
      [`GET /api/elders/${IDS.maria}`]: elderDetail,
      'GET /api/alerts/active': [],
    },
  };
}

// ---------------------------------------------------------------------------
// Slide 8 — histórico de setembro, 27/09 18:00:00
// ---------------------------------------------------------------------------
export function historyResponse(time, rows = septemberAlerts(), period = '2026-09') {
  const responded = rows.filter((r) => r.responseMs !== null);
  const times = responded.map((r) => r.responseMs).sort((a, b) => a - b);
  const median =
    times.length === 0
      ? null
      : times.length % 2
        ? times[(times.length - 1) / 2]
        : Math.round((times[times.length / 2 - 1] + times[times.length / 2]) / 2);
  const [y, m] = period.split('-').map(Number);
  const range =
    period === 'last7'
      ? { from: iso(new Date(ms(time) - 7 * 86_400_000)), to: iso(time) }
      : {
          from: iso(`${period}-01T00:00:00-03:00`),
          to: iso(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00-03:00`),
        };
  return {
    serverTime: iso(time),
    period,
    range,
    people: [ref('maria'), ref('jose'), ref('helena')],
    rows,
    summary: {
      total: rows.length,
      cancelled: rows.filter((r) => r.status === 'cancelled').length,
      responded: responded.length,
      medianResponseMs: median,
    },
  };
}

export function slide08() {
  const time = BRT('2026-09-27T18:00:00');
  const all = septemberAlerts();
  const routes = {
    'GET /api/me': me(time),
    'GET /api/people': peopleResponse(time),
    'GET /api/alerts': historyResponse(time, all),
    'GET /api/alerts/active': [],
    'GET /api/alerts?period=2026-09': historyResponse(time, all),
    [`GET /api/alerts?period=2026-09&elderId=${IDS.maria}`]: historyResponse(
      time,
      all.filter((a) => a.elder.id === IDS.maria),
    ),
    [`GET /api/alerts?elderId=${IDS.maria}`]: historyResponse(
      time,
      all.filter((a) => a.elder.id === IDS.maria),
    ),
    'GET /api/alerts?period=2026-09&trigger=fall': historyResponse(
      time,
      all.filter((a) => a.trigger === 'fall'),
    ),
    'GET /api/alerts?period=last7': historyResponse(
      time,
      all.filter((a) => ms(a.triggeredAt) >= ms(time) - 7 * 86_400_000),
      'last7',
    ),
    'GET /api/alerts?period=2026-08': historyResponse(time, [], '2026-08'),
    'GET /api/alerts?trigger=sos': historyResponse(
      time,
      all.filter((a) => a.trigger === 'sos'),
    ),
    // sequência usada nos testes de filtro (pessoa → últimos 7 dias → quedas)
    [`GET /api/alerts?period=last7&elderId=${IDS.maria}`]: historyResponse(
      time,
      all.filter((a) => a.elder.id === IDS.maria && ms(a.triggeredAt) >= ms(time) - 7 * 86_400_000),
      'last7',
    ),
    [`GET /api/alerts?period=last7&elderId=${IDS.maria}&trigger=fall`]: historyResponse(
      time,
      all.filter((a) => a.elder.id === IDS.maria && a.trigger === 'fall' && ms(a.triggeredAt) >= ms(time) - 7 * 86_400_000),
      'last7',
    ),
  };
  return {
    name: 'slide-08-history',
    reference: '05-historico.png',
    time: iso(time),
    path: '/historico',
    viewport: { width: 1440, height: 900, dpr: 2 },
    routes,
  };
}

// ---------------------------------------------------------------------------
// Batimentos e oxigenação por período (sem tela de referência — usado nos testes e capturas)
// ---------------------------------------------------------------------------
/** Série sintética determinística (sem Math.random): rotina de 10 min com ciclo diário. */
function synthReadings(fromMs, toMs, stepMin) {
  const hr = [];
  const spo2 = [];
  for (let t = fromMs, i = 0; t <= toMs; t += stepMin * 60_000, i++) {
    const hour = new Date(t - 3 * 3_600_000).getUTCHours() + new Date(t).getUTCMinutes() / 60;
    const night = hour < 6 || hour >= 22 ? -11 : 0;
    const wave = Math.sin((i * 2.399) % (Math.PI * 2)) * 2.6 + Math.sin(i * 0.37) * 1.4;
    hr.push([t, Math.round((74 + night + wave) * 10) / 10]);
    spo2.push([t, Math.round((96.8 + Math.sin(i * 0.53) * 0.7) * 10) / 10]);
  }
  return { hr, spo2 };
}

export function readingsFixtures() {
  const time = BRT('2026-09-27T16:05:00');
  const now = ms(time);
  const make = (days) => {
    if (days === 1) {
      const hr = toSeries(personSeries.hr24h);
      const spo2 = toSeries(personSeries.spo2_24h);
      const vals = hr.map(([, v]) => v);
      const sp = spo2.map(([, v]) => v);
      return {
        serverTime: iso(time),
        from: iso(now - 86_400_000),
        to: iso(time),
        bucketMinutes: 10,
        hr,
        spo2,
        stats: {
          hrAvg: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10,
          hrMin: Math.min(...vals),
          hrMax: Math.max(...vals),
          spo2Avg: Math.round((sp.reduce((a, b) => a + b, 0) / sp.length) * 10) / 10,
          spo2Min: Math.min(...sp),
          count: hr.length,
        },
      };
    }
    const bucket = days === 7 ? 60 : days === 30 ? 240 : 720;
    const { hr, spo2 } = synthReadings(now - days * 86_400_000, now, bucket);
    const vals = hr.map(([, v]) => v);
    const sp = spo2.map(([, v]) => v);
    return {
      serverTime: iso(time),
      from: iso(now - days * 86_400_000),
      to: iso(time),
      bucketMinutes: bucket,
      hr,
      spo2,
      stats: {
        hrAvg: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10,
        hrMin: Math.min(...vals),
        hrMax: Math.max(...vals),
        spo2Avg: Math.round((sp.reduce((a, b) => a + b, 0) / sp.length) * 10) / 10,
        spo2Min: Math.min(...sp),
        count: Math.round((days * 1440) / 10),
      },
    };
  };
  const detail = slide07().routes[`GET /api/elders/${IDS.maria}`];
  const routes = {
    'GET /api/me': me(time),
    'GET /api/people': peopleResponse(time),
    'GET /api/alerts/active': [],
    [`GET /api/elders/${IDS.maria}`]: detail,
  };
  // marcadores: quedas não canceladas da Maria dentro de cada período (como a API devolve)
  const mariaFalls = septemberAlerts().filter((a) => a.elder.id === IDS.maria && a.trigger === 'fall' && a.status !== 'cancelled');
  for (const d of [1, 7, 30, 90]) {
    const falls = mariaFalls
      .filter((a) => ms(a.triggeredAt) >= now - d * 86_400_000 && ms(a.triggeredAt) <= now)
      .map((a) => ({ alertId: a.id, at: a.triggeredAt }));
    routes[`GET /api/elders/${IDS.maria}/readings?days=${d}`] = { ...make(d), falls };
  }
  return {
    name: 'readings-maria',
    time: iso(time),
    path: `/pessoas/${IDS.maria}/batimentos`,
    viewport: { width: 1440, height: 900, dpr: 2 },
    routes,
  };
}

/** Página da Helena com a pulseira em atenção (bateria baixa) — sem referência. */
export function personAttention() {
  const fx = slide07();
  const detail = structuredClone(fx.routes[`GET /api/elders/${IDS.maria}`]);
  detail.person.state = 'attention';
  detail.person.attention = { kind: 'battery_low', since: iso(BRT('2026-09-27T13:50:00')), batteryPct: 14 };
  detail.person.device = { ...detail.person.device, batteryPct: 14 };
  detail.device = { ...detail.device, batteryPct: 14, batteryEmptyAt: iso(BRT('2026-09-27T21:10:00')) };
  return { ...fx, name: 'person-maria-attention', reference: undefined, routes: { ...fx.routes, [`GET /api/elders/${IDS.maria}`]: detail } };
}

export function personFixtures() {
  return [slide07(), slide08(), readingsFixtures(), personAttention()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFixtures(personFixtures());
}

// Evita aviso de importação não usada em alguns editores.
void USERS;
void fileURLToPath;
