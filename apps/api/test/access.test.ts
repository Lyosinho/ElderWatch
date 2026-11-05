import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { overviewResponseSchema, peopleResponseSchema } from '@elderwatch/shared';
import { canDeliver } from '../src/realtime/sse.js';
import { T, addContact, addDevice, addElder, addUser, alertEv, deviceClient, login, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(() => env.close());

describe('cuidador só acessa os idosos vinculados (RN08, RNF12)', () => {
  it('isola pessoas, alertas, leituras, contatos e pulseiras', async () => {
    const { ctx, app } = env;
    const ana = await addUser(ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const bia = await addUser(ctx, { name: 'Bia Lima', email: 'bia@teste.app' });
    await addUser(ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const maria = await addElder(ctx, { name: 'Maria Aparecida', shortName: 'Maria', caregivers: [ana.id] });
    const joao = await addElder(ctx, { name: 'João Lima', shortName: 'João', pronoun: 'ele', caregivers: [bia.id] });
    await addContact(ctx, maria.id, { name: 'Ana Souza', userId: ana.id });
    await addContact(ctx, joao.id, { name: 'Bia Lima', userId: bia.id });
    await addDevice(ctx, { serial: 'EW-0001', elderId: maria.id });
    const { token } = await addDevice(ctx, { serial: 'EW-0002', elderId: joao.id });
    env.clock.set(T('2026-09-27T14:00:15'));
    const res = await deviceClient(app, token).events([alertEv({ triggeredAt: T('2026-09-27T14:00:00').getTime() })]);
    const joaoAlert = res.json().results[0].alertId as string;

    const a = panel(app, await login(app, 'ana@teste.app'));
    const people = peopleResponseSchema.parse((await a.get('/api/people')).json());
    expect(people.people.map((p) => p.elder.name)).toEqual(['Maria Aparecida']);
    const overview = overviewResponseSchema.parse((await a.get('/api/overview')).json());
    expect(overview.activeAlerts).toHaveLength(0);
    expect(overview.recipients.map((r) => r.name)).toEqual(['Ana Souza']);
    for (const url of [
      `/api/elders/${joao.id}`,
      `/api/elders/${joao.id}/readings?days=7`,
      `/api/elders/${joao.id}/contacts`,
      `/api/alerts/${joaoAlert}`,
    ]) {
      const r = await a.get(url);
      expect(r.statusCode, url).toBe(404);
    }
    expect((await a.post(`/api/alerts/${joaoAlert}/on-the-way`)).statusCode).toBe(404);
    expect((await a.post(`/api/alerts/${joaoAlert}/close`, { outcome: 'ok' })).statusCode).toBe(404);
    expect((await a.get(`/api/alerts?elderId=${joao.id}`)).statusCode).toBe(404);
    const devs = (await a.get('/api/devices')).json() as Array<{ serial: string }>;
    expect(devs.map((d) => d.serial)).toEqual(['EW-0001']);
    // rotas administrativas
    expect((await a.get('/api/users')).statusCode).toBe(403);
    expect((await a.get('/api/firmware')).statusCode).toBe(403);
    expect((await a.post('/api/devices', { serial: 'EW-0100', label: null })).statusCode).toBe(403);

    const adm = panel(app, await login(app, 'equipe@teste.app'));
    const all = peopleResponseSchema.parse((await adm.get('/api/people')).json());
    expect(all.people).toHaveLength(2);
    expect((await adm.get(`/api/alerts/${joaoAlert}`)).statusCode).toBe(200);
  });

  it('não entrega eventos de tempo real de outros idosos', () => {
    const user = { id: 'u', name: 'U', email: 'u@x', phone: null, role: 'caregiver' as const };
    const allowed = new Set(['e1']);
    expect(canDeliver(user, allowed, { elderId: 'e1', event: { type: 'person', elderId: 'e1' } })).toBe(true);
    expect(canDeliver(user, allowed, { elderId: 'e2', event: { type: 'person', elderId: 'e2' } })).toBe(false);
    expect(canDeliver(user, allowed, { elderId: null, event: { type: 'firmware' } })).toBe(false);
    expect(canDeliver({ ...user, role: 'admin' }, 'all', { elderId: null, event: { type: 'firmware' } })).toBe(true);
  });
});
