import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deviceDetailSchema, deviceSummarySchema, deviceTokenResponseSchema, telemetryResponseSchema } from '@elderwatch/shared';
import { eq } from 'drizzle-orm';
import { deviceHeartbeats, devices, readings } from '../src/db/schema.js';
import { T, addContact, addDevice, addElder, addUser, deviceClient, login, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(() => env.close());

async function admin() {
  await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
  return panel(env.app, await login(env.app, 'equipe@teste.app'));
}

describe('autenticação da pulseira (D11)', () => {
  it('recusa token ausente, malformado ou errado', async () => {
    await addDevice(env.ctx, { serial: 'EW-0001' });
    const body = { events: [{ id: 'x' }] };
    expect((await env.app.inject({ method: 'POST', url: '/api/device/v1/events', payload: body })).json()).toEqual({ error: 'invalid_token' });
    const wrong = await env.app.inject({
      method: 'POST',
      url: '/api/device/v1/events',
      headers: { authorization: `Bearer ewd.EW-0001.${'a'.repeat(43)}` },
      payload: body,
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ error: 'invalid_token' });
  });

  it('a API da pulseira não usa cookie nem CSRF e responde erros no formato do protocolo', async () => {
    const { token } = await addDevice(env.ctx, { serial: 'EW-0001' });
    const bad = await env.app.inject({ method: 'POST', url: '/api/device/v1/telemetry', headers: { authorization: `Bearer ${token}` }, payload: { fw: 'x' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'bad_request' });
  });
});

describe('telemetria (RF06, RF20)', () => {
  it('atualiza o estado, grava leituras e devolve a configuração quando muda', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    await addContact(env.ctx, maria.id, { name: 'Ana', userId: ana.id });
    const { device, token } = await addDevice(env.ctx, { serial: 'EW-0001', elderId: maria.id });
    env.clock.set(T('2026-09-27T14:29:48'));
    const res = await deviceClient(env.app, token).telemetry({
      ts: T('2026-09-27T14:29:48').getTime(),
      battery: { pct: 64, mv: 3876, charging: false },
      wifi: { ssid: 'Souza_Casa', rssi: -58 },
      cfg: 0,
      readings: [
        { ts: T('2026-09-27T14:25:00').getTime(), hr: 74, spo2: 97, q: 0.9, mode: 'routine' },
        { ts: T('2026-09-27T14:15:00').getTime(), hr: 75, spo2: 97, mode: 'routine' },
        { ts: Date.UTC(2019, 0, 1), hr: 70, spo2: 97, mode: 'routine' },
      ],
    });
    expect(res.statusCode).toBe(200);
    const body = telemetryResponseSchema.parse(res.json());
    expect(body.serverTime).toBe(T('2026-09-27T14:29:48').getTime());
    expect(body.cfg?.cancelWindowS).toBe(15);
    expect(body.followUp).toBeNull();
    expect(body.ota).toBeNull();
    const [d] = await env.ctx.db.select().from(devices).where(eq(devices.id, device.id));
    expect(d).toMatchObject({ batteryPct: 64, wifiSsid: 'Souza_Casa', rssi: -58, onWrist: true });
    expect(d!.lastSeenAt!.toISOString()).toBe(T('2026-09-27T14:29:48').toISOString());
    expect(await env.ctx.db.select().from(readings)).toHaveLength(2);
    expect(await env.ctx.db.select().from(deviceHeartbeats)).toHaveLength(1);
    // mesma versão de configuração: não reenvia
    const again = await deviceClient(env.app, token).telemetry({ ts: T('2026-09-27T14:30:48').getTime(), cfg: 1 });
    expect(again.json().cfg).toBeUndefined();
  });
});

describe('cadastro e ativação (RF17, RN04, RN05)', () => {
  it('cadastra a pulseira e mostra o token uma única vez', async () => {
    const adm = await admin();
    const res = await adm.post('/api/devices', { serial: 'ew-0042', label: 'Bancada' });
    expect(res.statusCode).toBe(201);
    const created = deviceTokenResponseSchema.parse(res.json());
    expect(created.device).toMatchObject({ serial: 'EW-0042', status: 'unassigned' });
    expect(created.token).toMatch(/^ewd\.EW-0042\.[A-Za-z0-9_-]{43}$/);
    expect(created.device.tokenHint).toBe(created.token.slice(-4));
    // o token funciona na API da pulseira
    const t = await deviceClient(env.app, created.token).telemetry({ ts: env.clock.nowMs() });
    expect(t.statusCode).toBe(200);
    // não aparece de novo
    const detail = deviceDetailSchema.parse((await adm.get(`/api/devices/${created.device.id}`)).json());
    expect(JSON.stringify(detail)).not.toContain(created.token);
    expect((await adm.post('/api/devices', { serial: 'EW-0042', label: null })).statusCode).toBe(409);
    // novo token invalida o anterior
    const rotated = deviceTokenResponseSchema.parse((await adm.post(`/api/devices/${created.device.id}/token`)).json());
    expect((await deviceClient(env.app, created.token).telemetry({ ts: env.clock.nowMs() })).statusCode).toBe(401);
    expect((await deviceClient(env.app, rotated.token).telemetry({ ts: env.clock.nowMs() })).statusCode).toBe(200);
  });

  it('só ativa com pessoa, cuidador, contato e consentimento', async () => {
    const adm = await admin();
    const created = deviceTokenResponseSchema.parse((await adm.post('/api/devices', { serial: 'EW-0050', label: null })).json());
    const id = created.device.id;
    expect((await adm.patch(`/api/devices/${id}`, { status: 'active' })).json().error).toBe('no_elder');
    const elder = await addElder(env.ctx, { consent: false });
    const linked = await adm.patch(`/api/devices/${id}`, { elderId: elder.id });
    expect(deviceSummarySchema.parse(linked.json()).status).toBe('inactive');
    expect((await adm.patch(`/api/devices/${id}`, { status: 'active' })).json().error).toBe('no_caregiver');
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    await adm.patch(`/api/elders/${elder.id}`, { caregiverIds: [ana.id] });
    expect((await adm.patch(`/api/devices/${id}`, { status: 'active' })).json().error).toBe('no_contact');
    await addContact(env.ctx, elder.id, { name: 'Ana', userId: ana.id });
    expect((await adm.patch(`/api/devices/${id}`, { status: 'active' })).json().error).toBe('no_consent');
    const consent = await adm.post(`/api/elders/${elder.id}/consent`, { givenBy: 'Maria (própria)' });
    expect(consent.statusCode).toBe(200);
    const ok = await adm.patch(`/api/devices/${id}`, { status: 'active' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('active');
    // não pode excluir ativa; desativa e exclui
    expect((await adm.del(`/api/devices/${id}`)).statusCode).toBe(409);
    await adm.patch(`/api/devices/${id}`, { status: 'inactive' });
    expect((await adm.del(`/api/devices/${id}`)).statusCode).toBe(204);
  });

  it('cada pessoa tem no máximo uma pulseira', async () => {
    const adm = await admin();
    const elder = await addElder(env.ctx);
    await addDevice(env.ctx, { serial: 'EW-0001', elderId: elder.id });
    const other = deviceTokenResponseSchema.parse((await adm.post('/api/devices', { serial: 'EW-0002', label: null })).json());
    const res = await adm.patch(`/api/devices/${other.device.id}`, { elderId: elder.id });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('elder_has_device');
  });

  it('altera a configuração (limiares de queda) e a pulseira recebe a nova versão', async () => {
    const adm = await admin();
    const { device, token } = await addDevice(env.ctx, { serial: 'EW-0001' });
    const res = await adm.patch(`/api/devices/${device.id}`, { config: { fall: { impactG: 2.8 }, telemetryS: 30 }, testMode: true });
    expect(res.statusCode).toBe(200);
    expect(res.json().testMode).toBe(true);
    const detail = deviceDetailSchema.parse((await adm.get(`/api/devices/${device.id}`)).json());
    expect(detail.config).toMatchObject({ version: 2, telemetryS: 30, fall: { impactG: 2.8, freeFallG: 0.5 } });
    const t = telemetryResponseSchema.parse((await deviceClient(env.app, token).telemetry({ ts: env.clock.nowMs(), cfg: 1 })).json());
    expect(t.cfg).toMatchObject({ version: 2, fall: { impactG: 2.8 } });
    const invalid = await adm.patch(`/api/devices/${device.id}`, { config: { fall: { impactG: 99 } } });
    expect(invalid.statusCode).toBe(400);
  });
});
