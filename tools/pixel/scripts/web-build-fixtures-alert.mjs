// Gera os fixtures das telas de alerta (slides 5, 6 e 9 + estados derivados de docs/TELAS.md)
// a partir de docs/CENARIO_SLIDES.md, tools/pixel/data/alert-series.json (vértices das curvas dos
// slides, ver web-alert-trace.py) e dos auxiliares de web-build-fixtures.mjs.
// Rode: node tools/pixel/scripts/web-build-fixtures-alert.mjs
import fs from 'node:fs';
import path from 'node:path';
import {
  ELDERS,
  IDS,
  USERS,
  alertSummary,
  contactId,
  device,
  iso,
  me,
  ms,
  recipients,
  ref,
  root,
  series,
  writeFixtures,
} from './web-build-fixtures.mjs';

const alertSeries = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'pixel', 'data', 'alert-series.json'), 'utf8'));

export const ALERT_IDS = {
  mariaFall: 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1',
  joseSosOpen: 'a2e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e2',
  joseSos2209: 'a3e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e3',
  joseSosCancelled: IDS.alertJoseSos,
};
const nid = (n) => `b1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const BRT = (hms, day = '2026-09-27') => `${day}T${hms}-03:00`;

/** Dados de cuidado (endereço, acesso, faixas) de cada pessoa — docs/CENARIO_SLIDES.md. */
const CARE = {
  maria: {
    phone: '+5534998112040', livingSituation: 'mora sozinha', addressLine: 'Rua Olegário Maciel, 412', district: 'Centro',
    city: 'Patos de Minas', accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418',
    accessNotesShort: 'Chave com a Dona Célia, casa 418', homeWifiSsid: 'Souza_Casa', hrNormalMin: 60, hrNormalMax: 100, spo2NormalMin: 95,
  },
  jose: {
    phone: '+5534997335120', livingSituation: 'mora com a esposa', addressLine: 'Rua Major Gote, 1080', district: 'Centro',
    city: 'Patos de Minas', accessNotes: 'A esposa, Dona Lurdes, está em casa durante o dia', accessNotesShort: 'Dona Lurdes em casa',
    homeWifiSsid: 'Carlos_2G', hrNormalMin: 55, hrNormalMax: 95, spo2NormalMin: 94,
  },
  helena: {
    phone: '+5534996527781', livingSituation: 'mora com o neto', addressLine: 'Avenida Getúlio Vargas, 255', district: 'Brasil',
    city: 'Patos de Minas', accessNotes: 'O neto, Rafael, tem a chave', accessNotesShort: 'Chave com o neto, Rafael',
    homeWifiSsid: 'Ferreira_Net', hrNormalMin: 60, hrNormalMax: 100, spo2NormalMin: 95,
  },
};

const fullElder = (k) => ({ ...ref(k), ...CARE[k] });
const userRef = (who) => USERS[who];

function readingsFrom(vertices, spo2At) {
  return vertices.map(([t, hr]) => ({ t: ms(t), hr, spo2: spo2At(ms(t)) }));
}

// ---------------------------------------------------------------------------
// Queda da Maria (27/09 14:32:05) em diferentes momentos
// ---------------------------------------------------------------------------

/**
 * @param {object} o
 * @param {string} o.time    agora (ISO)
 * @param {'slide5'|'slide6'} o.curve  curva usada nas leituras
 * @param {boolean} [o.seen]  Ana já abriu (14:32:40)
 * @param {boolean} [o.ack]   Ana "Estou a caminho" (14:33:05)
 * @param {boolean} [o.escalated] Pedro foi avisado às 14:33:20 (ninguém respondeu)
 * @param {object}  [o.closed] encerramento
 * @param {string}  [o.movedAt] voltou a se mexer
 * @param {boolean} [o.testMode]
 */
function mariaFall(o) {
  const triggeredAt = BRT('14:32:05');
  const sentAt = BRT('14:32:20');
  const receivedAt = '2026-09-27T17:32:20.412Z';
  const seen = o.seen ?? true;
  const summary = alertSummary({
    id: ALERT_IDS.mariaFall,
    elder: 'maria',
    trigger: 'fall',
    status: o.closed ? 'closed' : 'open',
    triggeredAt,
    sentAt,
    receivedAt,
    impactG: 3.8,
    firstSeen: seen ? { by: 'ana', at: BRT('14:32:40') } : undefined,
    ack: o.ack ? { by: 'ana', at: BRT('14:33:05') } : undefined,
    closed: o.closed,
  });
  summary.receivedAt = receivedAt;
  summary.testMode = !!o.testMode;

  const now = ms(o.time);
  const vertices = alertSeries[o.curve];
  const spo2At = (t) => (t < ms(triggeredAt) ? 97 : 95);
  let readings = readingsFrom(vertices, spo2At).filter((r) => r.t <= now);
  const last = readings[readings.length - 1];

  const timeline = [
    { id: 'e1', type: 'detected', at: iso(triggeredAt), user: null, contact: null, data: { impactG: 3.8 } },
    { id: 'e2', type: 'sent', at: iso(sentAt), user: null, contact: null, data: {} },
    { id: 'e3', type: 'notified', at: iso(sentAt), user: null, contact: { id: contactId('maria', 'ana'), name: 'Ana Souza' }, data: { channel: 'panel' } },
    { id: 'e4', type: 'notified', at: iso(sentAt), user: null, contact: { id: contactId('maria', 'ana'), name: 'Ana Souza' }, data: { channel: 'push' } },
    { id: 'e5', type: 'notified', at: iso(sentAt), user: null, contact: { id: contactId('maria', 'lucia'), name: 'Dra. Lúcia Mendes' }, data: { channel: 'sms' } },
    { id: 'e6', type: 'delivered', at: iso(BRT('14:32:21')), user: null, contact: { id: contactId('maria', 'lucia'), name: 'Dra. Lúcia Mendes' }, data: { channel: 'sms' } },
    { id: 'e7', type: 'displayed', at: '2026-09-27T17:32:21.020Z', user: userRef('ana'), contact: null, data: {} },
  ];
  if (seen) timeline.push({ id: 'e8', type: 'opened', at: iso(BRT('14:32:40')), user: userRef('ana'), contact: null, data: {} });
  if (o.escalated) {
    timeline.push({ id: 'e9', type: 'escalated', at: iso(BRT('14:33:20')), user: null, contact: { id: contactId('maria', 'pedro'), name: 'Pedro Souza' }, data: { channel: 'push' } });
  }
  if (o.ack) {
    timeline.push({
      id: 'e10', type: 'on_the_way', at: iso(BRT('14:33:05')), user: userRef('ana'), contact: null,
      data: { cancelledContacts: o.escalated ? [] : [{ id: contactId('maria', 'pedro'), name: 'Pedro Souza' }] },
    });
  }
  if (o.movedAt) timeline.push({ id: 'e11', type: 'moved', at: iso(o.movedAt), user: null, contact: null, data: {} });
  if (o.closed) {
    timeline.push({
      id: 'e12', type: 'closed', at: iso(o.closed.at), user: userRef(o.closed.by), contact: null,
      data: { outcome: o.closed.outcome, note: o.closed.note ?? null },
    });
  }
  timeline.sort((a, b) => ms(a.at) - ms(b.at));

  const pedroStatus = o.escalated ? 'sent' : o.ack || o.closed ? 'cancelled' : 'scheduled';
  const notifications = [
    { id: nid(1), contactId: contactId('maria', 'ana'), userId: IDS.ana, name: 'Ana Souza', isMe: true, channel: 'panel', status: seen ? 'opened' : 'delivered', escalation: false, scheduledAt: iso(sentAt), sentAt: iso(sentAt), deliveredAt: '2026-09-27T17:32:21.020Z', openedAt: seen ? iso(BRT('14:32:40')) : null },
    { id: nid(2), contactId: contactId('maria', 'ana'), userId: IDS.ana, name: 'Ana Souza', isMe: true, channel: 'push', status: seen ? 'opened' : 'sent', escalation: false, scheduledAt: iso(sentAt), sentAt: iso(sentAt), deliveredAt: null, openedAt: seen ? iso(BRT('14:32:40')) : null },
    { id: nid(3), contactId: contactId('maria', 'lucia'), userId: null, name: 'Dra. Lúcia Mendes', isMe: false, channel: 'sms', status: 'delivered', escalation: false, scheduledAt: iso(sentAt), sentAt: iso(sentAt), deliveredAt: iso(BRT('14:32:21')), openedAt: null },
    { id: nid(4), contactId: contactId('maria', 'pedro'), userId: IDS.pedro, name: 'Pedro Souza', isMe: false, channel: 'push', status: pedroStatus, escalation: true, scheduledAt: iso(BRT('14:33:20')), sentAt: o.escalated ? iso(BRT('14:33:20')) : null, deliveredAt: null, openedAt: null },
  ];

  const stillSince = o.movedAt ? null : iso(triggeredAt);
  const detail = {
    ...summary,
    elder: fullElder('maria'),
    device: device('maria', { battery: o.closed ? 61 : 64, lastSeen: last ? new Date(Math.min(now - 2000, last.t + 20000)).toISOString() : o.time }),
    measurements: {
      impactG: 3.8,
      impactThresholdG: 2.5,
      freeFallMs: 180,
      orientationDeg: 72,
      hrBefore: 75,
      latestHr: last ? { bpm: Math.round(last.hr), at: new Date(last.t).toISOString() } : null,
      latestSpo2: last ? { pct: 95, at: new Date(last.t).toISOString() } : null,
      stillSince: o.movedAt ? iso(triggeredAt) : stillSince,
      movedAt: o.movedAt ? iso(o.movedAt) : null,
    },
    readings,
    timeline,
    notifications,
    nextEscalation:
      !o.ack && !o.escalated && !o.closed && now < ms(BRT('14:33:20'))
        ? { contactId: contactId('maria', 'pedro'), name: 'Pedro Souza', at: iso(BRT('14:33:20')) }
        : null,
    latency: { deviceToServerMs: 412, serverToPanelMs: 608 },
  };
  if (o.movedAt) {
    // depois que ela se mexe, a imobilidade deixa de contar
    detail.measurements.stillSince = iso(triggeredAt);
  }
  return { summary, detail };
}

// ---------------------------------------------------------------------------
// SOS do José (estado aberto, para variantes)
// ---------------------------------------------------------------------------

function joseSos(o) {
  const triggeredAt = o.triggeredAt;
  const sentAt = new Date(ms(triggeredAt) + 15000).toISOString();
  const summary = alertSummary({
    id: o.id ?? ALERT_IDS.joseSosOpen,
    elder: 'jose',
    trigger: 'sos',
    status: o.closed ? 'closed' : 'open',
    triggeredAt,
    sentAt,
    receivedAt: new Date(ms(sentAt) + 380).toISOString(),
    impactG: null,
    firstSeen: o.seen ? { by: 'ana', at: o.seen } : undefined,
    ack: o.ack ? { by: o.ack.by, at: o.ack.at } : undefined,
    closed: o.closed,
  });
  const now = ms(o.time);
  const startHr = 70;
  const readings = [];
  for (let t = ms(triggeredAt) - 7 * 60_000 + 4000; t <= now; t += 20_000) {
    const k = (t - ms(triggeredAt)) / 60_000;
    const hr = t < ms(triggeredAt) ? startHr + Math.sin(t / 47_000) * 1.4 : 92 + Math.sin(t / 31_000) * 2 - Math.max(0, k) * 1.5;
    readings.push({ t, hr: Math.round(hr * 10) / 10, spo2: 96 });
  }
  const last = readings[readings.length - 1];
  const esc = new Date(ms(sentAt) + 60_000).toISOString();
  const timeline = [
    { id: 'j1', type: 'detected', at: iso(triggeredAt), user: null, contact: null, data: {} },
    { id: 'j2', type: 'sent', at: sentAt, user: null, contact: null, data: {} },
    { id: 'j3', type: 'notified', at: sentAt, user: null, contact: { id: contactId('jose', 'ana'), name: 'Ana Souza' }, data: { channel: 'panel' } },
  ];
  if (o.seen) timeline.push({ id: 'j4', type: 'opened', at: iso(o.seen), user: userRef('ana'), contact: null, data: {} });
  if (o.ack) timeline.push({ id: 'j5', type: 'on_the_way', at: iso(o.ack.at), user: userRef(o.ack.by), contact: null, data: { cancelledContacts: [{ id: contactId('jose', 'pedro'), name: 'Pedro Souza' }] } });
  const notifications = [
    { id: nid(11), contactId: contactId('jose', 'ana'), userId: IDS.ana, name: 'Ana Souza', isMe: true, channel: 'panel', status: o.seen ? 'opened' : 'delivered', escalation: false, scheduledAt: sentAt, sentAt, deliveredAt: sentAt, openedAt: o.seen ? iso(o.seen) : null },
    { id: nid(12), contactId: contactId('jose', 'ana'), userId: IDS.ana, name: 'Ana Souza', isMe: true, channel: 'push', status: o.seen ? 'opened' : 'sent', escalation: false, scheduledAt: sentAt, sentAt, deliveredAt: null, openedAt: o.seen ? iso(o.seen) : null },
    { id: nid(13), contactId: contactId('jose', 'pedro'), userId: IDS.pedro, name: 'Pedro Souza', isMe: false, channel: 'push', status: o.ack ? 'cancelled' : 'scheduled', escalation: true, scheduledAt: esc, sentAt: null, deliveredAt: null, openedAt: null },
  ];
  const detail = {
    ...summary,
    elder: fullElder('jose'),
    device: device('jose', { battery: 81, lastSeen: new Date(now - 4000).toISOString() }),
    measurements: {
      impactG: null, impactThresholdG: 2.5, freeFallMs: null, orientationDeg: null, hrBefore: 70,
      latestHr: last ? { bpm: Math.round(last.hr), at: new Date(last.t).toISOString() } : null,
      latestSpo2: last ? { pct: 96, at: new Date(last.t).toISOString() } : null,
      stillSince: null, movedAt: null,
    },
    readings,
    timeline,
    notifications,
    nextEscalation: !o.ack && now < ms(esc) ? { contactId: contactId('jose', 'pedro'), name: 'Pedro Souza', at: esc } : null,
    latency: { deviceToServerMs: 380, serverToPanelMs: 540 },
  };
  return { summary, detail };
}

// ---------------------------------------------------------------------------
// Pessoas, visão geral e rotas comuns
// ---------------------------------------------------------------------------

function hr6h(k) {
  return series.fixtures.overviewSparklines[k].map(([t, v]) => [ms(t), v]);
}

function people(time, { maria, jose } = {}) {
  const at = (hms) => iso(BRT(hms));
  const lastSeen = (offsetS) => new Date(ms(time) - offsetS * 1000).toISOString();
  return [
    {
      elder: { ...ELDERS.maria },
      state: maria ? 'alert' : 'ok', attention: null, activeAlert: maria ?? null,
      lastHr: maria ? { bpm: 118, at: at('14:33:00') } : { bpm: 74, at: at('14:25:00') },
      lastSpo2: { pct: maria ? 95 : 97, at: at('14:25:00') },
      device: device('maria', { battery: 64, lastSeen: lastSeen(2) }),
      hr6h: hr6h('maria'),
    },
    {
      elder: { ...ELDERS.jose },
      state: jose ? 'alert' : 'ok', attention: null, activeAlert: jose ?? null,
      lastHr: { bpm: 69, at: at('14:25:00') },
      lastSpo2: { pct: 96, at: at('14:25:00') },
      device: device('jose', { battery: 82, lastSeen: lastSeen(9) }),
      hr6h: hr6h('jose'),
    },
    {
      elder: { ...ELDERS.helena },
      state: 'attention',
      attention: { kind: 'battery_low', since: at('13:50:00'), batteryPct: 14 },
      activeAlert: null,
      lastHr: { bpm: 71, at: at('14:25:00') },
      lastSpo2: { pct: 98, at: at('14:25:00') },
      device: device('helena', { battery: 14, lastSeen: lastSeen(21) }),
      hr6h: hr6h('helena'),
    },
  ];
}

function overview(time, active, peopleList) {
  const joseCancelled = alertSummary({
    id: ALERT_IDS.joseSosCancelled, elder: 'jose', trigger: 'sos', status: 'cancelled',
    triggeredAt: BRT('10:02:12'), cancelledAt: BRT('10:02:16'), receivedAt: BRT('10:02:17'),
  });
  const today = [
    ...active.map((a) => ({ id: `a-${a.id}`, at: a.triggeredAt, elder: a.elder, kind: 'alert', endedAt: null, alert: a, data: {} })),
    { id: 'n-helena-battery-0927', at: iso(BRT('13:50:00')), elder: ref('helena'), kind: 'battery_low', endedAt: null, alert: null, data: { batteryPct: 18 } },
    { id: `a-${ALERT_IDS.joseSosCancelled}`, at: iso(BRT('10:02:12')), elder: ref('jose'), kind: 'alert_cancelled', endedAt: null, alert: joseCancelled, data: {} },
    { id: 'n-helena-offwrist-0927', at: iso(BRT('08:14:00')), elder: ref('helena'), kind: 'off_wrist', endedAt: iso(BRT('08:44:00')), alert: null, data: {} },
  ];
  const lastFallAlert = active.find((a) => a.trigger === 'fall');
  return {
    serverTime: iso(time),
    people: peopleList,
    activeAlerts: active,
    today,
    recipients: recipients(),
    lastFall: lastFallAlert ? { elder: lastFallAlert.elder, at: lastFallAlert.triggeredAt } : { elder: ref('helena'), at: iso(BRT('07:58:10', '2026-09-15')) },
    lastSyncAt: new Date(ms(time) - 2000).toISOString(),
  };
}

const stripHr = (list) => list.map(({ hr6h: _omit, ...p }) => p);

/** Rotas aceitas pelos POSTs das telas de alerta (respondem 204). */
function alertPosts(...ids) {
  const out = {};
  for (const id of ids) {
    out[`POST /api/alerts/${id}/displayed`] = null;
    out[`POST /api/alerts/${id}/seen`] = null;
  }
  return out;
}

function overviewFixture({ name, reference, time, details, viewport = { width: 1440, height: 900, dpr: 2 }, maxMismatchPct }) {
  const summaries = details.map((d) => d.summary);
  const byElder = Object.fromEntries(summaries.map((s) => [s.elder.id === IDS.maria ? 'maria' : 'jose', s]));
  const list = people(time, byElder);
  const fx = {
    name,
    ...(reference ? { reference } : {}),
    time: iso(time),
    path: '/',
    viewport,
    ...(maxMismatchPct ? { maxMismatchPct } : {}),
    routes: {
      'GET /api/me': me(time),
      'GET /api/people': { serverTime: iso(time), people: stripHr(list) },
      'GET /api/overview': overview(time, summaries, list),
      'GET /api/alerts/active': summaries,
      'GET /api/users/options': [USERS.ana, USERS.pedro],
      ...Object.fromEntries(details.map((d) => [`GET /api/alerts/${d.detail.id}`, d.detail])),
      ...alertPosts(...details.map((d) => d.detail.id)),
    },
  };
  return fx;
}

function detailFixture({ name, reference, time, detail, others = [], path: p, viewport = { width: 1440, height: 900, dpr: 2 }, maxMismatchPct }) {
  const active = [detail, ...others].filter((d) => d.status === 'open');
  const byElder = Object.fromEntries(active.map((s) => [s.elder.id === IDS.maria ? 'maria' : 'jose', alertSummaryOf(s)]));
  const list = people(time, byElder);
  return {
    name,
    ...(reference ? { reference } : {}),
    time: iso(time),
    path: p ?? `/alertas/${detail.id}`,
    viewport,
    ...(maxMismatchPct ? { maxMismatchPct } : {}),
    routes: {
      'GET /api/me': me(time),
      'GET /api/people': { serverTime: iso(time), people: stripHr(list) },
      'GET /api/overview': overview(time, Object.values(byElder), list),
      'GET /api/alerts/active': Object.values(byElder),
      'GET /api/users/options': [USERS.ana, USERS.pedro],
      [`GET /api/alerts/${detail.id}`]: detail,
      ...Object.fromEntries(others.map((d) => [`GET /api/alerts/${d.id}`, d])),
      ...alertPosts(detail.id, ...others.map((d) => d.id)),
      [`POST /api/alerts/${detail.id}/on-the-way`]: detail,
      [`POST /api/alerts/${detail.id}/call`]: null,
    },
  };
}

function alertSummaryOf(d) {
  const { elder, device: _d, measurements: _m, readings: _r, timeline: _t, notifications: _n, nextEscalation: _e, latency: _l, ...rest } = d;
  const { id, name, shortName, initials, pronoun } = elder;
  return { ...rest, elder: { id, name, shortName, initials, pronoun } };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PHONE = { width: 390, height: 844, dpr: 1.6923 };

export function alertFixtures() {
  const out = [];

  // Slide 5 — visão geral em modo alerta, 14:33:02 (Ana já abriu; Pedro agendado)
  out.push(overviewFixture({
    name: 'slide-05-alert-overview',
    reference: '02-alerta-chegando.png',
    time: BRT('14:33:02'),
    details: [mariaFall({ time: BRT('14:33:02'), curve: 'slide5', seen: true })],
  }));

  // Slide 6 — detalhe, 14:34:10 (Ana a caminho desde 14:33:05)
  {
    const { detail } = mariaFall({ time: BRT('14:34:10'), curve: 'slide6', seen: true, ack: true });
    out.push(detailFixture({ name: 'slide-06-alert-detail', reference: '03-detalhe-alerta.png', time: BRT('14:34:10'), detail }));
  }

  // Slide 9 — socorro no celular, 14:32:40 (logo depois do toque na notificação)
  {
    const { detail } = mariaFall({ time: BRT('14:32:40'), curve: 'slide5', seen: false });
    out.push(detailFixture({
      name: 'slide-09-mobile-alert',
      reference: '06b-celular-socorro.png',
      time: BRT('14:32:40'),
      detail,
      viewport: PHONE,
    }));
  }

  // Estados derivados (sem referência) ------------------------------------------------
  out.push(overviewFixture({
    name: 'alert-overview-after-ack',
    time: BRT('14:33:30'),
    details: [mariaFall({ time: BRT('14:33:30'), curve: 'slide6', seen: true, ack: true })],
  }));
  out.push(overviewFixture({
    name: 'alert-overview-multiple',
    time: BRT('14:33:40'),
    details: [
      mariaFall({ time: BRT('14:33:40'), curve: 'slide6', seen: true }),
      joseSos({ time: BRT('14:33:40'), triggeredAt: BRT('14:33:05') }),
    ],
  }));
  out.push(overviewFixture({
    name: 'alert-overview-escalated',
    time: BRT('14:33:50'),
    details: [mariaFall({ time: BRT('14:33:50'), curve: 'slide6', seen: true, escalated: true })],
  }));
  out.push(overviewFixture({
    name: 'alert-overview-sos',
    time: BRT('19:48:12', '2026-09-22'),
    details: [joseSos({ time: BRT('19:48:12', '2026-09-22'), triggeredAt: BRT('19:47:30', '2026-09-22'), seen: BRT('19:48:01', '2026-09-22') })],
  }));
  {
    const { detail } = mariaFall({ time: BRT('14:33:02'), curve: 'slide5', seen: true });
    out.push(detailFixture({ name: 'alert-detail-before-ack', time: BRT('14:33:02'), detail }));
  }
  {
    const { detail } = mariaFall({ time: BRT('14:49:00'), curve: 'slide6', seen: true, ack: true, movedAt: BRT('14:48:00') });
    out.push(detailFixture({ name: 'alert-detail-moved', time: BRT('14:49:00'), detail }));
  }
  {
    const { detail } = mariaFall({ time: BRT('14:34:10'), curve: 'slide6', seen: true, ack: true, testMode: true });
    out.push(detailFixture({ name: 'alert-detail-test-mode', time: BRT('14:34:10'), detail }));
  }
  {
    const closed = { by: 'ana', at: BRT('14:51:00'), outcome: 'helped', note: 'Escorregou na cozinha. Cheguei às 14:47 e ela está sem ferimentos.' };
    const { detail } = mariaFall({ time: BRT('16:05:00'), curve: 'slide6', seen: true, ack: true, closed, movedAt: BRT('14:48:00') });
    out.push(detailFixture({ name: 'alert-detail-closed', time: BRT('16:05:00'), detail }));
  }
  {
    // cancelado na pulseira (registro, sem notificação — D02)
    const summary = alertSummary({
      id: ALERT_IDS.joseSosCancelled, elder: 'jose', trigger: 'sos', status: 'cancelled',
      triggeredAt: BRT('10:02:12'), cancelledAt: BRT('10:02:16'), receivedAt: BRT('10:02:17'),
    });
    const detail = {
      ...summary,
      elder: fullElder('jose'),
      device: device('jose', { battery: 88, lastSeen: BRT('10:02:30') }),
      measurements: { impactG: null, impactThresholdG: 2.5, freeFallMs: null, orientationDeg: null, hrBefore: 68, latestHr: null, latestSpo2: null, stillSince: null, movedAt: null },
      readings: [],
      timeline: [
        { id: 'c1', type: 'detected', at: iso(BRT('10:02:12')), user: null, contact: null, data: {} },
      ],
      notifications: [],
      nextEscalation: null,
      latency: { deviceToServerMs: null, serverToPanelMs: null },
    };
    out.push(detailFixture({ name: 'alert-detail-cancelled', time: BRT('14:30:00'), detail }));
  }
  {
    const { detail } = joseSos({ time: BRT('19:48:12', '2026-09-22'), triggeredAt: BRT('19:47:30', '2026-09-22'), seen: BRT('19:48:01', '2026-09-22') });
    out.push(detailFixture({ name: 'alert-detail-sos', time: BRT('19:48:12', '2026-09-22'), detail }));
  }
  // Celular: depois do "Estou a caminho" e painel completo
  {
    const { detail } = mariaFall({ time: BRT('14:33:30'), curve: 'slide6', seen: true, ack: true });
    out.push(detailFixture({ name: 'alert-mobile-after-ack', time: BRT('14:33:30'), detail, viewport: PHONE }));
    out.push(detailFixture({ name: 'alert-mobile-full-panel', time: BRT('14:33:30'), detail, viewport: PHONE, path: `/alertas/${detail.id}?completo=1` }));
  }
  {
    const fx = overviewFixture({
      name: 'alert-mobile-overview',
      time: BRT('14:32:40'),
      details: [mariaFall({ time: BRT('14:32:40'), curve: 'slide5', seen: false })],
      viewport: PHONE,
    });
    out.push(fx);
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]).replace(/\\/g, '/'))) {
  writeFixtures(alertFixtures());
}
