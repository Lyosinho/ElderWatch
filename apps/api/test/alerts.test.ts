import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { alertDetailSchema, alertSummarySchema, eventsResponseSchema } from '@elderwatch/shared';
import { alertNotifications, alerts } from '../src/db/schema.js';
import { dispatchDueNotifications } from '../src/notifications/dispatcher.js';
import {
  T,
  addContact,
  addDevice,
  addUser,
  alertEv,
  basicWorld,
  deviceClient,
  hexId,
  login,
  makeEnv,
  panel,
  subscribePush,
  type TestEnv,
} from './helpers.js';

let env: TestEnv;
let w: Awaited<ReturnType<typeof basicWorld>>;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T14:32:20' });
  w = await basicWorld(env);
  await subscribePush(env.app, w.anaCookie, 'https://fcm.googleapis.com/fcm/send/ana');
  await subscribePush(env.app, w.pedroCookie, 'https://fcm.googleapis.com/fcm/send/pedro');
});
afterEach(() => env.close());

async function sendFall(at = '2026-09-27T14:32:05', trigger: 'fall' | 'sos' = 'fall') {
  env.clock.set(new Date(T(at).getTime() + 15_400));
  const ev = alertEv({ triggeredAt: T(at).getTime(), trigger, ...(trigger === 'sos' ? { fall: undefined } : {}) });
  const res = await deviceClient(env.app, w.token).events([ev]);
  expect(res.statusCode).toBe(200);
  const body = eventsResponseSchema.parse(res.json());
  return { ev, result: body.results[0]!, alertId: body.results[0]!.alertId! };
}

describe('registro do alerta (RF05, RF11, UC01)', () => {
  it('cria o alerta com os dados da pulseira e a linha do tempo', async () => {
    const { result, alertId } = await sendFall();
    expect(result.status).toBe('created');
    const res = await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`);
    expect(res.statusCode).toBe(200);
    const d = alertDetailSchema.parse(res.json());
    expect(d.status).toBe('open');
    expect(d.trigger).toBe('fall');
    expect(d.triggeredAt).toBe(T('2026-09-27T14:32:05').toISOString());
    expect(d.sentAt).toBe(T('2026-09-27T14:32:20').toISOString());
    expect(d.measurements).toMatchObject({ impactG: 3.8, impactThresholdG: 2.5, hrBefore: 76, stillSince: T('2026-09-27T14:32:05').toISOString() });
    expect(d.latency.deviceToServerMs).toBe(400);
    expect(d.timeline.map((t) => t.type)).toEqual(['detected', 'sent', 'notified', 'notified']);
    expect(d.device?.fwVersion).toBe('1.0.3');
  });

  it('grava os batimentos informados no gatilho como leitura no horário da queda (gráfico sem rampa falsa)', async () => {
    // última leitura de rotina 7 min antes; sem o ponto do gatilho, o gráfico ligaria 80 → leitura pós-queda
    env.clock.set(T('2026-09-27T14:25:10'));
    const tel = await deviceClient(env.app, w.token).telemetry({
      ts: T('2026-09-27T14:25:10').getTime(),
      readings: [{ ts: T('2026-09-27T14:25:00').getTime(), hr: 80, spo2: 97, q: 0.9, mode: 'routine' }],
    });
    expect(tel.statusCode).toBe(200);
    const { alertId } = await sendFall();
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.readings).toEqual([
      { t: T('2026-09-27T14:25:00').getTime(), hr: 80, spo2: 97 },
      { t: T('2026-09-27T14:32:05').getTime(), hr: 76, spo2: 97 },
    ]);
    expect(d.measurements.hrBefore).toBe(76);
  });

  it('é idempotente: o reenvio devolve o mesmo alerta (UC01 6a)', async () => {
    const { ev, alertId } = await sendFall();
    const again = await deviceClient(env.app, w.token).events([ev]);
    expect(again.json().results[0]).toMatchObject({ status: 'duplicate', alertId });
    const rows = await env.ctx.db.select().from(alerts);
    expect(rows).toHaveLength(1);
  });

  it('dois envios simultâneos do mesmo evento geram um único alerta', async () => {
    env.clock.set(T('2026-09-27T14:32:20'));
    const ev = alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() });
    const [a, b] = await Promise.all([deviceClient(env.app, w.token).events([ev]), deviceClient(env.app, w.token).events([ev])]);
    const statuses = [a.json().results[0].status, b.json().results[0].status].sort();
    expect(statuses).toEqual(['created', 'duplicate']);
    expect(await env.ctx.db.select().from(alerts)).toHaveLength(1);
  });

  it('marca evento malformado como inválido sem travar o lote', async () => {
    env.clock.set(T('2026-09-27T14:32:20'));
    const good = alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() });
    const res = await deviceClient(env.app, w.token).events([{ id: 'xx', type: 'alert' }, good]);
    const results = res.json().results;
    expect(results[0].status).toBe('invalid');
    expect(results[1].status).toBe('created');
  });

  it('ignora alertas de pulseira inativa', async () => {
    const { token } = await addDevice(env.ctx, { serial: 'EW-0099', status: 'unassigned' });
    const res = await deviceClient(env.app, token).events([alertEv({ triggeredAt: T('2026-09-27T14:00:00').getTime() })]);
    expect(res.json().results[0]).toMatchObject({ status: 'ignored', reason: 'device_unassigned' });
  });

  it('corrige horários de pulseira sem relógio sincronizado', async () => {
    env.clock.set(T('2026-09-27T14:40:00'));
    const res = await deviceClient(env.app, w.token).events([alertEv({ triggeredAt: 1000, windowEndedAt: 16_000 })]);
    const id = res.json().results[0].alertId;
    const [a] = await env.ctx.db.select().from(alerts).where(eq(alerts.id, id));
    expect(a!.windowEndedAt!.toISOString()).toBe(T('2026-09-27T14:40:00').toISOString());
    expect(a!.triggeredAt.toISOString()).toBe(T('2026-09-27T14:39:45').toISOString());
  });
});

describe('cancelamento na pulseira (D02, RF04)', () => {
  it('registra sem notificar ninguém', async () => {
    env.clock.set(T('2026-09-27T10:02:16.5'));
    const res = await deviceClient(env.app, w.token).events([
      { id: hexId(), type: 'alert_cancelled', trigger: 'sos', triggeredAt: T('2026-09-27T10:02:12').getTime(), cancelledAt: T('2026-09-27T10:02:16').getTime(), fw: '1.0.3' },
    ]);
    expect(res.json().results[0].status).toBe('created');
    const [a] = await env.ctx.db.select().from(alerts);
    expect(a).toMatchObject({ status: 'cancelled', cancelAfterMs: 4000, windowEndedAt: null });
    expect(await env.ctx.db.select().from(alertNotifications)).toHaveLength(0);
    expect(env.push.sent).toHaveLength(0);
    expect(env.sms.sent).toHaveLength(0);
    const active = await panel(env.app, w.anaCookie).get('/api/alerts/active');
    expect(active.json()).toEqual([]);
    const overview = await panel(env.app, w.anaCookie).get('/api/overview');
    expect(overview.json().today[0]).toMatchObject({ kind: 'alert_cancelled' });
  });
});

describe('quem é avisado (RF12, D05)', () => {
  it('avisa na hora Ana (painel e celular) e a Dra. Lúcia por SMS; agenda o Pedro', async () => {
    const { alertId } = await sendFall();
    expect(env.push.sent.map((p) => p.target.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/ana']);
    expect(env.push.sent[0]!.payload).toMatchObject({
      kind: 'alert',
      title: 'Maria Aparecida pode ter caído',
      body: 'Queda às 14:32:05 e ela não cancelou na pulseira. Toque para ver e ligar.',
      critical: true,
      url: `https://painel.teste/alertas/${alertId}`,
    });
    expect(env.push.sent[0]!.opts.urgency).toBe('high');
    expect(env.sms.sent).toEqual([
      {
        to: '+5534999035566',
        body: 'ElderWatch: Maria Aparecida pode ter caído às 14:32:05 e não cancelou na pulseira. Em casa: Rua Olegário Maciel, 412. Chave com a Dona Célia, casa 418.',
      },
    ]);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    const byName = (n: string) => d.notifications.filter((x) => x.name === n).map((x) => `${x.channel}:${x.status}`);
    expect(byName('Ana Souza')).toEqual(['panel:sent', 'push:sent']);
    expect(byName('Dra. Lúcia Mendes')).toEqual(['sms:delivered']);
    expect(byName('Pedro Souza')).toEqual(['push:scheduled']);
    expect(d.nextEscalation).toMatchObject({ name: 'Pedro Souza', at: T('2026-09-27T14:33:20.4').toISOString() });
    expect(d.notifications.find((n) => n.name === 'Ana Souza')!.isMe).toBe(true);
  });

  it('não manda SMS para quem recebe "só quedas" quando é SOS', async () => {
    await sendFall('2026-09-27T14:32:05', 'sos');
    expect(env.sms.sent).toHaveLength(0);
    expect(env.push.sent[0]!.payload.title).toBe('Maria Aparecida pediu ajuda');
  });

  it('respeita o horário do contato e avisa todos quando ninguém casa com as regras', async () => {
    await env.ctx.db.delete(alertNotifications);
    const jose = await addUser(env.ctx, { name: 'Outro', email: 'outro@teste.app' });
    void jose;
    // todos os contatos só de dia; alerta de madrugada → ninguém casa → fallback para todos
    const { db } = env.ctx;
    const { contacts } = await import('../src/db/schema.js');
    await db.update(contacts).set({ scheduleStart: '08:00', scheduleEnd: '18:00' });
    const { alertId } = await sendFall('2026-09-27T03:10:00');
    const rows = await db.select().from(alertNotifications).where(eq(alertNotifications.alertId, alertId));
    expect(new Set(rows.map((r) => r.contactName))).toEqual(new Set(['Ana Souza', 'Pedro Souza', 'Dra. Lúcia Mendes']));
  });

  it('em modo de teste avisa só a equipe administradora (D18)', async () => {
    const { device } = await addDevice(env.ctx, { serial: 'EW-0002', elderId: null });
    void device;
    const { devices } = await import('../src/db/schema.js');
    await env.ctx.db.update(devices).set({ testMode: true }).where(eq(devices.serial, 'EW-0001'));
    await subscribePush(env.app, w.adminCookie, 'https://fcm.googleapis.com/fcm/send/admin');
    const { alertId } = await sendFall();
    const rows = await env.ctx.db.select().from(alertNotifications).where(eq(alertNotifications.alertId, alertId));
    expect(new Set(rows.map((r) => r.contactName))).toEqual(new Set(['Equipe']));
    expect(env.sms.sent).toHaveLength(0);
    expect(env.push.sent.map((p) => p.target.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/admin']);
    expect(env.push.sent[0]!.payload.title).toContain('[Teste]');
    // cuidadores não veem alertas de teste no histórico
    const hist = await panel(env.app, w.anaCookie).get('/api/alerts?period=2026-09');
    expect(hist.json().rows).toHaveLength(0);
    const histAdmin = await panel(env.app, w.adminCookie).get('/api/alerts?period=2026-09');
    expect(histAdmin.json().rows[0].testMode).toBe(true);
  });

  it('sem chaves VAPID, o celular fica como "skipped"', async () => {
    env.push.enabled = false;
    const { alertId } = await sendFall();
    const rows = await env.ctx.db
      .select()
      .from(alertNotifications)
      .where(and(eq(alertNotifications.alertId, alertId), eq(alertNotifications.channel, 'push')));
    const ana = rows.find((r) => r.contactName === 'Ana Souza')!;
    expect(ana).toMatchObject({ status: 'skipped', error: 'push_not_configured' });
  });

  it('não manda painel/celular para quem perdeu o acesso à pessoa (RN08)', async () => {
    const adm = panel(env.app, w.adminCookie);
    expect((await adm.patch(`/api/elders/${w.maria.id}`, { caregiverIds: [w.ana.id] })).statusCode).toBe(200);
    const { alertId } = await sendFall();
    const rows = await env.ctx.db.select().from(alertNotifications).where(eq(alertNotifications.alertId, alertId));
    expect(rows.some((r) => r.contactName === 'Pedro Souza')).toBe(false);
    // conta desativada também deixa de receber (a Ana não pode ser desativada: é a única cuidadora — RN04)
    expect((await adm.del(`/api/users/${w.ana.id}`)).statusCode).toBe(409);
    expect((await adm.del(`/api/users/${w.pedro.id}`)).statusCode).toBe(204);
    const { pushSubscriptions } = await import('../src/db/schema.js');
    const subs = await env.ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, w.pedro.id));
    expect(subs).toHaveLength(0);
  });

  it('remove assinaturas de push expiradas (410)', async () => {
    env.push.goneEndpoints.add('https://fcm.googleapis.com/fcm/send/ana');
    await sendFall();
    const { pushSubscriptions } = await import('../src/db/schema.js');
    const subs = await env.ctx.db.select().from(pushSubscriptions);
    expect(subs.map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/pedro']);
  });
});

describe('escalonamento (D04)', () => {
  it('avisa o Pedro depois de 1 min sem ninguém assumir', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:33:20'));
    expect(await dispatchDueNotifications(env.ctx)).toBe(0);
    env.clock.set(T('2026-09-27T14:33:20.4'));
    expect(await dispatchDueNotifications(env.ctx)).toBe(1);
    expect(env.push.sent.map((p) => p.target.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/ana', 'https://fcm.googleapis.com/fcm/send/pedro']);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.timeline.at(-1)).toMatchObject({ type: 'escalated', contact: { name: 'Pedro Souza' } });
    expect(d.nextEscalation).toBeNull();
  });

  it('"Estou a caminho" cancela o aviso agendado', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:33:05'));
    const res = await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/on-the-way`);
    expect(res.statusCode).toBe(200);
    const d = alertDetailSchema.parse(res.json());
    expect(d.ack).toMatchObject({ by: { name: 'Ana Souza' }, at: T('2026-09-27T14:33:05').toISOString() });
    const ev = d.timeline.find((t) => t.type === 'on_the_way')!;
    expect(ev.data.cancelledContacts).toEqual([{ id: w.cPedro.id, name: 'Pedro Souza' }]);
    expect(d.nextEscalation).toBeNull();
    env.clock.set(T('2026-09-27T14:34:00'));
    await dispatchDueNotifications(env.ctx);
    expect(env.push.sent.map((p) => p.target.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/ana']);
    // a primeira pessoa que assume vale
    const again = await panel(env.app, w.pedroCookie).post(`/api/alerts/${alertId}/on-the-way`);
    expect(alertDetailSchema.parse(again.json()).ack?.by.name).toBe('Ana Souza');
  });

  it('abrir o alerta não interrompe o escalonamento', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:32:40'));
    await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/seen`);
    env.clock.set(T('2026-09-27T14:33:21'));
    expect(await dispatchDueNotifications(env.ctx)).toBe(1);
  });

  it('pedidos simultâneos de "a caminho" registram um único responsável', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:33:00'));
    await Promise.all([
      panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/on-the-way`),
      panel(env.app, w.pedroCookie).post(`/api/alerts/${alertId}/on-the-way`),
    ]);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.timeline.filter((t) => t.type === 'on_the_way')).toHaveLength(1);
  });
});

describe('abrir, exibir e responder (D04, D13, RN03)', () => {
  it('a primeira abertura de quem recebeu define o tempo de resposta', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:32:21'));
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/displayed`)).statusCode).toBe(204);
    env.clock.set(T('2026-09-27T14:32:40'));
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/seen`)).statusCode).toBe(204);
    env.clock.set(T('2026-09-27T14:32:50'));
    await panel(env.app, w.pedroCookie).post(`/api/alerts/${alertId}/seen`);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.firstSeen).toMatchObject({ by: { name: 'Ana Souza' }, at: T('2026-09-27T14:32:40').toISOString() });
    // recebido às 14:32:20,4 (relógio do servidor) e aberto às 14:32:40 (D04)
    expect(d.responseMs).toBe(19_600);
    expect(d.latency.serverToPanelMs).toBe(600);
    const anaPanel = d.notifications.find((n) => n.name === 'Ana Souza' && n.channel === 'panel')!;
    expect(anaPanel).toMatchObject({ status: 'opened', deliveredAt: T('2026-09-27T14:32:21').toISOString(), openedAt: T('2026-09-27T14:32:40').toISOString() });
    expect(d.timeline.filter((t) => t.type === 'opened').map((t) => t.user?.name)).toEqual(['Ana Souza', 'Pedro Souza']);
  });

  it('contato de reserva que abre antes de ser avisado não vira "quem respondeu"', async () => {
    const { alertId } = await sendFall();
    // o aviso do Pedro só sai 60 s depois; ele estava com o painel aberto
    env.clock.set(T('2026-09-27T14:32:25'));
    await panel(env.app, w.pedroCookie).post(`/api/alerts/${alertId}/seen`);
    env.clock.set(T('2026-09-27T14:32:40'));
    await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/seen`);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.firstSeen).toMatchObject({ by: { name: 'Ana Souza' }, at: T('2026-09-27T14:32:40').toISOString() });
    expect(d.timeline.filter((e) => e.type === 'opened').map((e) => e.user?.name)).toEqual(['Pedro Souza', 'Ana Souza']);
  });

  it('administrador que não recebeu o alerta não conta como resposta', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:32:30'));
    await panel(env.app, w.adminCookie).post(`/api/alerts/${alertId}/seen`);
    await panel(env.app, w.adminCookie).post(`/api/alerts/${alertId}/displayed`);
    const [a] = await env.ctx.db.select().from(alerts).where(eq(alerts.id, alertId));
    expect(a!.firstSeenAt).toBeNull();
    expect(a!.displayedAt).toBeNull();
  });
});

describe('encerrar o alerta (RF15, UC03)', () => {
  it('registra desfecho, observação e quem encerrou', async () => {
    const { alertId } = await sendFall();
    env.clock.set(T('2026-09-27T14:51:00'));
    const res = await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/close`, { outcome: 'helped', note: '  Escorregou na cozinha.  ' });
    expect(res.statusCode).toBe(200);
    const d = alertDetailSchema.parse(res.json());
    expect(d.status).toBe('closed');
    expect(d.closed).toMatchObject({ outcome: 'helped', note: 'Escorregou na cozinha.', by: { name: 'Ana Souza' }, at: T('2026-09-27T14:51:00').toISOString() });
    expect(d.notifications.find((n) => n.name === 'Pedro Souza')!.status).toBe('cancelled');
    expect(d.firstSeen?.by.name).toBe('Ana Souza');
    const again = await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/close`, { outcome: 'ok' });
    expect(again.statusCode).toBe(409);
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/on-the-way`)).statusCode).toBe(409);
  });

  it('valida o desfecho', async () => {
    const { alertId } = await sendFall();
    const res = await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/close`, { outcome: 'talvez' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('validation');
  });

  it('registra ligações na linha do tempo', async () => {
    const { alertId } = await sendFall();
    expect((await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/call`, { target: 'samu' })).statusCode).toBe(204);
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.timeline.at(-1)).toMatchObject({ type: 'called', data: { target: 'samu' } });
  });
});

describe('acompanhamento pela telemetria', () => {
  it('pede leituras a cada 20 s, atualiza "sem se mexer" e registra o movimento', async () => {
    const { alertId } = await sendFall();
    const dc = deviceClient(env.app, w.token);
    env.clock.set(T('2026-09-27T14:32:40.5'));
    const t1 = await dc.telemetry({
      ts: T('2026-09-27T14:32:40.5').getTime(),
      readings: [{ ts: T('2026-09-27T14:32:40').getTime(), hr: 118, spo2: 95, mode: 'routine' }],
      motion: { still: true, stillMs: 35_500 },
    });
    expect(t1.json().followUp).toEqual({ alertId });
    env.clock.set(T('2026-09-27T14:48:00.5'));
    await dc.telemetry({ ts: T('2026-09-27T14:48:00.5').getTime(), motion: { still: false, stillMs: 0 } });
    const d = alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    expect(d.measurements.latestHr).toMatchObject({ bpm: 118 });
    expect(d.measurements.movedAt).toBe(T('2026-09-27T14:48:00.5').toISOString());
    expect(d.timeline.at(-1)!.type).toBe('moved');
    const { readings } = await import('../src/db/schema.js');
    const rows = await env.ctx.db.select().from(readings);
    expect(rows[0]!.mode).toBe('alert');
    env.clock.set(T('2026-09-27T14:51:00'));
    await panel(env.app, w.anaCookie).post(`/api/alerts/${alertId}/close`, { outcome: 'ok' });
    const t2 = await dc.telemetry({ ts: T('2026-09-27T14:51:10').getTime() });
    expect(t2.json().followUp).toBeNull();
  });

  it('volta a contar "sem se mexer" a cada nova parada e registra cada vez que a pessoa se mexe', async () => {
    const { alertId } = await sendFall();
    const dc = deviceClient(env.app, w.token);
    const motion = async (at: string, still: boolean, stillMs: number) => {
      env.clock.set(T(at));
      await dc.telemetry({ ts: T(at).getTime(), motion: { still, stillMs } });
    };
    const detail = async () => alertDetailSchema.parse((await panel(env.app, w.anaCookie).get(`/api/alerts/${alertId}`)).json());
    const movedEvents = (d: { timeline: Array<{ type: string }> }) => d.timeline.filter((e) => e.type === 'moved').length;

    await motion('2026-09-27T14:32:40', true, 35_000);
    await motion('2026-09-27T14:33:00', true, 55_000);
    expect((await detail()).measurements.stillSince).toBe(T('2026-09-27T14:32:05').toISOString());

    await motion('2026-09-27T14:33:20', false, 500);
    let d = await detail();
    expect(d.measurements.movedAt).toBe(T('2026-09-27T14:33:19.5').toISOString());
    expect(movedEvents(d)).toBe(1);

    // parou de novo: o contador recomeça da nova parada
    await motion('2026-09-27T14:33:40', true, 12_000);
    expect((await detail()).measurements.stillSince).toBe(T('2026-09-27T14:33:28').toISOString());

    // mexeu entre duas telemetrias e já parou: registra o movimento e a parada nova
    await motion('2026-09-27T14:34:00', true, 5_000);
    d = await detail();
    expect(d.measurements.stillSince).toBe(T('2026-09-27T14:33:55').toISOString());
    expect(movedEvents(d)).toBe(2);

    // se mexendo sem parar: só a hora do último movimento muda
    await motion('2026-09-27T14:34:20', false, 0);
    await motion('2026-09-27T14:34:40', false, 1_000);
    d = await detail();
    expect(d.measurements.movedAt).toBe(T('2026-09-27T14:34:39').toISOString());
    expect(movedEvents(d)).toBe(3);
  });

  it('lista os alertas ativos', async () => {
    await sendFall();
    const res = await panel(env.app, w.anaCookie).get('/api/alerts/active');
    const list = res.json() as unknown[];
    expect(list).toHaveLength(1);
    alertSummarySchema.parse(list[0]);
  });
});

describe('pulseira de outra pessoa', () => {
  it('não mistura alertas entre idosos', async () => {
    const helena = await (await import('./helpers.js')).addElder(env.ctx, { name: 'Helena Ferreira', shortName: 'Helena', caregivers: [w.ana.id] });
    await addContact(env.ctx, helena.id, { name: 'Ana Souza', userId: w.ana.id });
    const { token } = await addDevice(env.ctx, { serial: 'EW-0003', elderId: helena.id });
    env.clock.set(T('2026-09-27T15:00:15'));
    const res = await deviceClient(env.app, token).events([alertEv({ triggeredAt: T('2026-09-27T15:00:00').getTime(), trigger: 'sos' })]);
    const id = res.json().results[0].alertId;
    const d = alertDetailSchema.parse((await panel(env.app, await login(env.app, 'ana@teste.app')).get(`/api/alerts/${id}`)).json());
    expect(d.elder.name).toBe('Helena Ferreira');
    // Pedro não acompanha a Helena
    expect((await panel(env.app, w.pedroCookie).get(`/api/alerts/${id}`)).statusCode).toBe(404);
  });
});
