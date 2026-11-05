import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StreamEvent } from '@elderwatch/shared';
import { T, addContact, addDevice, addElder, addUser, alertEv, deviceClient, login, makeEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T14:32:00' });
});
afterEach(() => env.close());

/**
 * Abre uma conexão SSE real, executa `act` depois do `hello` e coleta os eventos que chegarem
 * até `settleMs` depois da ação.
 */
async function collect(url: string, cookie: string, act: () => Promise<void>, settleMs = 800): Promise<StreamEvent[]> {
  const ctrl = new AbortController();
  const res = await fetch(url, { headers: { cookie }, signal: ctrl.signal });
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: StreamEvent[] = [];
  let buf = '';
  let actedAt = 0;
  const hardDeadline = Date.now() + 15_000;
  while (Date.now() < hardDeadline) {
    const remaining = actedAt ? actedAt + settleMs - Date.now() : 5000;
    if (actedAt && remaining <= 0) break;
    const chunk = await Promise.race([
      reader.read(),
      new Promise<{ value: undefined; done: false; timeout: true }>((r) => setTimeout(() => r({ value: undefined, done: false, timeout: true }), Math.max(10, remaining))),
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
      if (data) events.push(JSON.parse(data.slice(6)) as StreamEvent);
    }
    if (!actedAt && events.some((e) => e.type === 'hello')) {
      await act();
      actedAt = Date.now();
    }
  }
  ctrl.abort();
  return events;
}

describe('tempo real (SSE)', () => {
  it('entrega o alerta a quem acompanha e não a quem não acompanha (RN08)', async () => {
    const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
    const bia = await addUser(env.ctx, { name: 'Bia', email: 'bia@teste.app' });
    const maria = await addElder(env.ctx, { caregivers: [ana.id] });
    await addElder(env.ctx, { name: 'João', shortName: 'João', pronoun: 'ele', caregivers: [bia.id] });
    await addContact(env.ctx, maria.id, { name: 'Ana', userId: ana.id });
    const { token } = await addDevice(env.ctx, { serial: 'EW-0001', elderId: maria.id });
    const anaCookie = await login(env.app, 'ana@teste.app');
    const biaCookie = await login(env.app, 'bia@teste.app');
    const address = await env.app.listen({ port: 0, host: '127.0.0.1' });

    const anaEvents = await collect(`${address}/api/stream`, anaCookie, async () => {
      env.clock.set(T('2026-09-27T14:32:20'));
      await deviceClient(env.app, token).events([alertEv({ triggeredAt: T('2026-09-27T14:32:05').getTime() })]);
    });
    expect(anaEvents[0]).toMatchObject({ type: 'hello' });
    expect(anaEvents.some((e) => e.type === 'alert' && e.change === 'created' && e.elderId === maria.id)).toBe(true);
    expect(anaEvents.some((e) => e.type === 'person' && e.elderId === maria.id)).toBe(true);

    const biaEvents = await collect(`${address}/api/stream`, biaCookie, async () => {
      env.clock.set(T('2026-09-27T14:40:00'));
      await deviceClient(env.app, token).telemetry({ ts: T('2026-09-27T14:40:00').getTime() });
    });
    expect(biaEvents[0]).toMatchObject({ type: 'hello' });
    expect(biaEvents.filter((e) => e.type !== 'hello')).toEqual([]);
  });

  it('exige sessão', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/api/stream' });
    expect(res.statusCode).toBe(401);
  });
});
