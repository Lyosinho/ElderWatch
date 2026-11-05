// Gera os fixtures da API usados nos testes de fidelidade visual do painel
// (apps/web/e2e/fixtures/*.json) a partir de docs/CENARIO_SLIDES.md e de
// tools/pixel/data/slides-series.json. Rode: node tools/pixel/scripts/web-build-fixtures.mjs
//
// Formato de cada arquivo: { name, time, path, viewport, routes: { "GET /api/...": corpo } }.
// Os corpos seguem os esquemas de packages/shared/src/api.ts (validados por
// apps/web/e2e/fixtures/fixtures.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '..', '..', '..');
export const outDir = path.join(root, 'apps', 'web', 'e2e', 'fixtures');
export const series = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'pixel', 'data', 'slides-series.json'), 'utf8'));

// ---------------------------------------------------------------------------
// Identificadores fixos (UUID v4 válidos) — os mesmos do seed do backend, quando possível.
// ---------------------------------------------------------------------------
export const IDS = {
  ana: '7a1c3e52-3f4b-4c6e-9a1d-2b5f8e9c0a11',
  pedro: '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22',
  equipe: '9c3e5a74-5b6d-4e8a-9c3f-4d7b0a1e2c33',
  maria: '1f0e2d3c-4b5a-4968-8776-655443322111',
  jose: '2a1b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c22',
  helena: '3b2c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d33',
  devMaria: 'd1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01',
  devJose: 'd2b3c4d5-e6f7-4a81-9b2c-3d4e5f6a7b02',
  devHelena: 'd3c4d5e6-f7a8-4b92-ac3d-4e5f6a7b8c03',
  alertJoseSos: 'a7e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e7',
  alertHelenaFall: 'a4e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e4',
};
export const contactId = (elder, who) => {
  const e = { maria: '1', jose: '2', helena: '3' }[elder];
  const w = { ana: '1', pedro: '2', lucia: '3' }[who];
  return `c${e}${w}00000-0000-4000-8000-0000000000${e}${w}`;
};

export const iso = (s) => new Date(s).toISOString();
export const ms = (s) => Date.parse(s);

export const ELDERS = {
  maria: { id: IDS.maria, name: 'Maria Aparecida', shortName: 'Maria', initials: 'MA', pronoun: 'ela', age: 78, livingSituation: 'mora sozinha' },
  jose: { id: IDS.jose, name: 'José Carlos', shortName: 'José', initials: 'JC', pronoun: 'ele', age: 82, livingSituation: 'mora com a esposa' },
  helena: { id: IDS.helena, name: 'Helena Ferreira', shortName: 'Helena', initials: 'HF', pronoun: 'ela', age: 74, livingSituation: 'mora com o neto' },
};
export const ref = (k) => {
  const { id, name, shortName, initials, pronoun } = ELDERS[k];
  return { id, name, shortName, initials, pronoun };
};
export const USERS = {
  ana: { id: IDS.ana, name: 'Ana Souza', initials: 'AS' },
  pedro: { id: IDS.pedro, name: 'Pedro Souza', initials: 'PS' },
};

export function device(k, { battery, lastSeen }) {
  const map = {
    maria: { id: IDS.devMaria, serial: 'EW-0001', wifi: 'Souza_Casa' },
    jose: { id: IDS.devJose, serial: 'EW-0002', wifi: 'Carlos_2G' },
    helena: { id: IDS.devHelena, serial: 'EW-0003', wifi: 'Ferreira_Net' },
  }[k];
  return {
    id: map.id,
    serial: map.serial,
    status: 'active',
    testMode: false,
    batteryPct: battery,
    charging: false,
    onWrist: true,
    lastSeenAt: iso(lastSeen),
    online: true,
    wifiSsid: map.wifi,
    rssi: -58,
    fwVersion: '1.0.3',
    fwUpdatedAt: iso('2026-09-20T15:10:00-03:00'),
  };
}

export function alertSummary(o) {
  return {
    id: o.id,
    elder: ref(o.elder),
    deviceId: device(o.elder, { battery: 0, lastSeen: o.triggeredAt }).id,
    trigger: o.trigger,
    status: o.status,
    testMode: false,
    triggeredAt: iso(o.triggeredAt),
    sentAt: o.sentAt ? iso(o.sentAt) : null,
    receivedAt: iso(o.receivedAt ?? o.sentAt ?? o.cancelledAt),
    cancelledAt: o.cancelledAt ? iso(o.cancelledAt) : null,
    cancelAfterMs: o.cancelledAt ? ms(o.cancelledAt) - ms(o.triggeredAt) : null,
    impactG: o.impactG ?? null,
    firstSeen: o.firstSeen ? { by: USERS[o.firstSeen.by], at: iso(o.firstSeen.at) } : null,
    ack: o.ack ? { by: USERS[o.ack.by], at: iso(o.ack.at) } : null,
    closed: o.closed
      ? { by: USERS[o.closed.by], at: iso(o.closed.at), outcome: o.closed.outcome, note: o.closed.note ?? null }
      : null,
    responseMs: o.firstSeen && o.sentAt ? ms(o.firstSeen.at) - ms(o.sentAt) : null,
  };
}

export const me = (time) => ({
  user: { id: IDS.ana, name: 'Ana Souza', email: 'ana@elderwatch.app', phone: '+5534999011122', role: 'caregiver', initials: 'AS' },
  timezone: 'America/Sao_Paulo',
  serverTime: iso(time),
  pushPublicKey: null,
});

export const recipients = () => {
  const elderIds = [IDS.maria, IDS.jose, IDS.helena];
  return [
    {
      key: `user:${IDS.ana}`, name: 'Ana Souza', isMe: true, userId: IDS.ana, phone: '+5534999011122', relationship: 'filha',
      channels: ['panel', 'push'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true,
      contactIds: ['maria', 'jose', 'helena'].map((e) => contactId(e, 'ana')), elderIds,
    },
    {
      key: `user:${IDS.pedro}`, name: 'Pedro Souza', isMe: false, userId: IDS.pedro, phone: '+5534999023344', relationship: 'filho',
      channels: ['push'], delaySeconds: 60, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true,
      contactIds: ['maria', 'jose', 'helena'].map((e) => contactId(e, 'pedro')), elderIds,
    },
    {
      key: 'phone:+5534999035566', name: 'Dra. Lúcia Mendes', isMe: false, userId: null, phone: '+5534999035566', relationship: 'médica',
      channels: ['sms'], delaySeconds: 0, triggerFilter: 'falls_only', scheduleStart: null, scheduleEnd: null, active: true,
      contactIds: ['maria', 'jose', 'helena'].map((e) => contactId(e, 'lucia')), elderIds,
    },
  ];
};

// ---------------------------------------------------------------------------
// Slide 4 — visão geral calma, 27/09 14:30:00
// ---------------------------------------------------------------------------
export function slide04() {
  const time = '2026-09-27T14:30:00-03:00';
  const spark = series.fixtures.overviewSparklines;
  const hr6h = (k) => spark[k].map(([t, v]) => [ms(t), v]);
  const people = [
    {
      elder: { ...ELDERS.maria },
      state: 'ok', attention: null, activeAlert: null,
      lastHr: { bpm: 74, at: iso('2026-09-27T14:25:00-03:00') },
      lastSpo2: { pct: 97, at: iso('2026-09-27T14:25:00-03:00') },
      device: device('maria', { battery: 64, lastSeen: '2026-09-27T14:29:48-03:00' }),
      hr6h: hr6h('maria'),
    },
    {
      elder: { ...ELDERS.jose },
      state: 'ok', attention: null, activeAlert: null,
      lastHr: { bpm: 69, at: iso('2026-09-27T14:25:00-03:00') },
      lastSpo2: { pct: 96, at: iso('2026-09-27T14:25:00-03:00') },
      device: device('jose', { battery: 82, lastSeen: '2026-09-27T14:29:51-03:00' }),
      hr6h: hr6h('jose'),
    },
    {
      elder: { ...ELDERS.helena },
      state: 'attention',
      attention: { kind: 'battery_low', since: iso('2026-09-27T13:50:00-03:00'), batteryPct: 14 },
      activeAlert: null,
      lastHr: { bpm: 71, at: iso('2026-09-27T14:25:00-03:00') },
      lastSpo2: { pct: 98, at: iso('2026-09-27T14:25:00-03:00') },
      device: device('helena', { battery: 14, lastSeen: '2026-09-27T14:29:39-03:00' }),
      hr6h: hr6h('helena'),
    },
  ];
  const joseSos = alertSummary({
    id: IDS.alertJoseSos, elder: 'jose', trigger: 'sos', status: 'cancelled',
    triggeredAt: '2026-09-27T10:02:12-03:00', cancelledAt: '2026-09-27T10:02:16-03:00', receivedAt: '2026-09-27T10:02:17-03:00',
  });
  const overview = {
    serverTime: iso(time),
    people,
    activeAlerts: [],
    today: [
      { id: 'n-helena-battery-0927', at: iso('2026-09-27T13:50:00-03:00'), elder: ref('helena'), kind: 'battery_low', endedAt: null, alert: null, data: { batteryPct: 18 } },
      { id: `a-${IDS.alertJoseSos}`, at: iso('2026-09-27T10:02:12-03:00'), elder: ref('jose'), kind: 'alert_cancelled', endedAt: null, alert: joseSos, data: {} },
      { id: 'n-helena-offwrist-0927', at: iso('2026-09-27T08:14:00-03:00'), elder: ref('helena'), kind: 'off_wrist', endedAt: iso('2026-09-27T08:44:00-03:00'), alert: null, data: {} },
    ],
    recipients: recipients(),
    lastFall: { elder: ref('helena'), at: iso('2026-09-15T07:58:10-03:00') },
    lastSyncAt: iso('2026-09-27T14:29:51-03:00'),
  };
  const peopleResp = { serverTime: iso(time), people: people.map(({ hr6h: _omit, ...p }) => p) };
  return {
    name: 'slide-04-overview',
    reference: '01-visao-geral.png',
    time: iso(time),
    path: '/',
    viewport: { width: 1440, height: 900, dpr: 2 },
    routes: {
      'GET /api/me': me(time),
      'GET /api/people': peopleResp,
      'GET /api/overview': overview,
      'GET /api/alerts/active': [],
      'GET /api/users/options': [USERS.ana, USERS.pedro],
    },
  };
}

/** Grava fixtures em apps/web/e2e/fixtures/<name>.json. Usado também pelos geradores web-build-fixtures-*.mjs. */
export function writeFixtures(fixtures) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const fx of fixtures) {
    const file = path.join(outDir, `${fx.name}.json`);
    fs.writeFileSync(file, JSON.stringify(fx, null, 1) + '\n');
    console.log('fixture:', path.relative(root, file));
  }
}

// Executado diretamente: gera os fixtures desta tela. Ao ser importado, só expõe os auxiliares.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFixtures([slide04()]);
}
