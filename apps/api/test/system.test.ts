import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eventsResponseSchema, LatencyMetric, SystemJob, systemHealthSchema } from '@elderwatch/shared';
import { HttpGroup, SystemMetrics, httpGroupOf } from '../src/system/metrics.js';
import { T, alertEv, basicWorld, deviceClient, makeEnv, panel, subscribePush, type TestEnv } from './helpers.js';

let env: TestEnv;
let w: Awaited<ReturnType<typeof basicWorld>>;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T14:32:20' });
  w = await basicWorld(env);
  await subscribePush(env.app, w.anaCookie, 'https://fcm.googleapis.com/fcm/send/ana');
});
afterEach(() => env.close());

async function health() {
  const res = await panel(env.app, w.adminCookie).get('/api/admin/system');
  expect(res.statusCode).toBe(200);
  return systemHealthSchema.parse(res.json());
}

describe('saúde do sistema (GET /api/admin/system)', () => {
  it('é só da administração', async () => {
    const res = await panel(env.app, w.anaCookie).get('/api/admin/system');
    expect(res.statusCode).toBe(403);
  });

  it('mede o caminho do alerta, a fila e as pulseiras', async () => {
    const triggeredAt = T('2026-09-27T14:32:05').getTime();
    env.clock.set(new Date(triggeredAt + 15_400));
    await deviceClient(env.app, w.token).telemetry({ ts: triggeredAt + 15_000 });
    const ev = alertEv({ triggeredAt });
    const res = await deviceClient(env.app, w.token).events([ev]);
    const alertId = eventsResponseSchema.parse(res.json()).results[0]!.alertId!;
    // o app Android avisa que o alarme tocou 2 s depois
    env.clock.set(new Date(triggeredAt + 17_400));
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/displayed`)).statusCode).toBe(204);
    // a pulseira reenvia o mesmo evento (resposta perdida): a chave de idempotência descarta
    await deviceClient(env.app, w.token).events([ev]);

    const h = await health();
    expect(h.latency[LatencyMetric.DeviceToServer]).toEqual({ n: 1, p50Ms: 400, p95Ms: 400, p99Ms: 400 });
    expect(h.latency[LatencyMetric.ServerToNotice]).toMatchObject({ n: 1, p50Ms: 0 });
    expect(h.latency[LatencyMetric.FallToPhone]).toMatchObject({ n: 1, p95Ms: 2400 });
    // Pedro entra 60 s depois e a Dra. Lúcia recebe SMS: escalonamentos agendados
    expect(h.queue.upcoming).toBeGreaterThan(0);
    expect(h.queue.due).toBe(0);
    expect(h.queue.last24h.sent).toBeGreaterThan(0);
    expect(h.devices).toEqual({ active: 1, online: 1, duplicatesIgnored: 1 });
    expect(h.latency[LatencyMetric.ApiDevice].n).toBe(3);
    expect(h.database.ok).toBe(true);
    expect(h.instance.leader).toBe(true);
  });

  it('mostra a fila atrasada quando o despachante não roda', async () => {
    const triggeredAt = T('2026-09-27T14:32:05').getTime();
    env.clock.set(new Date(triggeredAt + 15_400));
    await deviceClient(env.app, w.token).events([alertEv({ triggeredAt })]);
    env.clock.set(new Date(triggeredAt + 15_400 + 90_000));
    const h = await health();
    expect(h.queue.due).toBeGreaterThan(0);
    expect(h.queue.oldestDueS).toBe(30);
  });
});

describe('backup na saúde do sistema', () => {
  it('lê o estado gravado pelos scripts da VM e ignora arquivo ausente ou inválido', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-backup-'));
    env.ctx.config.BACKUP_STATUS_DIR = dir;
    expect((await health()).backup).toEqual({ lastAt: null, sizeMb: null, offsite: null, restoreTestAt: null, restoreOk: null });

    fs.writeFileSync(path.join(dir, 'backup-status.json'), JSON.stringify({ lastAt: '2026-11-23T03:30:09Z', sizeBytes: 8_970_623, uploaded: true }));
    fs.writeFileSync(path.join(dir, 'restore-status.json'), '{ quebrado');
    expect((await health()).backup).toEqual({
      lastAt: '2026-11-23T03:30:09Z',
      sizeMb: 8.6,
      offsite: true,
      restoreTestAt: null,
      restoreOk: null,
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('medidas da instância', () => {
  it('calcula os percentis das requisições na janela de 15 min', () => {
    const m = new SystemMetrics();
    const now = Date.now();
    for (let i = 1; i <= 100; i += 1) m.recordHttp(HttpGroup.Panel, i, 200, now);
    m.recordHttp(HttpGroup.Panel, 9_999, 500, now - 16 * 60_000);
    m.recordHttp(HttpGroup.Panel, 50, 503, now);
    const s = m.httpStats(HttpGroup.Panel, now);
    expect(s.n).toBe(101);
    expect(s.p50Ms).toBe(50);
    expect(s.p99Ms).toBe(99);
    expect(s.errors).toBe(1);
  });

  it('registra as tarefas periódicas e o último erro', () => {
    const m = new SystemMetrics();
    m.registerJob(SystemJob.Offline, 30_000);
    m.registerJob(SystemJob.Escalation, 1000);
    m.recordJob(SystemJob.Escalation, new Date(0), 3.4, null);
    m.recordJob(SystemJob.Offline, new Date(0), 12, new Error('banco fora'));
    expect(m.jobList().map((j) => [j.name, j.everyS, j.runs, j.lastError])).toEqual([
      [SystemJob.Escalation, 1, 1, null],
      [SystemJob.Offline, 30, 1, 'banco fora'],
    ]);
  });

  it('deixa de fora o tempo real e a própria tela', () => {
    expect(httpGroupOf('/api/device/v1/telemetry')).toBe(HttpGroup.Device);
    expect(httpGroupOf('/api/alerts/:id')).toBe(HttpGroup.Panel);
    expect(httpGroupOf('/api/stream')).toBeNull();
    expect(httpGroupOf('/api/admin/system')).toBeNull();
    expect(httpGroupOf('/assets/index.js')).toBeNull();
    expect(httpGroupOf(undefined)).toBeNull();
  });
});
