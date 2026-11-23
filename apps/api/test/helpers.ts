/**
 * Utilitários dos testes: aplicação completa sobre PGlite em memória, relógio manual e
 * envios de push/SMS falsos.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { eq } from 'drizzle-orm';
import type { AlertDeviceEvent, ContactInput, TelemetryRequest } from '@elderwatch/shared';
import { buildApp } from '../src/app.js';
import { ManualClock } from '../src/clock.js';
import { loadConfig } from '../src/config.js';
import { silentLogger, type AppContext } from '../src/context.js';
import { openDatabase } from '../src/db/client.js';
import { contacts, devices, elderCaregivers, elders, users } from '../src/db/schema.js';
import { hashPassword, sha256Hex } from '../src/lib/crypto.js';
import { FakePushSender } from '../src/notifications/push.js';
import { FakeSmsSender } from '../src/notifications/sms.js';
import { EventBus } from '../src/realtime/bus.js';
import { SystemMetrics } from '../src/system/metrics.js';
import { resetLoginThrottle } from '../src/auth/service.js';
import { makeDeviceToken } from '../src/modules/devices/service.js';

export const PASSWORD = 'senha-de-teste-123';
export const T = (local: string) => new Date(`${local}-03:00`);

export interface TestEnv {
  ctx: AppContext;
  app: FastifyInstance;
  clock: ManualClock;
  push: FakePushSender;
  sms: FakeSmsSender;
  close(): Promise<void>;
}

export async function makeEnv(opts: { at?: string; env?: Record<string, string> } = {}): Promise<TestEnv> {
  resetLoginThrottle();
  const config = loadConfig({ DATABASE_URL: 'pglite:memory', NODE_ENV: 'test', JOBS: 'false', APP_URL: 'https://painel.teste', ...opts.env });
  const handle = await openDatabase('pglite:memory');
  await handle.migrate();
  const clock = new ManualClock(T(opts.at ?? '2026-09-27T14:00:00'));
  const push = new FakePushSender(true, 'BTestPublicKey');
  const sms = new FakeSmsSender();
  const ctx: AppContext = { config, db: handle.db, clock, bus: new EventBus(), log: silentLogger, push, sms, metrics: new SystemMetrics(), newId: () => randomUUID() };
  const app = await buildApp(ctx);
  return {
    ctx,
    app,
    clock,
    push,
    sms,
    close: async () => {
      await app.close();
      await handle.close();
    },
  };
}

export async function addUser(ctx: AppContext, o: { name: string; email: string; role?: 'admin' | 'caregiver'; phone?: string }) {
  const [u] = await ctx.db
    .insert(users)
    .values({
      id: randomUUID(),
      name: o.name,
      email: o.email,
      phone: o.phone ?? null,
      passwordHash: await hashPassword(PASSWORD),
      role: o.role ?? 'caregiver',
      createdAt: ctx.clock.now(),
      updatedAt: ctx.clock.now(),
    })
    .returning();
  return u!;
}

export async function addElder(
  ctx: AppContext,
  o: { name?: string; shortName?: string; pronoun?: 'ela' | 'ele'; caregivers?: string[]; consent?: boolean; homeWifi?: string } = {},
) {
  const id = randomUUID();
  await ctx.db.insert(elders).values({
    id,
    name: o.name ?? 'Maria Aparecida',
    shortName: o.shortName ?? 'Maria',
    pronoun: o.pronoun ?? 'ela',
    birthDate: '1948-03-10',
    livingSituation: 'mora sozinha',
    addressLine: 'Rua Olegário Maciel, 412',
    district: 'Centro',
    city: 'Patos de Minas',
    accessNotesShort: 'Chave com a Dona Célia, casa 418',
    homeWifiSsid: o.homeWifi ?? 'Casa',
    consentAt: o.consent === false ? null : ctx.clock.now(),
    consentBy: o.consent === false ? null : 'Responsável',
    createdAt: ctx.clock.now(),
    updatedAt: ctx.clock.now(),
  });
  for (const userId of o.caregivers ?? []) await ctx.db.insert(elderCaregivers).values({ elderId: id, userId });
  const [e] = await ctx.db.select().from(elders).where(eq(elders.id, id));
  return e!;
}

export async function addContact(
  ctx: AppContext,
  elderId: string,
  o: Partial<ContactInput> & { name: string; position?: number },
) {
  const [c] = await ctx.db
    .insert(contacts)
    .values({
      id: randomUUID(),
      elderId,
      userId: o.userId ?? null,
      name: o.name,
      phone: o.phone ?? null,
      relationship: o.relationship ?? null,
      channels: o.channels ?? ['panel', 'push'],
      delaySeconds: o.delaySeconds ?? 0,
      triggerFilter: o.triggerFilter ?? 'all',
      scheduleStart: o.scheduleStart ?? null,
      scheduleEnd: o.scheduleEnd ?? null,
      active: o.active ?? true,
      position: o.position ?? 0,
      createdAt: ctx.clock.now(),
      updatedAt: ctx.clock.now(),
    })
    .returning();
  return c!;
}

export async function addDevice(ctx: AppContext, o: { serial: string; elderId?: string | null; status?: 'active' | 'inactive' | 'unassigned'; testMode?: boolean; fw?: string; battery?: number }) {
  const t = makeDeviceToken(o.serial);
  const id = randomUUID();
  await ctx.db.insert(devices).values({
    id,
    serial: o.serial,
    elderId: o.elderId ?? null,
    status: o.status ?? (o.elderId ? 'active' : 'unassigned'),
    tokenHash: t.hash,
    tokenHint: t.hint,
    testMode: o.testMode ?? false,
    fwVersion: o.fw ?? '1.0.3',
    batteryPct: o.battery ?? 80,
    onWrist: true,
    lastSeenAt: ctx.clock.now(),
    createdAt: ctx.clock.now(),
    updatedAt: ctx.clock.now(),
  });
  const [d] = await ctx.db.select().from(devices).where(eq(devices.id, id));
  return { device: d!, token: t.token };
}

export function cookieOf(res: LightMyRequestResponse): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const c = list.find((x) => x.startsWith('ew_session='));
  if (!c) throw new Error('sem cookie de sessão');
  return c.split(';')[0]!;
}

export async function login(app: FastifyInstance, email: string, password = PASSWORD): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'x-requested-with': 'elderwatch' },
    payload: { email, password },
  });
  if (res.statusCode !== 200) throw new Error(`login falhou: ${res.statusCode} ${res.body}`);
  return cookieOf(res);
}

/** Cliente do painel autenticado. */
export function panel(app: FastifyInstance, cookie: string) {
  const headers = { cookie, 'x-requested-with': 'elderwatch' };
  return {
    get: (url: string) => app.inject({ method: 'GET', url, headers }),
    post: (url: string, payload?: unknown) => app.inject({ method: 'POST', url, headers, ...(payload !== undefined ? { payload: payload as object } : {}) }),
    patch: (url: string, payload: unknown) => app.inject({ method: 'PATCH', url, headers, payload: payload as object }),
    del: (url: string, payload?: unknown) => app.inject({ method: 'DELETE', url, headers, ...(payload !== undefined ? { payload: payload as object } : {}) }),
  };
}

/** Cliente da API da pulseira. */
export function deviceClient(app: FastifyInstance, token: string) {
  const headers = { authorization: `Bearer ${token}`, 'x-firmware-version': '1.0.3' };
  return {
    telemetry: (body: Partial<TelemetryRequest> & { ts: number }) =>
      app.inject({ method: 'POST', url: '/api/device/v1/telemetry', headers, payload: telemetryBody(body) }),
    events: (events: unknown[]) => app.inject({ method: 'POST', url: '/api/device/v1/events', headers, payload: { events } }),
    firmware: (jobId: string) => app.inject({ method: 'GET', url: `/api/device/v1/firmware/${jobId}`, headers }),
  };
}

export function telemetryBody(o: Partial<TelemetryRequest> & { ts: number }): TelemetryRequest {
  return {
    fw: '1.0.3',
    boot: 3,
    uptime: 3600,
    battery: { pct: 80, mv: 4000, charging: false },
    wifi: { ssid: 'Casa', rssi: -60 },
    onWrist: true,
    queue: 0,
    heap: 150000,
    cfg: 1,
    readings: [],
    ...o,
  };
}

let evCounter = 0;
export function hexId(): string {
  evCounter += 1;
  return sha256Hex(`ev-${evCounter}-${Math.random()}`).slice(0, 32);
}

export function alertEv(o: Partial<AlertDeviceEvent> & { triggeredAt: number }): AlertDeviceEvent {
  return {
    id: hexId(),
    type: 'alert',
    trigger: 'fall',
    windowEndedAt: o.triggeredAt + 15_000,
    fw: '1.0.3',
    battery: 70,
    hr: 76,
    spo2: 97,
    fall: { impactG: 3.8, freeFallMs: 180, stillS: 15, orientationDeg: 70, thresholdG: 2.5 },
    ...o,
  };
}

/** Cenário básico: Ana (cuidadora), Pedro (cuidador), equipe (admin), Maria com pulseira ativa e três contatos. */
export async function basicWorld(env: TestEnv) {
  const { ctx, app } = env;
  const ana = await addUser(ctx, { name: 'Ana Souza', email: 'ana@teste.app' });
  const pedro = await addUser(ctx, { name: 'Pedro Souza', email: 'pedro@teste.app' });
  const admin = await addUser(ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
  const maria = await addElder(ctx, { caregivers: [ana.id, pedro.id] });
  const cAna = await addContact(ctx, maria.id, { name: 'Ana Souza', userId: ana.id, channels: ['panel', 'push'], position: 0 });
  const cPedro = await addContact(ctx, maria.id, { name: 'Pedro Souza', userId: pedro.id, channels: ['push'], delaySeconds: 60, position: 1 });
  const cLucia = await addContact(ctx, maria.id, { name: 'Dra. Lúcia Mendes', phone: '+5534999035566', channels: ['sms'], triggerFilter: 'falls_only', position: 2 });
  const { device, token } = await addDevice(ctx, { serial: 'EW-0001', elderId: maria.id });
  const anaCookie = await login(app, 'ana@teste.app');
  const pedroCookie = await login(app, 'pedro@teste.app');
  const adminCookie = await login(app, 'equipe@teste.app');
  return { ana, pedro, admin, maria, cAna, cPedro, cLucia, device, token, anaCookie, pedroCookie, adminCookie };
}

/** Registra push no navegador de um usuário. */
export async function subscribePush(app: FastifyInstance, cookie: string, endpoint: string) {
  const res = await panel(app, cookie).post('/api/push/subscriptions', {
    endpoint,
    keys: { p256dh: 'BOrdk'.padEnd(87, 'x'), auth: 'auth-key-123456' },
  });
  if (res.statusCode !== 204) throw new Error(`push subscribe: ${res.statusCode} ${res.body}`);
}
