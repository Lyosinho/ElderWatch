import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { meSchema } from '@elderwatch/shared';
import { PASSWORD, addUser, cookieOf, login, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
  await addUser(env.ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
});
afterEach(() => env.close());

describe('login e sessão (RF19)', () => {
  it('entra, devolve o perfil e grava um cookie seguro', async () => {
    const res = await env.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-requested-with': 'elderwatch' },
      payload: { email: 'ANA@Teste.app', password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const me = meSchema.parse(res.json());
    expect(me.user.name).toBe('Ana Souza');
    expect(me.user.initials).toBe('AS');
    expect(me.pushPublicKey).toBe('BTestPublicKey');
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const cookie = cookieOf(res);
    const meRes = await panel(env.app, cookie).get('/api/me');
    expect(meRes.statusCode).toBe(200);
  });

  it('recusa senha errada com mensagem genérica', async () => {
    const res = await env.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-requested-with': 'elderwatch' },
      payload: { email: 'ana@teste.app', password: 'errada' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'invalid_credentials', message: 'E-mail ou senha incorretos.' });
    const unknown = await env.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-requested-with': 'elderwatch' },
      payload: { email: 'ninguem@teste.app', password: 'x' },
    });
    expect(unknown.json().message).toBe('E-mail ou senha incorretos.');
  });

  it('bloqueia após muitas tentativas erradas para o mesmo e-mail', async () => {
    for (let i = 0; i < 8; i++) {
      await env.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'x-requested-with': 'elderwatch' },
        payload: { email: 'ana@teste.app', password: 'errada' },
      });
    }
    const res = await env.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-requested-with': 'elderwatch' },
      payload: { email: 'ana@teste.app', password: PASSWORD },
    });
    expect(res.statusCode).toBe(429);
  });

  it('exige sessão nas rotas do painel', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/api/overview' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('unauthorized');
  });

  it('bloqueia escrita sem o cabeçalho anti-CSRF', async () => {
    const cookie = await login(env.app, 'ana@teste.app');
    const res = await env.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('csrf');
    const login2 = await env.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ana@teste.app', password: PASSWORD } });
    expect(login2.statusCode).toBe(403);
  });

  it('aplica CSRF e sessão também com o caminho codificado (%61pi)', async () => {
    const login = await env.app.inject({ method: 'POST', url: '/%61pi/auth/login', payload: { email: 'ana@teste.app', password: PASSWORD } });
    expect(login.statusCode).toBe(403);
    expect(login.json().error).toBe('csrf');
    const overview = await env.app.inject({ method: 'GET', url: '/%61pi/overview' });
    expect(overview.statusCode).toBe(401);
  });

  it('expira a sessão após 7 dias sem uso', async () => {
    const cookie = await login(env.app, 'ana@teste.app');
    env.clock.advance(6 * 24 * 3600_000);
    expect((await panel(env.app, cookie).get('/api/me')).statusCode).toBe(200);
    env.clock.advance(6 * 24 * 3600_000); // renovada no uso anterior: ainda dentro dos 7 dias
    expect((await panel(env.app, cookie).get('/api/me')).statusCode).toBe(200);
    env.clock.advance(8 * 24 * 3600_000);
    expect((await panel(env.app, cookie).get('/api/me')).statusCode).toBe(401);
  });

  it('expira a sessão após 30 dias mesmo com uso', async () => {
    const cookie = await login(env.app, 'ana@teste.app');
    for (let i = 0; i < 6; i++) {
      env.clock.advance(5 * 24 * 3600_000);
      await panel(env.app, cookie).get('/api/me');
    }
    expect((await panel(env.app, cookie).get('/api/me')).statusCode).toBe(401);
  });

  it('sai e invalida o cookie', async () => {
    const cookie = await login(env.app, 'ana@teste.app');
    expect((await panel(env.app, cookie).post('/api/auth/logout')).statusCode).toBe(204);
    expect((await panel(env.app, cookie).get('/api/me')).statusCode).toBe(401);
  });

  it('troca a senha, encerra as outras sessões e mantém a atual', async () => {
    const a = await login(env.app, 'ana@teste.app');
    const b = await login(env.app, 'ana@teste.app');
    const wrong = await panel(env.app, a).post('/api/me/password', { current: 'errada', next: 'nova-senha-123' });
    expect(wrong.statusCode).toBe(400);
    const ok = await panel(env.app, a).post('/api/me/password', { current: PASSWORD, next: 'nova-senha-123' });
    expect(ok.statusCode).toBe(204);
    expect((await panel(env.app, a).get('/api/me')).statusCode).toBe(200);
    expect((await panel(env.app, b).get('/api/me')).statusCode).toBe(401);
    await login(env.app, 'ana@teste.app', 'nova-senha-123');
  });

  it('atualiza o perfil normalizando o telefone', async () => {
    const cookie = await login(env.app, 'ana@teste.app');
    const res = await panel(env.app, cookie).patch('/api/me', { name: 'Ana P. Souza', phone: '(34) 99901-1122' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ name: 'Ana P. Souza', phone: '+5534999011122' });
  });

  it('responde a saúde sem autenticação', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.json()).toEqual({ ok: true, db: 'ok', version: '1.0.0' });
  });
});
