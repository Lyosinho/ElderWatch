/**
 * O roteiro dos slides precisa reproduzir exatamente os valores das telas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  alertDetailSchema,
  batteryEstimateText,
  describeContact,
  elderDetailSchema,
  formatAgo,
  formatClock,
  formatDayMonthTime,
  formatDuration,
  formatTime,
  historyResponseSchema,
  overviewResponseSchema,
  readingsResponseSchema,
} from '@elderwatch/shared';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { frozenClock } from '../src/clock.js';
import { loadConfig } from '../src/config.js';
import { silentLogger, type AppContext } from '../src/context.js';
import { openDatabase, type DbHandle } from '../src/db/client.js';
import { EventBus } from '../src/realtime/bus.js';
import { SystemMetrics } from '../src/system/metrics.js';
import { FakePushSender } from '../src/notifications/push.js';
import { FakeSmsSender } from '../src/notifications/sms.js';
import { resetLoginThrottle } from '../src/auth/service.js';
import { resolveSlidesAt, runSeed } from '../src/seed/index.js';
import { demoDeviceToken } from '../src/seed/data.js';
import { login, panel } from './helpers.js';

async function slidesAt(time: string): Promise<{ app: FastifyInstance; handle: DbHandle; at: Date; cookie: string }> {
  resetLoginThrottle();
  const at = resolveSlidesAt(time);
  const config = loadConfig({ DATABASE_URL: 'pglite:memory', NODE_ENV: 'test', JOBS: 'false' });
  const handle = await openDatabase('pglite:memory');
  await handle.migrate();
  const ctx: AppContext = {
    config,
    db: handle.db,
    clock: frozenClock(at),
    bus: new EventBus(),
    log: silentLogger,
    push: new FakePushSender(false, null),
    sms: new FakeSmsSender(),
    metrics: new SystemMetrics(),
    newId: () => randomUUID(),
  };
  await runSeed(ctx, 'slides', at);
  const app = await buildApp(ctx);
  const cookie = await login(app, 'ana@elderwatch.app', 'elderwatch');
  return { app, handle, at, cookie };
}

describe('slide 4 — visão geral às 14:30', () => {
  let s: Awaited<ReturnType<typeof slidesAt>>;
  beforeAll(async () => {
    s = await slidesAt('14:30:00');
  });
  afterAll(async () => {
    await s.app.close();
    await s.handle.close();
  });

  it('mostra as três pessoas com batimentos, oxigenação, bateria e último sinal', async () => {
    const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
    const ago = (iso: string | null | undefined) => formatAgo(s.at.getTime() - Date.parse(iso!));
    expect(ov.people.map((p) => [p.elder.name, p.elder.age, p.elder.livingSituation, p.lastHr?.bpm, p.lastSpo2?.pct, p.device?.batteryPct, ago(p.device?.lastSeenAt), p.state])).toEqual([
      ['Maria Aparecida', 78, 'mora sozinha', 74, 97, 64, 'há 12 s', 'ok'],
      ['José Carlos', 82, 'mora com a esposa', 69, 96, 82, 'há 9 s', 'ok'],
      ['Helena Ferreira', 74, 'mora com o neto', 71, 98, 14, 'há 21 s', 'attention'],
    ]);
    expect(ov.people[2]!.attention).toMatchObject({ kind: 'battery_low', batteryPct: 14 });
    expect(ov.people.every((p) => p.hr6h.length > 20)).toBe(true);
    expect(ov.activeAlerts).toEqual([]);
    expect(ov.lastFall?.elder.name).toBe('Helena Ferreira');
    expect(formatAgo(s.at.getTime() - Date.parse(ov.lastFall!.at))).toBe('há 12 dias');
    expect(ov.lastSyncAt).toBe(new Date('2026-09-27T14:29:51-03:00').toISOString());
  });

  it('tem os 3 registros de hoje e quem recebe os alertas', async () => {
    const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
    expect(ov.today.map((f) => [formatTime(f.at), f.kind, f.elder.shortName])).toEqual([
      ['13:50', 'battery_low', 'Helena'],
      ['10:02', 'alert_cancelled', 'José'],
      ['08:14', 'off_wrist', 'Helena'],
    ]);
    expect(ov.today[0]!.data.batteryPct).toBe(18);
    expect(ov.today[1]!.alert).toMatchObject({ trigger: 'sos', cancelAfterMs: 4000 });
    expect(ov.today[2]!.data.durationMs).toBe(30 * 60_000);
    expect(ov.recipients.map((r) => [r.name, r.isMe, describeContact(r), r.active])).toEqual([
      ['Ana Souza', true, 'Painel e celular, 24 horas', true],
      ['Pedro Souza', false, 'Celular, após 1 min sem resposta', true],
    ]);
  });
});

describe('slides 5 e 9 — alerta chegando às 14:33:02', () => {
  let s: Awaited<ReturnType<typeof slidesAt>>;
  beforeAll(async () => {
    s = await slidesAt('14:33:02');
  });
  afterAll(async () => {
    await s.app.close();
    await s.handle.close();
  });

  it('a visão geral muda para o alerta da Maria', async () => {
    const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
    expect(ov.activeAlerts).toHaveLength(1);
    const a = ov.activeAlerts[0]!;
    expect(a.elder.name).toBe('Maria Aparecida');
    expect(formatClock(s.at.getTime() - Date.parse(a.sentAt!))).toBe('0:42');
    expect(ov.people[0]!.state).toBe('alert');
  });

  it('o detalhe tem os horários, as medidas e quem foi avisado', async () => {
    const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
    const d = alertDetailSchema.parse((await panel(s.app, s.cookie).get(`/api/alerts/${ov.activeAlerts[0]!.id}`)).json());
    const t = (iso: string | null | undefined) => formatTime(iso!, { seconds: true });
    expect(t(d.triggeredAt)).toBe('14:32:05');
    expect(t(d.sentAt)).toBe('14:32:20');
    expect(d.impactG).toBe(3.8);
    expect(d.firstSeen).toMatchObject({ by: { name: 'Ana Souza' } });
    expect(t(d.firstSeen!.at)).toBe('14:32:40');
    expect(d.nextEscalation?.name).toBe('Pedro Souza');
    expect(t(d.nextEscalation!.at)).toBe('14:33:20');
    expect(d.measurements.latestHr?.bpm).toBe(118);
    expect(d.measurements.latestSpo2?.pct).toBe(95);
    expect(d.measurements.hrBefore).toBe(75);
    expect(formatDuration(s.at.getTime() - Date.parse(d.measurements.stillSince!))).toBe('57 s');
    expect(d.elder).toMatchObject({ addressLine: 'Rua Olegário Maciel, 412', district: 'Centro', accessNotes: 'Chave reserva com a vizinha, Dona Célia, casa 418' });
    expect(d.device?.wifiSsid).toBe('Souza_Casa');
    // o SMS está fora do painel por enquanto (D24): o cenário não tem mais contato só por SMS
    expect(d.notifications.some((n) => n.channel === 'sms')).toBe(false);
    const anaPanel = d.notifications.find((n) => n.isMe && n.channel === 'panel')!;
    expect(t(anaPanel.openedAt)).toBe('14:32:40');
    expect(d.readings.at(-1)).toMatchObject({ hr: 118 });
  });

  it('as pulseiras de demonstração aceitam os tokens impressos', async () => {
    const res = await s.app.inject({
      method: 'POST',
      url: '/api/device/v1/telemetry',
      headers: { authorization: `Bearer ${demoDeviceToken('EW-0002')}` },
      payload: {
        fw: '1.0.3', boot: 12, uptime: 100, ts: s.at.getTime(), battery: { pct: 81, mv: 4000, charging: false },
        wifi: { ssid: 'Carlos_2G', rssi: -58 }, onWrist: true, queue: 0, cfg: 1, readings: [],
      },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('slide 6 — detalhe às 14:34:10', () => {
  it('Ana está a caminho, o Pedro não foi chamado e a Maria continua parada', async () => {
    const s = await slidesAt('14:34:10');
    try {
      const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
      const d = alertDetailSchema.parse((await panel(s.app, s.cookie).get(`/api/alerts/${ov.activeAlerts[0]!.id}`)).json());
      expect(formatTime(d.ack!.at, { seconds: true })).toBe('14:33:05');
      expect(d.nextEscalation).toBeNull();
      expect(d.notifications.find((n) => n.name === 'Pedro Souza')!.status).toBe('cancelled');
      expect(d.timeline.map((e) => e.type)).toEqual(['detected', 'sent', 'notified', 'displayed', 'opened', 'on_the_way']);
      expect(d.timeline.find((e) => e.type === 'on_the_way')!.data.cancelledContacts).toEqual([
        expect.objectContaining({ name: 'Pedro Souza' }),
      ]);
      expect(formatDuration(s.at.getTime() - Date.parse(d.triggeredAt))).toBe('2 min 05 s');
      expect(formatDuration(s.at.getTime() - Date.parse(d.measurements.stillSince!))).toBe('2 min 05 s');
      expect(d.measurements.movedAt).toBeNull();
      expect(d.measurements.latestHr?.bpm).toBe(116);
    } finally {
      await s.app.close();
      await s.handle.close();
    }
  });
});

describe('slide 7 — página da Maria às 16:05', () => {
  it('tudo bem, curvas de 24 h com a queda e bateria até amanhã às 19h', async () => {
    const s = await slidesAt('16:05:00');
    try {
      const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
      const maria = ov.people[0]!;
      const d = elderDetailSchema.parse((await panel(s.app, s.cookie).get(`/api/elders/${maria.elder.id}`)).json());
      expect(d.person.state).toBe('ok');
      expect(d.hr24h.at(-1)![1]).toBe(72);
      expect(d.spo2_24h.at(-1)![1]).toBe(97);
      expect(Math.max(...d.hr24h.map((p) => p[1]))).toBeGreaterThanOrEqual(116);
      expect(d.falls.map((f) => formatTime(f.at))).toEqual(['14:32']);
      expect(d.device).toMatchObject({ batteryPct: 61, onWrist: true, wifiSsid: 'Souza_Casa', fwVersion: '1.0.3', atHome: true });
      expect(batteryEstimateText(d.device!.batteryEmptyAt, s.at)).toBe('Dura até amanhã, por volta das 19h');
      expect(formatTime(d.device!.fwUpdatedAt!)).toMatch(/^10:/);
      expect(d.recentAlerts.map((a) => [a.trigger, a.status, a.closed?.outcome ?? null, a.firstSeen?.by.name ?? null, a.responseMs, a.cancelAfterMs])).toEqual([
        ['fall', 'closed', 'helped', 'Ana Souza', 20_000, null],
        ['fall', 'cancelled', null, null, null, 9000],
        ['sos', 'closed', 'helped', 'Pedro Souza', 94_000, null],
      ]);
    } finally {
      await s.app.close();
      await s.handle.close();
    }
  });
});

describe('batimentos por período (RF14) — marcadores de queda', () => {
  it('traz as quedas não canceladas do período pedido', async () => {
    const s = await slidesAt('18:00:00');
    try {
      const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
      const [maria, , helena] = ov.people;
      const read = async (id: string, days: number) =>
        readingsResponseSchema.parse((await panel(s.app, s.cookie).get(`/api/elders/${id}/readings?days=${days}`)).json());
      const day = (iso: string) => formatDayMonthTime(iso);
      // 24 h: a queda das 14:32 de hoje
      expect((await read(maria!.elder.id, 1)).falls.map((f) => day(f.at))).toEqual(['27/09, 14:32']);
      // 30 dias: a de 11/09 foi cancelada na pulseira e não entra
      expect((await read(maria!.elder.id, 30)).falls.map((f) => day(f.at))).toEqual(['27/09, 14:32']);
      // 7 dias da Helena: nenhuma; 30 dias: a de 15/09
      expect((await read(helena!.elder.id, 7)).falls).toEqual([]);
      expect((await read(helena!.elder.id, 30)).falls.map((f) => day(f.at))).toEqual(['15/09, 07:58']);
    } finally {
      await s.app.close();
      await s.handle.close();
    }
  });
});

describe('slide 8 — histórico de setembro', () => {
  it('7 alertas, 3 cancelados, 4 respondidos em 38 s na mediana', async () => {
    const s = await slidesAt('18:00:00');
    try {
      const h = historyResponseSchema.parse((await panel(s.app, s.cookie).get('/api/alerts?period=2026-09')).json());
      expect(h.summary).toEqual({ total: 7, cancelled: 3, responded: 4, medianResponseMs: 38_000 });
      expect(h.rows.map((r) => [formatTime(r.triggeredAt), r.elder.shortName, r.trigger, r.status, r.closed?.outcome ?? null, r.firstSeen?.by.name ?? null, r.responseMs])).toEqual([
        ['14:32', 'Maria', 'fall', 'closed', 'helped', 'Ana Souza', 20_000],
        ['10:02', 'José', 'sos', 'cancelled', null, null, null],
        ['19:47', 'José', 'sos', 'closed', 'false_alarm', 'Ana Souza', 41_000],
        ['07:58', 'Helena', 'fall', 'closed', 'ok', 'Ana Souza', 35_000],
        ['16:20', 'Maria', 'fall', 'cancelled', null, null, null],
        ['02:40', 'Maria', 'sos', 'closed', 'helped', 'Pedro Souza', 94_000],
        ['11:05', 'José', 'fall', 'cancelled', null, null, null],
      ]);
      expect(h.rows.filter((r) => r.status === 'cancelled').map((r) => r.cancelAfterMs)).toEqual([4000, 9000, 6000]);
      const ov = overviewResponseSchema.parse((await panel(s.app, s.cookie).get('/api/overview')).json());
      expect(ov.people.map((p) => p.lastHr?.bpm)).toEqual([74, 69, 71]);
    } finally {
      await s.app.close();
      await s.handle.close();
    }
  });
});
