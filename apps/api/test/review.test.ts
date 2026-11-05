/**
 * Regressões encontradas na revisão do backend. Cada bloco reproduz um defeito confirmado.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { alertDetailSchema, eventsResponseSchema, telemetryResponseSchema } from '@elderwatch/shared';
import { alertEvents, alerts } from '../src/db/schema.js';
import { demoFirmwareBinary } from '../src/seed/data.js';
import {
  T,
  addContact,
  addDevice,
  addElder,
  addUser,
  alertEv,
  basicWorld,
  deviceClient,
  login,
  makeEnv,
  panel,
  type TestEnv,
} from './helpers.js';

let env: TestEnv;
afterEach(() => env?.close());

function multipart(fields: Record<string, string>, file: { name: string; data: Buffer }) {
  const boundary = '----ElderWatchRevisao';
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
  parts.push(file.data, Buffer.from('\r\n'));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

describe('upload de firmware do tamanho real', () => {
  it('aceita um binário de ~1,2 MB (o firmware real tem 1.199.936 bytes)', async () => {
    env = await makeEnv({ at: '2026-09-27T10:00:00' });
    await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const cookie = await login(env.app, 'equipe@teste.app');
    const data = demoFirmwareBinary('1.0.4', 1_199_936);
    const m = multipart({ version: '1.0.4', notes: 'versão real' }, { name: 'firmware.bin', data });
    const res = await env.app.inject({
      method: 'POST',
      url: '/api/firmware',
      headers: { ...m.headers, cookie, 'x-requested-with': 'elderwatch' },
      payload: m.payload,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().sizeBytes).toBe(1_199_936);
  });
});

describe('tempo de resposta conta a partir do registro no servidor (D04)', () => {
  it('alerta que ficou na fila sem rede: o atraso da pulseira não entra no tempo de quem cuida', async () => {
    env = await makeEnv({ at: '2026-09-27T14:42:20' });
    const w = await basicWorld(env);
    // queda às 14:32:05, janela até 14:32:20, mas a pulseira estava sem Wi-Fi: chega às 14:42:20
    env.clock.set(T('2026-09-27T14:42:20'));
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() });
    const res = await deviceClient(env.app, w.token).events([ev]);
    const alertId = eventsResponseSchema.parse(res.json()).results[0]!.alertId!;
    // Ana abre 20 s depois de o alerta chegar
    env.clock.set(T('2026-09-27T14:42:40'));
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/seen`)).statusCode).toBe(204);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.latency.deviceToServerMs).toBe(10 * 60_000);
    expect(d.responseMs).toBe(20_000);
    const hist = (await panel(env.app, w.anaCookie).get('/api/alerts?period=2026-09')).json();
    expect(hist.summary.medianResponseMs).toBe(20_000);
  });
});

describe('cancelar a atualização de uma pulseira (RF18)', () => {
  it('a próxima telemetria não recria a oferta de uma versão publicada que o administrador cancelou', async () => {
    env = await makeEnv({ at: '2026-09-27T10:00:00' });
    await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const elder = await addElder(env.ctx, { caregivers: [ana.id] });
    await addContact(env.ctx, elder.id, { name: 'Ana', userId: ana.id });
    const { device, token } = await addDevice(env.ctx, { serial: 'EW-0001', elderId: elder.id, fw: '1.0.3' });
    const cookie = await login(env.app, 'equipe@teste.app');
    const adm = panel(env.app, cookie);
    const data = demoFirmwareBinary('1.0.4');
    const m = multipart({ version: '1.0.4' }, { name: 'fw.bin', data });
    const rel = (
      await env.app.inject({ method: 'POST', url: '/api/firmware', headers: { ...m.headers, cookie, 'x-requested-with': 'elderwatch' }, payload: m.payload })
    ).json();
    await adm.post(`/api/firmware/${rel.id}/publish`);
    const dc = deviceClient(env.app, token);
    const first = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs() })).json());
    expect(first.ota?.version).toBe('1.0.4');
    expect((await adm.del(`/api/devices/${device.id}/ota`)).statusCode).toBe(204);
    env.clock.advance(60_000);
    const next = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs() })).json());
    expect(next.ota).toBeNull();
    // o administrador ainda pode mandar a versão de propósito depois
    expect((await adm.post(`/api/devices/${device.id}/ota`, { releaseId: rel.id })).statusCode).toBe(201);
    env.clock.advance(60_000);
    const again = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs() })).json());
    expect(again.ota?.version).toBe('1.0.4');
  });
});

describe('RN04: pulseira ativa mantém pelo menos um cuidador', () => {
  async function world() {
    env = await makeEnv({ at: '2026-09-27T10:00:00' });
    await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    await addContact(env.ctx, maria.id, { name: 'Ana', userId: ana.id });
    await addDevice(env.ctx, { serial: 'EW-0001', elderId: maria.id });
    const adm = panel(env.app, await login(env.app, 'equipe@teste.app'));
    return { ana, maria, adm };
  }

  it('não deixa desvincular a única cuidadora pela conta dela', async () => {
    const { ana, adm } = await world();
    const res = await adm.patch(`/api/users/${ana.id}`, { elderIds: [] });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('last_caregiver');
  });

  it('não deixa remover a única cuidadora pelo cadastro da pessoa', async () => {
    const { maria, adm } = await world();
    const res = await adm.patch(`/api/elders/${maria.id}`, { caregiverIds: [] });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('last_caregiver');
  });

  it('não deixa desativar a única cuidadora', async () => {
    const { ana, adm } = await world();
    expect((await adm.del(`/api/users/${ana.id}`)).statusCode).toBe(409);
    expect((await adm.patch(`/api/users/${ana.id}`, { active: false })).statusCode).toBe(409);
  });

  it('com outra cuidadora vinculada, a troca é permitida', async () => {
    const { ana, maria, adm } = await world();
    const pedro = await addUser(env.ctx, { name: 'Pedro', email: 'pedro@teste.app' });
    expect((await adm.patch(`/api/users/${pedro.id}`, { elderIds: [maria.id] })).statusCode).toBe(200);
    expect((await adm.patch(`/api/users/${ana.id}`, { elderIds: [] })).statusCode).toBe(200);
    expect((await adm.del(`/api/users/${pedro.id}`)).statusCode).toBe(409);
  });
});

describe('despacho de notificações concorrente', () => {
  it('duas execuções ao mesmo tempo (logo após o alerta e a tarefa de 1 s) não duplicam a linha do tempo', async () => {
    env = await makeEnv({ at: '2026-09-27T14:32:20' });
    const w = await basicWorld(env);
    const { dispatchDueNotifications } = await import('../src/notifications/dispatcher.js');
    // Pedro também recebe SMS no escalonamento: dois canais do mesmo contato vencem juntos
    await env.ctx.db.update((await import('../src/db/schema.js')).contacts)
      .set({ channels: ['push', 'sms'], phone: '+5534999023344' })
      .where(eq((await import('../src/db/schema.js')).contacts.id, w.cPedro.id));
    env.clock.set(T('2026-09-27T14:32:20.4'));
    const res = await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() })]);
    const alertId = res.json().results[0].alertId as string;
    env.clock.set(T('2026-09-27T14:33:21'));
    await Promise.all([dispatchDueNotifications(env.ctx), dispatchDueNotifications(env.ctx), dispatchDueNotifications(env.ctx)]);
    const escalated = await env.ctx.db
      .select()
      .from(alertEvents)
      .where(and(eq(alertEvents.alertId, alertId), eq(alertEvents.type, 'escalated')));
    expect(escalated).toHaveLength(1);
    expect((escalated[0]!.data.channels as string[]).sort()).toEqual(['push', 'sms']);
    expect(env.sms.sent.filter((s) => s.to === '+5534999023344')).toHaveLength(1);
  });
});

describe('exclusão definitiva (LGPD, D14)', () => {
  it('apaga também os eventos brutos da pulseira com dados de saúde da pessoa', async () => {
    env = await makeEnv({ at: '2026-09-27T14:32:20' });
    const w = await basicWorld(env);
    const { deviceEvents } = await import('../src/db/schema.js');
    env.clock.set(T('2026-09-27T14:32:20.4'));
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime(), hr: 118, spo2: 95 });
    const alertId = (await deviceClient(env.app, w.token).events([ev])).json().results[0].alertId as string;
    const adm = panel(env.app, w.adminCookie);
    env.clock.set(T('2026-09-27T14:40:00'));
    expect((await adm.post(`/api/alerts/${alertId}/close`, { outcome: 'ok' })).statusCode).toBe(200);
    // desvincula a pulseira e apaga a pessoa
    expect((await adm.patch(`/api/devices/${w.device.id}`, { elderId: null })).statusCode).toBe(200);
    expect((await adm.del(`/api/elders/${w.maria.id}`)).statusCode).toBe(204);
    const left = await env.ctx.db.select().from(deviceEvents).where(eq(deviceEvents.deviceId, w.device.id));
    expect(left.filter((e) => e.type === 'alert' || e.type === 'alert_cancelled')).toEqual([]);
    expect(await env.ctx.db.select().from(alerts)).toEqual([]);
  });
});

describe('RN08 em todas as rotas que recebem identificador', () => {
  it('cuidadora sem vínculo não lê nem altera nada da pessoa de outra família', async () => {
    env = await makeEnv({ at: '2026-09-27T14:00:00' });
    const { ctx, app } = env;
    const ana = await addUser(ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const bia = await addUser(ctx, { name: 'Bia Lima', email: 'bia@teste.app', phone: '+5534999990000' });
    await addUser(ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const maria = await addElder(ctx, { caregivers: [ana.id] });
    const joao = await addElder(ctx, { name: 'João Lima', shortName: 'João', pronoun: 'ele', caregivers: [bia.id] });
    await addContact(ctx, maria.id, { name: 'Ana Souza', userId: ana.id });
    const cBia = await addContact(ctx, joao.id, { name: 'Bia Lima', userId: bia.id, channels: ['panel', 'push', 'sms'], phone: '+5534999990000' });
    await addContact(ctx, joao.id, { name: 'Vizinho', phone: '+5534988887777', channels: ['sms'] });
    const { device: joaoDevice, token } = await addDevice(ctx, { serial: 'EW-0002', elderId: joao.id });
    env.clock.set(T('2026-09-27T14:00:15'));
    const alertId = (await deviceClient(app, token).events([alertEv({ triggeredAt: T('2026-09-27T14:00:00').getTime() })])).json().results[0].alertId as string;

    const a = panel(app, await login(app, 'ana@teste.app'));
    const notFoundOrForbidden = (code: number) => [403, 404].includes(code);
    const checks: Array<[string, () => Promise<{ statusCode: number; body: string }>]> = [
      ['GET elder', () => a.get(`/api/elders/${joao.id}`)],
      ['GET readings', () => a.get(`/api/elders/${joao.id}/readings?days=1`)],
      ['PATCH elder', () => a.patch(`/api/elders/${joao.id}`, { phone: null })],
      ['POST consent', () => a.post(`/api/elders/${joao.id}/consent`, { givenBy: 'Ana Souza' })],
      ['GET export', () => a.get(`/api/elders/${joao.id}/export`)],
      ['DELETE elder', () => a.del(`/api/elders/${joao.id}`)],
      ['GET contacts', () => a.get(`/api/elders/${joao.id}/contacts`)],
      ['POST contact', () => a.post(`/api/elders/${joao.id}/contacts`, { name: 'Intruso', phone: '+5534911112222', relationship: null, userId: null, channels: ['sms'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true })],
      ['PATCH contact', () => a.patch(`/api/contacts/${cBia.id}`, { name: 'Xavier', phone: '+5534911112222', relationship: null, userId: null, channels: ['sms'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true })],
      ['DELETE contact', () => a.del(`/api/contacts/${cBia.id}`)],
      ['PATCH recipient', () => a.patch(`/api/recipients/${encodeURIComponent('phone:+5534988887777')}`, { name: 'Xavier', phone: '+5534911112222', relationship: null, userId: null, channels: ['sms'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true })],
      ['DELETE recipient', () => a.del(`/api/recipients/${encodeURIComponent(`user:${bia.id}`)}`)],
      ['POST recipient', () => a.post('/api/recipients', { elderIds: [joao.id], contact: { name: 'Intruso', phone: '+5534911112222', relationship: null, userId: null, channels: ['sms'], delaySeconds: 0, triggerFilter: 'all', scheduleStart: null, scheduleEnd: null, active: true } })],
      ['GET alert', () => a.get(`/api/alerts/${alertId}`)],
      ['POST seen', () => a.post(`/api/alerts/${alertId}/seen`)],
      ['POST displayed', () => a.post(`/api/alerts/${alertId}/displayed`)],
      ['POST on-the-way', () => a.post(`/api/alerts/${alertId}/on-the-way`)],
      ['POST call', () => a.post(`/api/alerts/${alertId}/call`, { target: 'elder' })],
      ['POST close', () => a.post(`/api/alerts/${alertId}/close`, { outcome: 'ok' })],
      ['GET history of elder', () => a.get(`/api/alerts?elderId=${joao.id}`)],
      ['GET pdf of elder', () => a.get(`/api/alerts/report.pdf?elderId=${joao.id}`)],
      ['GET csv of elder', () => a.get(`/api/alerts/export.csv?elderId=${joao.id}`)],
      ['GET device', () => a.get(`/api/devices/${joaoDevice.id}`)],
      ['PATCH device', () => a.patch(`/api/devices/${joaoDevice.id}`, { label: 'x' })],
      ['POST token', () => a.post(`/api/devices/${joaoDevice.id}/token`)],
      ['DELETE device', () => a.del(`/api/devices/${joaoDevice.id}`)],
      ['DELETE ota', () => a.del(`/api/devices/${joaoDevice.id}/ota`)],
      ['PATCH user', () => a.patch(`/api/users/${bia.id}`, { name: 'Xavier' })],
      ['DELETE user', () => a.del(`/api/users/${bia.id}`)],
    ];
    for (const [name, run] of checks) {
      const r = await run();
      expect(notFoundOrForbidden(r.statusCode), `${name}: ${r.statusCode} ${r.body.slice(0, 120)}`).toBe(true);
    }
    // listas não vazam nada
    const hist = (await a.get('/api/alerts?period=2026-09')).json();
    expect(hist.rows).toEqual([]);
    expect(hist.people.map((p: { name: string }) => p.name)).toEqual(['Maria Aparecida']);
    expect((await a.get('/api/alerts/active')).json()).toEqual([]);
    const opts = (await a.get('/api/users/options')).json() as Array<{ name: string }>;
    expect(opts.map((o) => o.name)).toEqual(['Ana Souza']);
    // e nada mudou do lado do João
    const [joaoAlert] = await env.ctx.db.select().from(alerts).where(eq(alerts.id, alertId));
    expect(joaoAlert).toMatchObject({ status: 'open', ackAt: null, firstSeenAt: null, displayedAt: null });
  });
});

describe('assinatura de push', () => {
  it('só aceita endpoints HTTPS (o servidor faz POST no endereço informado)', async () => {
    env = await makeEnv({ at: '2026-09-27T10:00:00' });
    await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const keys = { p256dh: 'BOrdk'.padEnd(87, 'x'), auth: 'auth-key-123456' };
    for (const endpoint of ['http://127.0.0.1:5432/', 'http://169.254.169.254/latest', 'ftp://exemplo.com/x']) {
      const r = await p.post('/api/push/subscriptions', { endpoint, keys });
      expect(r.statusCode, endpoint).toBe(400);
    }
    expect((await p.post('/api/push/subscriptions', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys })).statusCode).toBe(204);
  });
});

describe('reenvio idempotente devolve o resultado original (PROTOCOLO, seção 2)', () => {
  it('um alerta ignorado (pulseira sem vínculo) continua ignorado no reenvio, nunca "duplicate"', async () => {
    env = await makeEnv({ at: '2026-09-27T14:00:15' });
    const { token } = await addDevice(env.ctx, { serial: 'EW-0099', status: 'unassigned' });
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:00:00').getTime() });
    const first = eventsResponseSchema.parse((await deviceClient(env.app, token).events([ev])).json()).results[0]!;
    expect(first).toMatchObject({ status: 'ignored', reason: 'device_unassigned' });
    // a resposta se perdeu e a pulseira reenvia o mesmo evento
    const again = eventsResponseSchema.parse((await deviceClient(env.app, token).events([ev])).json()).results[0]!;
    expect(again).toEqual(first);
  });

  it('evento de OTA de job desconhecido continua ignorado no reenvio', async () => {
    env = await makeEnv({ at: '2026-09-27T14:00:15' });
    const w = await basicWorld(env);
    const ev = { id: 'ab'.repeat(16), type: 'ota', at: env.clock.nowMs(), jobId: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77', status: 'succeeded', version: '1.0.4' };
    const first = (await deviceClient(env.app, w.token).events([ev])).json().results[0];
    expect(first).toMatchObject({ status: 'ignored', reason: 'unknown_job' });
    const again = (await deviceClient(env.app, w.token).events([ev])).json().results[0];
    expect(again).toEqual(first);
  });

  it('alerta registrado continua respondendo "duplicate" com o mesmo alerta; evento inválido continua inválido', async () => {
    env = await makeEnv({ at: '2026-09-27T14:00:15' });
    const w = await basicWorld(env);
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:00:00').getTime() });
    const first = (await deviceClient(env.app, w.token).events([ev])).json().results[0];
    expect(first.status).toBe('created');
    const again = (await deviceClient(env.app, w.token).events([ev])).json().results[0];
    expect(again).toEqual({ id: ev.id, status: 'duplicate', alertId: first.alertId });
    const bad = { id: 'cd'.repeat(16), type: 'alert', trigger: 'fall' };
    const b1 = (await deviceClient(env.app, w.token).events([bad])).json().results[0];
    const b2 = (await deviceClient(env.app, w.token).events([bad])).json().results[0];
    expect(b1.status).toBe('invalid');
    expect(b2).toEqual(b1);
  });
});

/** Abre o SSE real e coleta os eventos que chegarem até `settleMs` depois de `act`. */
async function collectSse(url: string, cookie: string, act: () => Promise<void>, settleMs = 800) {
  const ctrl = new AbortController();
  const res = await fetch(url, { headers: { cookie }, signal: ctrl.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: Array<{ type: string; [k: string]: unknown }> = [];
  let buf = '';
  let actedAt = 0;
  const hardDeadline = Date.now() + 15_000;
  while (Date.now() < hardDeadline) {
    const remaining = actedAt ? actedAt + settleMs - Date.now() : 5000;
    if (actedAt && remaining <= 0) break;
    const chunk = await Promise.race([
      reader.read(),
      new Promise<{ timeout: true }>((r) => setTimeout(() => r({ timeout: true }), Math.max(10, remaining))),
    ]);
    if ('timeout' in chunk) {
      if (actedAt) break;
      continue;
    }
    if (chunk.done) break;
    buf += decoder.decode(chunk.value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const data = block.split('\n').find((l) => l.startsWith('data: '));
      if (data) events.push(JSON.parse(data.slice(6)));
    }
    if (!actedAt && events.some((e) => e.type === 'hello')) {
      await act();
      actedAt = Date.now();
    }
  }
  ctrl.abort();
  return events;
}

describe('modo de teste só para administradores (D18)', () => {
  async function testAlertWorld() {
    env = await makeEnv({ at: '2026-09-27T14:32:20' });
    const w = await basicWorld(env);
    const adm = panel(env.app, w.adminCookie);
    expect((await adm.patch(`/api/devices/${w.device.id}`, { testMode: true })).statusCode).toBe(200);
    env.clock.set(T('2026-09-27T14:32:20.4'));
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() });
    const alertId = (await deviceClient(env.app, w.token).events([ev])).json().results[0].alertId as string;
    env.clock.set(T('2026-09-27T14:33:00'));
    return { w, adm, ana: panel(env.app, w.anaCookie), alertId };
  }

  it('a cuidadora não vê o alerta de teste em nenhuma tela', async () => {
    const { w, ana, alertId } = await testAlertWorld();
    expect((await ana.get('/api/alerts/active')).json()).toEqual([]);
    const people = (await ana.get('/api/people')).json();
    expect(people.people[0]).toMatchObject({ state: 'ok', activeAlert: null });
    const ov = (await ana.get('/api/overview')).json();
    expect(ov.activeAlerts).toEqual([]);
    expect(ov.people[0].activeAlert).toBeNull();
    expect(ov.today.filter((f: { alert: { id: string } | null }) => f.alert?.id === alertId)).toEqual([]);
    const hist = (await ana.get('/api/alerts?period=2026-09')).json();
    expect(hist.rows).toEqual([]);
    expect(hist.summary.total).toBe(0);
    const csv = await ana.get('/api/alerts/export.csv?period=2026-09');
    expect(csv.statusCode).toBe(200);
    expect(csv.body).not.toContain(alertId);
    expect((await ana.get('/api/alerts/report.pdf?period=2026-09')).statusCode).toBe(200);
    const elder = (await ana.get(`/api/elders/${w.maria.id}`)).json();
    expect(elder.person.activeAlert).toBeNull();
    expect(elder.recentAlerts).toEqual([]);
    expect(elder.falls).toEqual([]);
    expect((await ana.get(`/api/alerts/${alertId}`)).statusCode).toBe(404);
    for (const action of ['seen', 'displayed', 'on-the-way']) {
      expect((await ana.post(`/api/alerts/${alertId}/${action}`)).statusCode, action).toBe(404);
    }
    expect((await ana.post(`/api/alerts/${alertId}/close`, { outcome: 'ok' })).statusCode).toBe(404);
    const device = (await ana.get(`/api/devices/${w.device.id}`)).json();
    expect(device.stats).toMatchObject({ alerts30d: 0, falls30d: 0 });
    expect(device.detections).toEqual([]);
    // a pulseira continua em acompanhamento (leituras a cada 20 s)
    const t = telemetryResponseSchema.parse((await deviceClient(env.app, w.token).telemetry({ ts: env.clock.nowMs() })).json());
    expect(t.followUp?.alertId).toBe(alertId);
  });

  it('o administrador vê o alerta de teste em todas as telas, marcado como teste', async () => {
    const { w, adm, alertId } = await testAlertWorld();
    const active = (await adm.get('/api/alerts/active')).json();
    expect(active.map((a: { id: string; testMode: boolean }) => [a.id, a.testMode])).toEqual([[alertId, true]]);
    const people = (await adm.get('/api/people')).json();
    expect(people.people[0].state).toBe('alert');
    expect(people.people[0].activeAlert).toMatchObject({ id: alertId, testMode: true });
    const ov = (await adm.get('/api/overview')).json();
    expect(ov.activeAlerts.map((a: { id: string }) => a.id)).toEqual([alertId]);
    expect(ov.today.some((f: { alert: { id: string } | null }) => f.alert?.id === alertId)).toBe(true);
    const hist = (await adm.get('/api/alerts?period=2026-09')).json();
    expect(hist.rows.map((r: { id: string; testMode: boolean }) => [r.id, r.testMode])).toEqual([[alertId, true]]);
    expect((await adm.get('/api/alerts/export.csv?period=2026-09')).body).toContain(alertId);
    const elder = (await adm.get(`/api/elders/${w.maria.id}`)).json();
    expect(elder.recentAlerts.map((a: { id: string }) => a.id)).toEqual([alertId]);
    expect(elder.falls.map((f: { alertId: string }) => f.alertId)).toEqual([alertId]);
    const detail = alertDetailSchema.parse((await adm.get(`/api/alerts/${alertId}`)).json());
    expect(detail.testMode).toBe(true);
    const device = (await adm.get(`/api/devices/${w.device.id}`)).json();
    expect(device.stats.alerts30d).toBe(1);
    expect(device.detections).toMatchObject([{ alertId, testMode: true }]);
  });

  it('o tempo real só manda eventos de alerta de teste para administradores', async () => {
    env = await makeEnv({ at: '2026-09-27T14:32:20' });
    const w = await basicWorld(env);
    await panel(env.app, w.adminCookie).patch(`/api/devices/${w.device.id}`, { testMode: true });
    const address = await env.app.listen({ port: 0, host: '127.0.0.1' });
    const anaEvents = await collectSse(`${address}/api/stream`, w.anaCookie, async () => {
      env.clock.set(T('2026-09-27T14:32:20.4'));
      await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() })]);
    });
    expect(anaEvents[0]?.type).toBe('hello');
    expect(anaEvents.filter((e) => e.type === 'alert')).toEqual([]);
    const adminEvents = await collectSse(`${address}/api/stream`, w.adminCookie, async () => {
      env.clock.set(T('2026-09-27T14:40:20.4'));
      await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: T('2026-09-27T14:40:05').getTime() })]);
    });
    expect(adminEvents.some((e) => e.type === 'alert' && e.change === 'created')).toBe(true);
  });
});

describe('travas de linha (PostgreSQL) mantêm as regras com pedidos simultâneos', () => {
  it('abrir e assumir ao mesmo tempo registram uma única abertura', async () => {
    env = await makeEnv({ at: '2026-09-27T14:32:20' });
    const w = await basicWorld(env);
    env.clock.set(T('2026-09-27T14:32:20.4'));
    const res = await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() })]);
    const alertId = res.json().results[0].alertId as string;
    env.clock.set(T('2026-09-27T14:32:40'));
    const ana = panel(env.app, w.anaCookie);
    await Promise.all([
      ana.post(`/api/alerts/${alertId}/seen`),
      ana.post(`/api/alerts/${alertId}/on-the-way`),
      ana.post(`/api/alerts/${alertId}/seen`),
    ]);
    const opened = await env.ctx.db
      .select()
      .from(alertEvents)
      .where(and(eq(alertEvents.alertId, alertId), eq(alertEvents.type, 'opened')));
    expect(opened).toHaveLength(1);
  });

  it('remover os dois últimos contatos ao mesmo tempo mantém um contato ativo (RN05)', async () => {
    env = await makeEnv({ at: '2026-09-27T10:00:00' });
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const c1 = await addContact(env.ctx, maria.id, { name: 'Ana', userId: ana.id });
    const c2 = await addContact(env.ctx, maria.id, { name: 'Vizinho', phone: '+5534988887777', channels: ['sms'] });
    await addDevice(env.ctx, { serial: 'EW-0001', elderId: maria.id });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const [a, b] = await Promise.all([p.del(`/api/contacts/${c1.id}`), p.del(`/api/contacts/${c2.id}`)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([204, 409]);
  });
});
