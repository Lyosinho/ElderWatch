import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { elderDetailSchema } from '@elderwatch/shared';
import { loadConfig } from '../src/config.js';
import { alerts, auditLogs, deviceHeartbeats, devices, pushSubscriptions, readings } from '../src/db/schema.js';
import { createConsoleSmsSender } from '../src/notifications/sms.js';
import { retentionTick } from '../src/modules/privacy/retention.js';
import { PASSWORD, alertEv, basicWorld, deviceClient, makeEnv, panel, subscribePush, type TestEnv } from './helpers.js';

let env: TestEnv;
let w: Awaited<ReturnType<typeof basicWorld>>;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T18:00:00' });
  w = await basicWorld(env);
});
afterEach(() => env.close());

const DAY_MS = 86_400_000;
const reading = (ts: number) => ({ ts, hr: 72, spo2: 97, mode: 'routine' as const });
const fall = async (msAgo: number) =>
  (await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: env.clock.nowMs() - msAgo })])).json().results[0].alertId as string;

describe('consentimento com efeito (LGPD, art. 8 §5)', () => {
  it('pulseira vinculada e inativa não grava leituras', async () => {
    await env.ctx.db.update(devices).set({ status: 'inactive' }).where(eq(devices.id, w.device.id));
    const now = env.clock.nowMs();
    const res = await deviceClient(env.app, w.token).telemetry({ ts: now, readings: [reading(now - 1000)] });
    expect(res.statusCode).toBe(200);
    expect(await env.ctx.db.select().from(readings)).toHaveLength(0);
  });

  it('revogar zera o consentimento, pausa a pulseira e para a coleta', async () => {
    const res = await panel(env.app, w.anaCookie).del(`/api/elders/${w.maria.id}/consent`);
    expect(res.statusCode).toBe(200);
    expect(elderDetailSchema.parse(res.json()).elder.consentAt).toBeNull();
    const [d] = await env.ctx.db.select().from(devices).where(eq(devices.id, w.device.id));
    expect(d!.status).toBe('inactive');
    const [log] = await env.ctx.db.select().from(auditLogs).where(eq(auditLogs.action, 'consent_revoked'));
    expect(log).toMatchObject({ entityId: w.maria.id, data: {} });

    const now = env.clock.nowMs();
    const dc = deviceClient(env.app, w.token);
    await dc.telemetry({ ts: now, readings: [reading(now - 1000)] });
    expect(await env.ctx.db.select().from(readings)).toHaveLength(0);
    const ev = await dc.events([alertEv({ triggeredAt: now - 20_000 })]);
    expect(ev.json().results[0]).toMatchObject({ status: 'ignored', reason: 'device_inactive' });
    const activate = await panel(env.app, w.adminCookie).patch(`/api/devices/${w.device.id}`, { status: 'active' });
    expect(activate.statusCode).toBe(409);
  });
});

describe('retenção de 12 meses (LGPD, art. 15)', () => {
  it('apaga alertas encerrados e auditoria antigos; alerta aberto fica', async () => {
    const closedId = await fall(120_000);
    await panel(env.app, w.anaCookie).post(`/api/alerts/${closedId}/close`, { outcome: 'false_alarm' });
    const openId = await fall(20_000);
    const longAgo = new Date(env.clock.nowMs() - 400 * DAY_MS);
    await env.ctx.db.update(alerts).set({ closedAt: longAgo }).where(eq(alerts.id, closedId));
    await env.ctx.db.insert(auditLogs).values({ at: longAgo, userId: null, action: 'login_failed', data: {} });
    const res = await retentionTick(env.ctx);
    expect(res).toMatchObject({ alerts: 1, auditLogs: 1 });
    expect((await env.ctx.db.select({ id: alerts.id }).from(alerts)).map((a) => a.id)).toEqual([openId]);
    expect((await env.ctx.db.select().from(auditLogs)).length).toBeGreaterThan(0);
  });
});

describe('pulseira passada para outra pessoa', () => {
  it('não leva a rede da casa, o "no pulso" nem o histórico técnico', async () => {
    await deviceClient(env.app, w.token).telemetry({ ts: env.clock.nowMs() });
    expect(await env.ctx.db.select().from(deviceHeartbeats)).not.toHaveLength(0);
    const res = await panel(env.app, w.adminCookie).patch(`/api/devices/${w.device.id}`, { elderId: null });
    expect(res.statusCode).toBe(200);
    const [d] = await env.ctx.db.select().from(devices).where(eq(devices.id, w.device.id));
    expect(d).toMatchObject({ elderId: null, wifiSsid: null, onWrist: null });
    expect(await env.ctx.db.select().from(deviceHeartbeats)).toHaveLength(0);
  });
});

describe('push só para os serviços dos navegadores', () => {
  it('recusa endereço fora da lista e guarda no máximo 5 aparelhos por conta', async () => {
    const p = panel(env.app, w.anaCookie);
    const keys = { p256dh: 'BOrdk'.padEnd(87, 'x'), auth: 'auth-key-123456' };
    for (const endpoint of ['https://push.example/ana', 'http://fcm.googleapis.com/fcm/send/x', 'https://fcm.googleapis.com.evil.example/x']) {
      expect((await p.post('/api/push/subscriptions', { endpoint, keys })).statusCode).toBe(400);
    }
    for (let i = 0; i < 7; i += 1) {
      env.clock.set(new Date(env.clock.nowMs() + 1000));
      await subscribePush(env.app, w.anaCookie, `https://fcm.googleapis.com/fcm/send/ana-${i}`);
    }
    const subs = await env.ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, w.ana.id));
    expect(subs.map((s) => s.endpoint).sort()).toEqual([2, 3, 4, 5, 6].map((i) => `https://fcm.googleapis.com/fcm/send/ana-${i}`));
  });
});

describe('SMS de teste em produção', () => {
  it('fica como não enviado e o log não tem o texto nem o número inteiro', async () => {
    const logs: unknown[] = [];
    const keep = (o: unknown) => void logs.push(o);
    const sms = createConsoleSmsSender({ info: keep, warn: keep, error: keep, debug: keep }, { simulateDelivery: false });
    const res = await sms.send('+5534999035566', 'Maria pode ter caído. Rua das Flores, 10. Chave com a vizinha.');
    expect(res).toMatchObject({ ok: true, skipped: true });
    const text = JSON.stringify(logs);
    expect(text).not.toContain('Maria');
    expect(text).not.toContain('999035566');
    expect(text).toContain('5566');
  });
});

describe('bloqueio de login por e-mail e IP', () => {
  it('erros vindos de um IP não travam a conta para outro IP', async () => {
    const attempt = (ip: string, password: string) =>
      env.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        headers: { 'x-requested-with': 'elderwatch' },
        payload: { email: 'ana@teste.app', password },
      });
    for (let i = 0; i < 8; i += 1) expect((await attempt('203.0.113.7', 'errada')).statusCode).toBe(401);
    expect((await attempt('203.0.113.7', PASSWORD)).statusCode).toBe(429);
    expect((await attempt('198.51.100.9', PASSWORD)).statusCode).toBe(200);
  });
});

describe('CSV do histórico', () => {
  it('não deixa uma observação virar fórmula na planilha', async () => {
    const id = await fall(60_000);
    const p = panel(env.app, w.anaCookie);
    await p.post(`/api/alerts/${id}/close`, { outcome: 'false_alarm', note: '=HIPERLINK("https://x.example";"abrir")' });
    const csv = (await p.get('/api/alerts/export.csv?period=2026-09')).body;
    expect(csv).toContain(`"'=HIPERLINK(""https://x.example"";""abrir"")"`);
  });
});

describe('TRUST_PROXY', () => {
  it('aceita a lista de endereços do proxy, além de sim e não', () => {
    const base = { DATABASE_URL: 'pglite:memory', NODE_ENV: 'test' };
    expect(loadConfig({ ...base, TRUST_PROXY: '127.0.0.1' }).TRUST_PROXY).toBe('127.0.0.1');
    expect(loadConfig({ ...base, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
    expect(loadConfig(base).TRUST_PROXY).toBe(false);
  });
});
