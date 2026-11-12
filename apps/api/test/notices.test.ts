import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { overviewResponseSchema, peopleResponseSchema } from '@elderwatch/shared';
import { notices } from '../src/db/schema.js';
import { offlineTick } from '../src/modules/devices/notices.js';
import { T, basicWorld, deviceClient, makeEnv, panel, subscribePush, type TestEnv } from './helpers.js';

let env: TestEnv;
let w: Awaited<ReturnType<typeof basicWorld>>;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T08:00:00' });
  w = await basicWorld(env);
  await subscribePush(env.app, w.anaCookie, 'https://fcm.googleapis.com/fcm/send/ana');
});
afterEach(() => env.close());

const tele = (at: string, o: Record<string, unknown> = {}) => ({ ts: T(at).getTime(), ...o });

describe('avisos do dia', () => {
  it('bateria baixa avisa uma vez por descarga e rearma ao carregar', async () => {
    const dc = deviceClient(env.app, w.token);
    env.clock.set(T('2026-09-27T13:40:00'));
    await dc.telemetry(tele('2026-09-27T13:40:00', { battery: { pct: 21, mv: 3500, charging: false } }));
    env.clock.set(T('2026-09-27T13:50:00'));
    await dc.telemetry(tele('2026-09-27T13:50:00', { battery: { pct: 18, mv: 3460, charging: false } }));
    env.clock.set(T('2026-09-27T14:00:00'));
    await dc.telemetry(tele('2026-09-27T14:00:00', { battery: { pct: 16, mv: 3440, charging: false } }));
    let rows = await env.ctx.db.select().from(notices);
    expect(rows.map((r) => [r.type, r.data.batteryPct])).toEqual([['battery_low', 18]]);
    expect(env.push.sent).toHaveLength(1);
    expect(env.push.sent[0]!.payload).toMatchObject({
      kind: 'notice',
      critical: false,
      title: 'Bateria da Maria em 18%',
      body: 'Coloque a pulseira no carregador antes de ela dormir.',
    });
    const people = peopleResponseSchema.parse((await panel(env.app, w.anaCookie).get('/api/people')).json());
    expect(people.people[0]!.state).toBe('attention');
    expect(people.people[0]!.attention).toMatchObject({ kind: 'battery_low', batteryPct: 16 });
    // carregou e descarregou de novo → novo aviso
    env.clock.set(T('2026-09-27T15:00:00'));
    await dc.telemetry(tele('2026-09-27T15:00:00', { battery: { pct: 40, mv: 3700, charging: true } }));
    env.clock.set(T('2026-09-27T22:00:00'));
    await dc.telemetry(tele('2026-09-27T22:00:00', { battery: { pct: 19, mv: 3470, charging: false } }));
    rows = await env.ctx.db.select().from(notices);
    expect(rows.filter((r) => r.type === 'battery_low')).toHaveLength(2);
  });

  it('fora do pulso: abre e fecha o aviso com a duração', async () => {
    const dc = deviceClient(env.app, w.token);
    env.clock.set(T('2026-09-27T08:14:39'));
    await dc.telemetry(tele('2026-09-27T08:14:39', { onWrist: false }));
    const people = peopleResponseSchema.parse((await panel(env.app, w.anaCookie).get('/api/people')).json());
    expect(people.people[0]!.attention?.kind).toBe('off_wrist');
    env.clock.set(T('2026-09-27T08:44:39'));
    await dc.telemetry(tele('2026-09-27T08:44:39', { onWrist: true }));
    env.clock.set(T('2026-09-27T08:46:00'));
    const ov = overviewResponseSchema.parse((await panel(env.app, w.anaCookie).get('/api/overview')).json());
    expect(ov.today[0]).toMatchObject({ kind: 'off_wrist', at: T('2026-09-27T08:14:39').toISOString(), data: { durationMs: 30 * 60_000 } });
    expect(ov.people[0]!.state).toBe('ok');
  });

  it('sem sinal por 5 min: avisa, empurra e registra a volta', async () => {
    const dc = deviceClient(env.app, w.token);
    env.clock.set(T('2026-09-27T10:00:00'));
    await dc.telemetry(tele('2026-09-27T10:00:00'));
    env.clock.set(T('2026-09-27T10:04:59'));
    expect(await offlineTick(env.ctx)).toBe(0);
    env.clock.set(T('2026-09-27T10:05:01'));
    expect(await offlineTick(env.ctx)).toBe(1);
    expect(await offlineTick(env.ctx)).toBe(0); // uma vez só
    expect(env.push.sent.at(-1)!.payload.title).toBe('Pulseira da Maria sem sinal');
    const people = peopleResponseSchema.parse((await panel(env.app, w.anaCookie).get('/api/people')).json());
    expect(people.people[0]!.attention?.kind).toBe('offline');
    env.clock.set(T('2026-09-27T10:20:00'));
    await dc.telemetry(tele('2026-09-27T10:20:00'));
    const rows = await env.ctx.db.select().from(notices);
    const offline = rows.find((r) => r.type === 'device_offline')!;
    expect(offline.endedAt?.toISOString()).toBe(T('2026-09-27T10:20:00').toISOString());
    expect(rows.some((r) => r.type === 'device_online')).toBe(false);
    const overview = overviewResponseSchema.parse((await panel(env.app, w.anaCookie).get('/api/overview')).json());
    const feed = overview.today.filter((i) => i.kind === 'device_offline');
    expect(feed).toHaveLength(1);
    expect(feed[0]!.data.durationMs).toBe(offline.endedAt!.getTime() - offline.at.getTime());
  });
});
