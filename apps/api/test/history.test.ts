import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { elderDetailSchema, historyResponseSchema, overviewResponseSchema, readingsResponseSchema } from '@elderwatch/shared';
import { deviceHeartbeats, readings } from '../src/db/schema.js';
import { retentionTick } from '../src/modules/privacy/retention.js';
import { T, alertEv, basicWorld, deviceClient, hexId, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
let w: Awaited<ReturnType<typeof basicWorld>>;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T18:00:00' });
  w = await basicWorld(env);
});
afterEach(() => env.close());

async function makeAlerts() {
  const dc = deviceClient(env.app, w.token);
  const p = panel(env.app, w.anaCookie);
  const fullAlert = async (local: string, trigger: 'fall' | 'sos', responseS: number, outcome: 'ok' | 'helped' | 'false_alarm') => {
    const t = T(local).getTime();
    env.clock.set(new Date(t + 15_400));
    const id = (await dc.events([alertEv({ triggeredAt: t, trigger })])).json().results[0].alertId;
    // o tempo de resposta conta a partir do registro no servidor (D04)
    env.clock.set(new Date(t + 15_400 + responseS * 1000));
    await p.post(`/api/alerts/${id}/seen`);
    env.clock.set(new Date(t + 15_000 + responseS * 1000 + 60_000));
    await p.post(`/api/alerts/${id}/close`, { outcome, note: 'ok' });
    return id;
  };
  const cancelled = async (local: string, trigger: 'fall' | 'sos', afterMs: number) => {
    const t = T(local).getTime();
    env.clock.set(new Date(t + afterMs + 500));
    await dc.events([{ id: hexId(), type: 'alert_cancelled', trigger, triggeredAt: t, cancelledAt: t + afterMs, fw: '1.0.3' }]);
  };
  await cancelled('2026-09-03T11:05:50', 'fall', 6000);
  await fullAlert('2026-09-06T02:40:15', 'sos', 94, 'helped');
  await cancelled('2026-09-11T16:20:40', 'fall', 9000);
  await fullAlert('2026-09-15T07:58:10', 'fall', 35, 'ok');
  await fullAlert('2026-09-22T19:47:30', 'sos', 41, 'false_alarm');
  await cancelled('2026-09-27T10:02:12', 'sos', 4000);
  await fullAlert('2026-09-27T14:32:05', 'fall', 20, 'helped');
  await fullAlert('2026-08-30T10:00:00', 'fall', 10, 'ok'); // mês anterior
  env.clock.set(T('2026-09-27T18:00:00'));
}

describe('histórico de alertas (RF13, slide 8)', () => {
  it('resume o mês como no slide: 7 alertas, 3 cancelados, mediana de 38 s', async () => {
    await makeAlerts();
    const res = await panel(env.app, w.anaCookie).get('/api/alerts?period=2026-09');
    const h = historyResponseSchema.parse(res.json());
    expect(h.summary).toEqual({ total: 7, cancelled: 3, responded: 4, medianResponseMs: 38_000 });
    expect(h.rows.map((r) => r.triggeredAt)).toEqual(
      ['2026-09-27T14:32:05', '2026-09-27T10:02:12', '2026-09-22T19:47:30', '2026-09-15T07:58:10', '2026-09-11T16:20:40', '2026-09-06T02:40:15', '2026-09-03T11:05:50'].map(
        (x) => T(x).toISOString(),
      ),
    );
    expect(h.range).toEqual({ from: T('2026-09-01T00:00:00').toISOString(), to: T('2026-10-01T00:00:00').toISOString() });
    expect(h.people.map((p) => p.name)).toEqual(['Maria Aparecida']);
  });

  it('filtra por tipo, pessoa e últimos 7 dias; o mês atual é o padrão', async () => {
    await makeAlerts();
    const p = panel(env.app, w.anaCookie);
    expect(historyResponseSchema.parse((await p.get('/api/alerts?period=2026-09&trigger=sos')).json()).rows).toHaveLength(3);
    expect(historyResponseSchema.parse((await p.get(`/api/alerts?period=2026-09&elderId=${w.maria.id}`)).json()).summary.total).toBe(7);
    const last7 = historyResponseSchema.parse((await p.get('/api/alerts?period=last7')).json());
    expect(last7.summary.total).toBe(3);
    expect(historyResponseSchema.parse((await p.get('/api/alerts')).json()).period).toBe('2026-09');
    expect((await p.get('/api/alerts?period=2026-13')).statusCode).toBe(400);
  });

  it('gera o PDF e o CSV do período', async () => {
    await makeAlerts();
    const p = panel(env.app, w.anaCookie);
    const pdf = await p.get('/api/alerts/report.pdf?period=2026-09');
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.rawPayload.length).toBeGreaterThan(5000);
    const csv = await p.get('/api/alerts/export.csv?period=2026-09');
    expect(csv.headers['content-type']).toContain('text/csv');
    const text = csv.body;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.trim().split('\r\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('latencia_pulseira_servidor_ms');
    expect(lines[1]).toContain('2026-09-27 14:32:05.000');
  });
});

describe('card "Hoje" da visão geral', () => {
  it('traz só os mais recentes, com o total do dia', async () => {
    await makeAlerts();
    const p = panel(env.app, w.anaCookie);
    const all = overviewResponseSchema.parse((await p.get('/api/overview?todayLimit=500')).json());
    const one = overviewResponseSchema.parse((await p.get('/api/overview?todayLimit=1')).json());
    expect(all.today.length).toBe(all.todayTotal);
    expect(all.todayTotal).toBeGreaterThan(1);
    expect(one.today).toEqual(all.today.slice(0, 1));
    expect(one.todayTotal).toBe(all.todayTotal);
    expect((await p.get('/api/overview?todayLimit=0')).statusCode).toBe(400);
  });
});

describe('leituras por período (RF14) e retenção (RN07)', () => {
  it('agrega por intervalo e apaga leituras com mais de 90 dias', async () => {
    const rows = [];
    for (let d = 0; d < 100; d++) {
      for (const h of [8, 14, 20]) {
        rows.push({ elderId: w.maria.id, deviceId: w.device.id, measuredAt: new Date(T('2026-09-27T00:00:00').getTime() - d * 86_400_000 + h * 3_600_000), hr: 70 + (d % 5), spo2: 97, mode: 'routine' as const });
      }
    }
    await env.ctx.db.insert(readings).values(rows.filter((r) => r.measuredAt <= env.clock.now()));
    await env.ctx.db.insert(deviceHeartbeats).values([
      { deviceId: w.device.id, receivedAt: new Date(env.clock.nowMs() - 40 * 86_400_000), batteryPct: 50 },
      { deviceId: w.device.id, receivedAt: new Date(env.clock.nowMs() - 2 * 86_400_000), batteryPct: 60 },
    ]);
    const p = panel(env.app, w.anaCookie);
    const r7 = readingsResponseSchema.parse((await p.get(`/api/elders/${w.maria.id}/readings?days=7`)).json());
    expect(r7.bucketMinutes).toBe(60);
    expect(r7.stats.count).toBe(21);
    expect(r7.stats.hrMin).toBe(70);
    const bad = await p.get(`/api/elders/${w.maria.id}/readings?days=3`);
    expect(bad.statusCode).toBe(400);
    const res = await retentionTick(env.ctx);
    expect(res.readings).toBeGreaterThan(0);
    expect(res.heartbeats).toBe(1);
    const left = await env.ctx.db.select().from(readings);
    const oldest = Math.min(...left.map((r) => r.measuredAt.getTime()));
    expect(env.clock.nowMs() - oldest).toBeLessThanOrEqual(90 * 86_400_000);
    const r90 = readingsResponseSchema.parse((await p.get(`/api/elders/${w.maria.id}/readings?days=90`)).json());
    expect(r90.bucketMinutes).toBe(720);
  });

  it('página da pessoa traz curvas, quedas e alertas recentes', async () => {
    await makeAlerts();
    const d = elderDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/elders/${w.maria.id}`)).json());
    expect(d.falls.map((f) => f.at)).toEqual([T('2026-09-27T14:32:05').toISOString()]);
    expect(d.recentAlerts).toHaveLength(3);
    expect(d.canEdit).toBe(true);
    expect(d.elder).toMatchObject({ age: 78, consentBy: 'Responsável' });
  });
});
