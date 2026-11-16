import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contactSchema, overviewResponseSchema, recipientSchema } from '@elderwatch/shared';
import { addContact, addDevice, addElder, addUser, login, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(() => env.close());

const base = {
  name: 'Dra. Lúcia Mendes',
  phone: '(34) 99903-5566',
  relationship: 'médica',
  userId: null,
  channels: ['sms'],
  delaySeconds: 0,
  triggerFilter: 'falls_only',
  scheduleStart: null,
  scheduleEnd: null,
  active: true,
};

describe('contatos de emergência (RF16, RN05)', () => {
  it('cadastra, altera e remove contatos', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const created = await p.post(`/api/elders/${maria.id}/contacts`, base);
    expect(created.statusCode).toBe(201);
    const c = contactSchema.parse(created.json());
    expect(c.phone).toBe('+5534999035566');
    const me = await p.post(`/api/elders/${maria.id}/contacts`, { ...base, name: 'Ana Souza', userId: ana.id, channels: ['panel', 'push'], triggerFilter: 'all' });
    expect(contactSchema.parse(me.json())).toMatchObject({ isMe: true, position: 1 });
    const upd = await p.patch(`/api/contacts/${c.id}`, { ...base, delaySeconds: 120 });
    expect(upd.json().delaySeconds).toBe(120);
    const list = (await p.get(`/api/elders/${maria.id}/contacts`)).json() as unknown[];
    expect(list).toHaveLength(2);
    expect((await p.del(`/api/contacts/${c.id}`)).statusCode).toBe(204);
  });

  it('valida canais × conta × telefone', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const outro = await addUser(env.ctx, { name: 'Outra Pessoa', email: 'outra@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    expect((await p.post(`/api/elders/${maria.id}/contacts`, { ...base, phone: null })).statusCode).toBe(400);
    expect((await p.post(`/api/elders/${maria.id}/contacts`, { ...base, channels: ['push'] })).statusCode).toBe(400);
    // conta que não acompanha a pessoa
    const r = await p.post(`/api/elders/${maria.id}/contacts`, { ...base, userId: outro.id, channels: ['push'] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('invalid_user');
  });

  it('impede remover ou pausar o último contato ativo de pulseira ativa (RN05)', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const only = await addContact(env.ctx, maria.id, { name: 'Ana Souza', userId: ana.id });
    await addDevice(env.ctx, { serial: 'EW-0001', elderId: maria.id });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const del = await p.del(`/api/contacts/${only.id}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error).toBe('last_contact');
    const pause = await p.patch(`/api/contacts/${only.id}`, { ...base, name: 'Ana Souza', userId: ana.id, channels: ['panel'], active: false });
    expect(pause.statusCode).toBe(409);
    // com outro contato ativo, pode remover
    await addContact(env.ctx, maria.id, { name: 'Vizinha', phone: '+5534999999999', channels: ['sms'] });
    expect((await p.del(`/api/contacts/${only.id}`)).statusCode).toBe(204);
  });

  it('agrupa os contatos de várias pessoas na visão geral e os edita juntos', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const jose = await addElder(env.ctx, { name: 'José Carlos', shortName: 'José', pronoun: 'ele', caregivers: [ana.id] });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const created = await p.post('/api/recipients', { contact: base, elderIds: [maria.id, jose.id] });
    expect(created.statusCode).toBe(201);
    const rec = recipientSchema.parse(created.json());
    expect(rec).toMatchObject({ key: 'phone:+5534999035566', elderIds: [maria.id, jose.id] });
    expect(rec.contactIds).toHaveLength(2);
    const upd = await p.patch(`/api/recipients/${encodeURIComponent(rec.key)}`, { ...base, delaySeconds: 60 });
    expect(upd.statusCode).toBe(200);
    const ov = overviewResponseSchema.parse((await p.get('/api/overview')).json());
    expect(ov.recipients).toHaveLength(1);
    expect(ov.recipients[0]).toMatchObject({ delaySeconds: 60, name: 'Dra. Lúcia Mendes' });
    expect((await p.del(`/api/recipients/${encodeURIComponent(rec.key)}`)).statusCode).toBe(204);
    expect(overviewResponseSchema.parse((await p.get('/api/overview')).json()).recipients).toHaveLength(0);
  });

  it('lista contas que podem ser ligadas a contatos', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const pedro = await addUser(env.ctx, { name: 'Pedro Souza', email: 'pedro@teste.app' });
    await addUser(env.ctx, { name: 'Estranho', email: 'x@teste.app' });
    const chefe = await addUser(env.ctx, { name: 'Chefe', email: 'chefe@teste.app', role: 'admin' });
    await addElder(env.ctx, { caregivers: [ana.id, pedro.id, chefe.id] });
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const opts = (await p.get('/api/users/options')).json() as Array<{ name: string }>;
    expect(opts.map((o) => o.name)).toEqual(['Ana Souza', 'Pedro Souza']);
  });

  it('o cuidador vê o contato ligado à conta de um administrador, mas só a administração altera (D26)', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
    const equipe = await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    const c = await addContact(env.ctx, maria.id, { name: 'Equipe', userId: equipe.id, channels: ['panel', 'push'] });
    const key = encodeURIComponent(`user:${equipe.id}`);
    const body = { ...base, name: 'Outro nome', userId: equipe.id, channels: ['panel', 'push'], triggerFilter: 'all' };
    const p = panel(env.app, await login(env.app, 'ana@teste.app'));
    const list = contactSchema.array().parse((await p.get(`/api/elders/${maria.id}/contacts`)).json());
    expect(list.map((x) => x.readOnly)).toEqual([true]);
    const ov = overviewResponseSchema.parse((await p.get('/api/overview')).json());
    expect(ov.recipients.map((r) => r.readOnly)).toEqual([true]);
    expect((await p.patch(`/api/contacts/${c.id}`, body)).statusCode).toBe(403);
    expect((await p.del(`/api/contacts/${c.id}`)).statusCode).toBe(403);
    expect((await p.patch(`/api/recipients/${key}`, body)).statusCode).toBe(403);
    expect((await p.del(`/api/recipients/${key}`)).statusCode).toBe(403);
    expect((await p.post(`/api/elders/${maria.id}/contacts`, body)).statusCode).toBe(403);
    const admin = panel(env.app, await login(env.app, 'equipe@teste.app'));
    const asAdmin = contactSchema.array().parse((await admin.get(`/api/elders/${maria.id}/contacts`)).json());
    expect(asAdmin.map((x) => x.readOnly)).toEqual([false]);
    expect((await admin.patch(`/api/contacts/${c.id}`, body)).statusCode).toBe(200);
  });
});
