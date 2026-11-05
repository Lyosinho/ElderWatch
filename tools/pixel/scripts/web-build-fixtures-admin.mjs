// Gera os fixtures das telas sem referência nos slides (login, pulseiras, detalhe da pulseira,
// firmware e ajustes), como administrador ("Equipe ElderWatch") e como cuidadora (Ana), coerentes
// com docs/CENARIO_SLIDES.md. Rode: node tools/pixel/scripts/web-build-fixtures-admin.mjs
// Os corpos seguem packages/shared/src/api.ts (validados por apps/web/e2e/fixtures/fixtures.test.ts).
import { createHash } from 'node:crypto';
import { ELDERS, IDS, USERS, alertSummary, contactId, iso, ms, ref, writeFixtures } from './web-build-fixtures.mjs';

const T1 = '2026-09-27T16:05:00-03:00'; // depois do alerta da Maria (slide 7)
const T2 = '2026-09-27T14:33:02-03:00'; // alerta da Maria aberto (slide 5)
const H = 3_600_000;

const EXTRA = {
  devSpare: 'd4d5e6f7-a8b9-4ca3-bd4e-5f6a7b8c9d04',
  carla: 'a5c6d7e8-f9a0-4b1c-8d2e-3f4a5b6c7d44',
  alertMariaFall: 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1',
  alertMariaCancel: 'a5e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e5',
  alertMariaSos: 'a6e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e6',
  rel102: 'f1020000-0000-4000-8000-000000000102',
  rel103: 'f1030000-0000-4000-8000-000000000103',
  rel104: 'f1040000-0000-4000-8000-000000000104',
  rel190: 'f1900000-0000-4000-8000-000000000190',
  job1: 'e1000000-0000-4000-8000-0000000000a1',
  job2: 'e2000000-0000-4000-8000-0000000000a2',
  job3: 'e3000000-0000-4000-8000-0000000000a3',
  jobJ: 'e4000000-0000-4000-8000-0000000000a4',
  jobH: 'e5000000-0000-4000-8000-0000000000a5',
};

/** Mesma configuração padrão de packages/shared/src/domain.ts (DEFAULT_DEVICE_CONFIG). */
const DEFAULT_CONFIG = {
  version: 1,
  telemetryS: 60,
  readingEveryS: 600,
  readingWindowS: 30,
  alertReadingS: 20,
  cancelWindowS: 15,
  sosHoldMs: 1000,
  offlineVibrateMin: 10,
  fall: {
    freeFallG: 0.5,
    freeFallMinMs: 60,
    impactG: 2.5,
    impactWindowMs: 1000,
    settleMs: 1500,
    stillCheckMs: 4000,
    stillMaxDevG: 0.15,
    noFreeFallImpactG: 3.5,
    minOrientationDeg: 0,
  },
};

const EQUIPE = { id: IDS.equipe, name: 'Equipe ElderWatch', initials: 'EE' };
const DEVICES = {
  maria: { id: IDS.devMaria, serial: 'EW-0001', wifi: 'Souza_Casa', hint: 'k3Pz' },
  jose: { id: IDS.devJose, serial: 'EW-0002', wifi: 'Carlos_2G', hint: 'Qw8m' },
  helena: { id: IDS.devHelena, serial: 'EW-0003', wifi: 'Ferreira_Net', hint: 'b5Tn' },
};

// ---------------------------------------------------------------------------
// Estados no horário T1 (16:05) e T2 (14:33:02)
// ---------------------------------------------------------------------------

const STATE_T1 = {
  maria: { battery: 61, charging: false, onWrist: true, lastSeen: '2026-09-27T16:04:51-03:00', hr: 72, spo2: 97 },
  jose: { battery: 79, charging: false, onWrist: true, lastSeen: '2026-09-27T16:04:56-03:00', hr: 70, spo2: 96 },
  helena: { battery: 31, charging: true, onWrist: false, lastSeen: '2026-09-27T16:04:40-03:00', hr: 73, spo2: 98 },
};
const STATE_T2 = {
  maria: { battery: 64, charging: false, onWrist: true, lastSeen: '2026-09-27T14:33:00-03:00', hr: 118, spo2: 95 },
  jose: { battery: 82, charging: false, onWrist: true, lastSeen: '2026-09-27T14:32:51-03:00', hr: 69, spo2: 96 },
  helena: { battery: 14, charging: false, onWrist: true, lastSeen: '2026-09-27T14:32:39-03:00', hr: 71, spo2: 98 },
};

function deviceState(k, st) {
  const d = DEVICES[k];
  return {
    id: d.id,
    serial: d.serial,
    status: 'active',
    testMode: false,
    batteryPct: st.battery,
    charging: st.charging,
    onWrist: st.onWrist,
    lastSeenAt: iso(st.lastSeen),
    online: true,
    wifiSsid: d.wifi,
    rssi: k === 'jose' ? -64 : -58,
    fwVersion: '1.0.3',
    fwUpdatedAt: iso('2026-09-20T10:14:05-03:00'),
  };
}

function person(k, st, extra = {}) {
  return {
    elder: { ...ELDERS[k] },
    state: 'ok',
    attention: null,
    activeAlert: null,
    lastHr: { bpm: st.hr, at: iso(st.lastSeen) },
    lastSpo2: { pct: st.spo2, at: iso(st.lastSeen) },
    device: deviceState(k, st),
    ...extra,
  };
}

function peopleT1() {
  return {
    serverTime: iso(T1),
    people: [
      person('maria', STATE_T1.maria),
      person('jose', STATE_T1.jose),
      person('helena', STATE_T1.helena, {
        state: 'attention',
        attention: { kind: 'off_wrist', since: iso('2026-09-27T15:10:00-03:00'), batteryPct: 31 },
      }),
    ],
  };
}

const mariaOpenAlert = () =>
  alertSummary({
    id: EXTRA.alertMariaFall,
    elder: 'maria',
    trigger: 'fall',
    status: 'open',
    triggeredAt: '2026-09-27T14:32:05-03:00',
    sentAt: '2026-09-27T14:32:20-03:00',
    receivedAt: '2026-09-27T14:32:20-03:00',
    impactG: 3.8,
    firstSeen: { by: 'ana', at: '2026-09-27T14:32:40-03:00' },
  });

function peopleT2() {
  return {
    serverTime: iso(T2),
    people: [
      person('maria', STATE_T2.maria, { state: 'alert', activeAlert: mariaOpenAlert() }),
      person('jose', STATE_T2.jose),
      person('helena', STATE_T2.helena, {
        state: 'attention',
        attention: { kind: 'battery_low', since: iso('2026-09-27T13:50:00-03:00'), batteryPct: 14 },
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Firmware e OTA
// ---------------------------------------------------------------------------

/** SHA-256 fictício e estável por versão. */
const sha = (seed) => createHash('sha256').update(`elderwatch-firmware-${seed}`).digest('hex');

const RELEASES = [
  {
    id: EXTRA.rel190, version: '1.0.90', status: 'draft', sizeBytes: 1199936, sha256: sha(190), createdAt: '2026-09-25T09:40:00-03:00', publishedAt: null,
    notes: 'Teste de retorno automático: esta versão falha no autoteste de propósito (PI, critério i).',
    stats: { devicesOnVersion: 0, inProgress: 0, succeeded: 0, failed: 0, rolledBack: 1 },
  },
  {
    id: EXTRA.rel104, version: '1.0.4', status: 'draft', sizeBytes: 1201152, sha256: sha(104), createdAt: '2026-09-25T09:20:00-03:00', publishedAt: null,
    notes: 'Limiar de impacto ajustado depois das quedas simuladas.',
    stats: { devicesOnVersion: 0, inProgress: 0, succeeded: 0, failed: 1, rolledBack: 0 },
  },
  {
    id: EXTRA.rel103, version: '1.0.3', status: 'published', sizeBytes: 1199680, sha256: sha(103), createdAt: '2026-09-20T09:55:00-03:00', publishedAt: '2026-09-20T10:05:00-03:00',
    notes: 'Leituras a cada 20 s durante o alerta e reconexão mais rápida ao Wi-Fi.',
    stats: { devicesOnVersion: 3, inProgress: 0, succeeded: 3, failed: 0, rolledBack: 0 },
  },
  {
    id: EXTRA.rel102, version: '1.0.2', status: 'retired', sizeBytes: 1187344, sha256: sha(102), createdAt: '2026-09-02T14:10:00-03:00', publishedAt: '2026-09-02T14:30:00-03:00',
    notes: 'Primeira versão com atualização remota.',
    stats: { devicesOnVersion: 0, inProgress: 0, succeeded: 3, failed: 0, rolledBack: 0 },
  },
].map((r) => ({ ...r, createdAt: iso(r.createdAt), publishedAt: r.publishedAt ? iso(r.publishedAt) : null, uploadedBy: EQUIPE }));

function job(o) {
  const rel = RELEASES.find((r) => r.version === o.version);
  return {
    id: o.id,
    deviceId: o.deviceId,
    release: { id: rel.id, version: rel.version },
    fromVersion: o.from,
    status: o.status,
    error: o.error ?? null,
    faultInjection: o.fault ?? null,
    requestedBy: EQUIPE,
    createdAt: iso(o.created),
    updatedAt: iso(o.finished ?? o.created),
    finishedAt: o.finished ? iso(o.finished) : null,
  };
}

const JOBS_MARIA = [
  job({ id: EXTRA.job1, deviceId: IDS.devMaria, version: '1.0.90', from: '1.0.3', status: 'rolled_back', error: 'self_test_failed', created: '2026-09-25T09:45:00-03:00', finished: '2026-09-25T09:47:30-03:00' }),
  job({ id: EXTRA.job2, deviceId: IDS.devMaria, version: '1.0.4', from: '1.0.3', status: 'failed', error: 'sha256_mismatch', fault: 'corrupt_download', created: '2026-09-25T09:30:00-03:00', finished: '2026-09-25T09:31:10-03:00' }),
  job({ id: EXTRA.job3, deviceId: IDS.devMaria, version: '1.0.3', from: '1.0.2', status: 'succeeded', created: '2026-09-20T10:12:00-03:00', finished: '2026-09-20T10:14:05-03:00' }),
];

// ---------------------------------------------------------------------------
// Bateria (24 h, uma leitura a cada 10 min)
// ---------------------------------------------------------------------------

function batterySeries(end, fn) {
  const out = [];
  const t1 = ms(end);
  for (let t = t1 - 24 * H; t <= t1; t += 10 * 60_000) out.push([t, Math.round(fn(t) * 10) / 10]);
  return out;
}

/** Maria: descarga de ~2,25%/h, carregou das 20:30 às 23:10 do dia 26 (61% às 16:05). */
function mariaBattery(t) {
  const chargeStart = ms('2026-09-26T20:30:00-03:00');
  const chargeEnd = ms('2026-09-26T23:10:00-03:00');
  if (t < chargeStart) return 52.4 + ((chargeStart - t) / H) * 2.26;
  if (t < chargeEnd) return 52.4 + ((t - chargeStart) / (chargeEnd - chargeStart)) * (99 - 52.4);
  return 99 - ((t - chargeEnd) / H) * 2.25;
}

/** Helena: bateria velha (~4,6%/h), 14% às 14:30; no carregador desde 15:10. */
function helenaBattery(t) {
  const full = ms('2026-09-26T20:00:00-03:00');
  const plug = ms('2026-09-27T15:10:00-03:00');
  if (t < ms('2026-09-26T18:00:00-03:00')) return 30 - ((t - ms('2026-09-26T16:05:00-03:00')) / H) * 4.6;
  if (t < full) return 21 + ((t - ms('2026-09-26T18:00:00-03:00')) / (2 * H)) * 79;
  if (t < plug) return Math.max(9, 100 - ((t - full) / H) * 4.65);
  return 9.5 + ((t - plug) / H) * 23.5;
}

function joseBattery(t) {
  const plug = ms('2026-09-26T22:00:00-03:00');
  const full = ms('2026-09-27T00:30:00-03:00');
  if (t < plug) return 40 - ((t - ms('2026-09-26T16:05:00-03:00')) / H) * 1.6;
  if (t < full) return 31 + ((t - plug) / (full - plug)) * 69;
  return 100 - ((t - full) / H) * 1.35;
}

// ---------------------------------------------------------------------------
// Pulseiras
// ---------------------------------------------------------------------------

function summary(k, st, extra = {}) {
  return {
    ...deviceState(k, st),
    label: null,
    elder: ref(k),
    tokenHint: DEVICES[k].hint,
    activatedAt: iso('2026-08-17T15:20:00-03:00'),
    createdAt: iso('2026-08-15T10:00:00-03:00'),
    activeOtaJob: null,
    ...extra,
  };
}

const SPARE = {
  id: EXTRA.devSpare,
  serial: 'EW-0004',
  status: 'unassigned',
  testMode: false,
  batteryPct: null,
  charging: null,
  onWrist: null,
  lastSeenAt: null,
  online: false,
  wifiSsid: null,
  rssi: null,
  fwVersion: null,
  fwUpdatedAt: null,
  label: 'Pulseira reserva',
  elder: null,
  tokenHint: 'q7Lx',
  activatedAt: null,
  createdAt: iso('2026-09-24T17:40:00-03:00'),
  activeOtaJob: null,
};

function devicesT1(admin) {
  const list = [
    summary('maria', STATE_T1.maria),
    summary('jose', STATE_T1.jose, {
      activeOtaJob: job({ id: EXTRA.jobJ, deviceId: IDS.devJose, version: '1.0.4', from: '1.0.3', status: 'pending', created: '2026-09-27T15:58:00-03:00' }),
    }),
    summary('helena', STATE_T1.helena),
  ];
  return admin ? [...list, SPARE] : list;
}

function deviceDetail(k, st, end, extra = {}) {
  return {
    ...summary(k, st),
    config: { ...DEFAULT_CONFIG, version: 3, fall: { ...DEFAULT_CONFIG.fall } },
    otaJobs: [],
    batteryHistory: batterySeries(end, k === 'maria' ? mariaBattery : k === 'helena' ? helenaBattery : joseBattery),
    boots: [{ at: iso('2026-09-20T10:13:40-03:00'), reason: 'software', fw: '1.0.3' }],
    stats: { alerts30d: 0, falls30d: 0, sos30d: 0, cancelled30d: 0, falseAlarms30d: 0, medianLatencyMs: null, p95LatencyMs: null },
    detections: [],
    apiBaseUrl: 'https://painel.elderwatch.app',
    ...extra,
  };
}

function mariaDetail(st, end, { withFall = true } = {}) {
  const detections = [
    ...(withFall
      ? [{ alertId: EXTRA.alertMariaFall, at: iso('2026-09-27T14:32:05-03:00'), status: 'closed', outcome: 'helped', impactG: 3.8, freeFallMs: 180, orientationDeg: 72, testMode: false }]
      : []),
    { alertId: EXTRA.alertMariaCancel, at: iso('2026-09-11T16:20:40-03:00'), status: 'cancelled', outcome: null, impactG: 2.9, freeFallMs: 140, orientationDeg: 35, testMode: false },
  ];
  return deviceDetail('maria', st, end, {
    config: { ...DEFAULT_CONFIG, version: 4, telemetryS: 30, fall: { ...DEFAULT_CONFIG.fall } },
    otaJobs: JOBS_MARIA,
    boots: [
      { at: iso('2026-09-25T09:47:30-03:00'), reason: 'software', fw: '1.0.3' },
      { at: iso('2026-09-25T09:46:55-03:00'), reason: 'software', fw: '1.0.90' },
      { at: iso('2026-09-20T10:13:40-03:00'), reason: 'software', fw: '1.0.3' },
    ],
    stats: {
      alerts30d: withFall ? 3 : 2,
      falls30d: withFall ? 2 : 1,
      sos30d: 1,
      cancelled30d: 1,
      falseAlarms30d: 0,
      medianLatencyMs: 820,
      p95LatencyMs: 1410,
    },
    detections,
  });
}

// ---------------------------------------------------------------------------
// Pessoas (detalhe) e contatos
// ---------------------------------------------------------------------------

const ELDER_FULL = {
  maria: {
    phone: '+5534998112040', livingSituation: 'mora sozinha', addressLine: 'Rua Olegário Maciel, 412', district: 'Centro', city: 'Patos de Minas',
    accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418', accessNotesShort: 'Chave com a Dona Célia, casa 418', homeWifiSsid: 'Souza_Casa',
    birthDate: '1948-03-10',
  },
  jose: {
    phone: '+5534997335120', livingSituation: 'mora com a esposa', addressLine: 'Rua Major Gote, 1080', district: 'Centro', city: 'Patos de Minas',
    accessNotes: 'A esposa, Dona Lourdes, fica em casa; portão com interfone', accessNotesShort: 'Dona Lourdes abre o portão', homeWifiSsid: 'Carlos_2G',
    birthDate: '1944-05-02',
  },
  helena: {
    phone: '+5534996527781', livingSituation: 'mora com o neto', addressLine: 'Avenida Getúlio Vargas, 255', district: 'Brasil', city: 'Patos de Minas',
    accessNotes: null, accessNotesShort: null, homeWifiSsid: 'Ferreira_Net',
    birthDate: '1952-07-18',
  },
};

function elderDetail(k, people, viewerIsAdmin, consent = true) {
  const p = people.people.find((x) => x.elder.id === ELDERS[k].id);
  const { id, name, shortName, initials, pronoun, age } = ELDERS[k];
  return {
    serverTime: people.serverTime,
    person: p,
    elder: {
      id, name, shortName, initials, pronoun,
      ...ELDER_FULL[k],
      hrNormalMin: 60, hrNormalMax: 100, spo2NormalMin: 95,
      age,
      consentAt: consent ? iso('2026-08-17T10:00:00-03:00') : null,
      consentBy: consent ? 'Ana Souza (filha)' : null,
      caregiverIds: [IDS.ana, IDS.pedro],
    },
    hr24h: [],
    spo2_24h: [],
    falls: [],
    device: { ...p.device, batteryEmptyAt: null, atHome: true },
    recentAlerts: [],
    canEdit: true,
  };
}

function contacts(k, viewer) {
  const elderId = ELDERS[k].id;
  return [
    {
      id: contactId(k, 'ana'), elderId, userId: IDS.ana, isMe: viewer === 'ana', name: 'Ana Souza', phone: '+5534999011122', relationship: 'filha',
      channels: ['panel', 'push'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true, position: 0,
    },
    {
      id: contactId(k, 'pedro'), elderId, userId: IDS.pedro, isMe: false, name: 'Pedro Souza', phone: '+5534999023344', relationship: 'filho',
      channels: ['push'], delaySeconds: 60, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true, position: 1,
    },
    {
      id: contactId(k, 'lucia'), elderId, userId: null, isMe: false, name: 'Dra. Lúcia Mendes', phone: '+5534999035566', relationship: 'médica',
      channels: ['sms'], delaySeconds: 0, triggerFilter: 'falls_only', scheduleStart: null, scheduleEnd: null, active: true, position: 2,
    },
  ];
}

const USERS_LIST = [
  { id: IDS.ana, name: 'Ana Souza', email: 'ana@elderwatch.app', phone: '+5534999011122', role: 'caregiver', active: true, elderIds: [IDS.maria, IDS.jose, IDS.helena], lastLoginAt: iso('2026-09-27T08:02:00-03:00'), createdAt: iso('2026-08-15T09:30:00-03:00') },
  { id: IDS.pedro, name: 'Pedro Souza', email: 'pedro@elderwatch.app', phone: '+5534999023344', role: 'caregiver', active: true, elderIds: [IDS.maria, IDS.jose, IDS.helena], lastLoginAt: iso('2026-09-26T21:15:00-03:00'), createdAt: iso('2026-08-15T09:35:00-03:00') },
  { id: IDS.equipe, name: 'Equipe ElderWatch', email: 'equipe@elderwatch.app', phone: null, role: 'admin', active: true, elderIds: [], lastLoginAt: iso('2026-09-27T15:58:00-03:00'), createdAt: iso('2026-08-15T09:00:00-03:00') },
  { id: EXTRA.carla, name: 'Carla Nunes', email: 'carla.nunes@exemplo.com', phone: null, role: 'caregiver', active: false, elderIds: [IDS.helena], lastLoginAt: iso('2026-09-02T19:40:00-03:00'), createdAt: iso('2026-08-20T11:00:00-03:00') },
];

// ---------------------------------------------------------------------------
// Sessões
// ---------------------------------------------------------------------------

const meAdmin = (time) => ({
  user: { id: IDS.equipe, name: 'Equipe ElderWatch', email: 'equipe@elderwatch.app', phone: null, role: 'admin', initials: 'EE' },
  timezone: 'America/Sao_Paulo',
  serverTime: iso(time),
  pushPublicKey: 'BOrIpPcDqjjSh6Pd_gzlsBBm6QwfApkZfGh5D0F_xkBTRBuw9ckrgtGGOuRu3RgDnYwm8LmUGzpw6Wv3o3bf5Ws',
});
const meAna = (time) => ({
  user: { id: IDS.ana, name: 'Ana Souza', email: 'ana@elderwatch.app', phone: '+5534999011122', role: 'caregiver', initials: 'AS' },
  timezone: 'America/Sao_Paulo',
  serverTime: iso(time),
  pushPublicKey: 'BOrIpPcDqjjSh6Pd_gzlsBBm6QwfApkZfGh5D0F_xkBTRBuw9ckrgtGGOuRu3RgDnYwm8LmUGzpw6Wv3o3bf5Ws',
});

const VIEWPORT = { width: 1440, height: 900, dpr: 2 };

function base(name, time, path, routes) {
  return { name, time: iso(time), path, viewport: VIEWPORT, routes };
}

function adminRoutesT1() {
  const people = peopleT1();
  return {
    'GET /api/me': meAdmin(T1),
    'GET /api/people': people,
    'GET /api/alerts/active': [],
    'GET /api/devices': devicesT1(true),
    [`GET /api/devices/${IDS.devMaria}`]: mariaDetail(STATE_T1.maria, T1),
    [`GET /api/devices/${IDS.devJose}`]: deviceDetail('jose', STATE_T1.jose, T1, {
      activeOtaJob: devicesT1(true)[1].activeOtaJob,
      otaJobs: [devicesT1(true)[1].activeOtaJob, job({ id: 'e6000000-0000-4000-8000-0000000000a6', deviceId: IDS.devJose, version: '1.0.3', from: '1.0.2', status: 'succeeded', created: '2026-09-20T10:12:00-03:00', finished: '2026-09-20T10:15:20-03:00' })],
      stats: { alerts30d: 3, falls30d: 1, sos30d: 2, cancelled30d: 2, falseAlarms30d: 1, medianLatencyMs: 910, p95LatencyMs: 1630 },
      detections: [{ alertId: 'a3e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e3', at: iso('2026-09-03T11:05:50-03:00'), status: 'cancelled', outcome: null, impactG: 2.7, freeFallMs: 120, orientationDeg: 28, testMode: false }],
    }),
    [`GET /api/devices/${IDS.devHelena}`]: deviceDetail('helena', STATE_T1.helena, T1, {
      stats: { alerts30d: 1, falls30d: 1, sos30d: 0, cancelled30d: 0, falseAlarms30d: 0, medianLatencyMs: 760, p95LatencyMs: 760 },
      detections: [{ alertId: IDS.alertHelenaFall, at: iso('2026-09-15T07:58:10-03:00'), status: 'closed', outcome: 'ok', impactG: 3.3, freeFallMs: 210, orientationDeg: 81, testMode: false }],
      otaJobs: [job({ id: EXTRA.jobH, deviceId: IDS.devHelena, version: '1.0.3', from: '1.0.2', status: 'succeeded', created: '2026-09-20T10:12:00-03:00', finished: '2026-09-20T10:16:02-03:00' })],
    }),
    [`GET /api/devices/${EXTRA.devSpare}`]: {
      ...SPARE,
      config: { ...DEFAULT_CONFIG, fall: { ...DEFAULT_CONFIG.fall } },
      otaJobs: [],
      batteryHistory: [],
      boots: [],
      stats: { alerts30d: 0, falls30d: 0, sos30d: 0, cancelled30d: 0, falseAlarms30d: 0, medianLatencyMs: null, p95LatencyMs: null },
      detections: [],
      apiBaseUrl: 'https://painel.elderwatch.app',
    },
    'GET /api/firmware': RELEASES,
    'GET /api/users': USERS_LIST,
    'GET /api/users/options': [USERS.ana, USERS.pedro],
    [`GET /api/elders/${IDS.maria}`]: elderDetail('maria', people, true),
    [`GET /api/elders/${IDS.jose}`]: elderDetail('jose', people, true),
    [`GET /api/elders/${IDS.helena}`]: elderDetail('helena', people, true),
    [`GET /api/elders/${IDS.maria}/contacts`]: contacts('maria', 'equipe'),
    [`GET /api/elders/${IDS.jose}/contacts`]: contacts('jose', 'equipe'),
    [`GET /api/elders/${IDS.helena}/contacts`]: contacts('helena', 'equipe'),
  };
}

function caregiverRoutesT1() {
  const people = peopleT1();
  return {
    'GET /api/me': meAna(T1),
    'GET /api/people': people,
    'GET /api/alerts/active': [],
    'GET /api/devices': devicesT1(false),
    [`GET /api/devices/${IDS.devMaria}`]: mariaDetail(STATE_T1.maria, T1),
    'GET /api/users/options': [USERS.ana, USERS.pedro],
    [`GET /api/elders/${IDS.maria}`]: elderDetail('maria', people, false),
    [`GET /api/elders/${IDS.jose}`]: elderDetail('jose', people, false),
    [`GET /api/elders/${IDS.helena}`]: elderDetail('helena', people, false, false),
    [`GET /api/elders/${IDS.maria}/contacts`]: contacts('maria', 'ana'),
    [`GET /api/elders/${IDS.jose}/contacts`]: contacts('jose', 'ana'),
    [`GET /api/elders/${IDS.helena}/contacts`]: contacts('helena', 'ana'),
  };
}

function adminRoutesT2() {
  return {
    'GET /api/me': meAdmin(T2),
    'GET /api/people': peopleT2(),
    'GET /api/alerts/active': [mariaOpenAlert()],
    [`GET /api/devices/${IDS.devMaria}`]: mariaDetail(STATE_T2.maria, T2, { withFall: false }),
    [`GET /api/devices/${IDS.devHelena}`]: deviceDetail('helena', STATE_T2.helena, T2, {
      otaJobs: [job({ id: EXTRA.jobH, deviceId: IDS.devHelena, version: '1.0.3', from: '1.0.2', status: 'succeeded', created: '2026-09-20T10:12:00-03:00', finished: '2026-09-20T10:16:02-03:00' })],
    }),
    'GET /api/firmware': RELEASES,
  };
}

const fixtures = [
  base('login-page', T1, '/entrar', {}),
  base('admin-devices', T1, '/pulseiras', adminRoutesT1()),
  base('admin-devices-caregiver', T1, '/pulseiras', caregiverRoutesT1()),
  base('admin-device-maria', T1, `/pulseiras/${IDS.devMaria}`, adminRoutesT1()),
  base('admin-device-maria-caregiver', T1, `/pulseiras/${IDS.devMaria}`, caregiverRoutesT1()),
  base('admin-device-alert', T2, `/pulseiras/${IDS.devMaria}`, adminRoutesT2()),
  base('admin-device-low-battery', T2, `/pulseiras/${IDS.devHelena}`, adminRoutesT2()),
  base('admin-firmware', T1, '/pulseiras/firmware', adminRoutesT1()),
  base('settings-admin', T1, '/ajustes#usuarios', adminRoutesT1()),
  base('settings-caregiver', T1, '/ajustes#perfil', caregiverRoutesT1()),
];

writeFixtures(fixtures);
