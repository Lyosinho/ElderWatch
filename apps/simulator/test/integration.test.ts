/**
 * Pulseira virtual contra um servidor falso que valida o protocolo (docs/PROTOCOLO.md).
 * Tudo acelerado (velocidade 200×, janela de 15 s → 75 ms).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deviceConfigSchema, telemetryRequestSchema, DEFAULT_DEVICE_CONFIG } from '@elderwatch/shared';
import { VirtualBracelet, type BraceletOptions } from '../src/bracelet.js';
import { memorySink } from '../src/log.js';
import { FakeDeviceServer, TEST_TOKEN } from './helpers/fake-server.js';

let server: FakeDeviceServer;
let bracelets: VirtualBracelet[] = [];
let dir: string;

type TestBracelet = VirtualBracelet & { logs: ReturnType<typeof memorySink> };

function make(over: Partial<BraceletOptions> = {}): TestBracelet {
  const sink = memorySink();
  const b = new VirtualBracelet({
    api: server.url,
    token: TEST_TOKEN,
    dataDir: dir,
    speed: 200,
    fastWindow: true,
    seed: 42,
    exercise: false,
    log: sink,
    requestTimeoutMs: 3000,
    ...over,
  }) as TestBracelet;
  b.logs = sink;
  bracelets.push(b);
  return b;
}

beforeEach(async () => {
  server = await new FakeDeviceServer().start();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-sim-'));
  bracelets = [];
});

afterEach(async () => {
  await Promise.all(bracelets.map((b) => b.stop()));
  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  // tudo o que a pulseira enviou precisa respeitar o protocolo
  expect(server.protocolErrors).toEqual([]);
});

describe('rotina', () => {
  it('liga, registra o boot e envia telemetria com leituras válidas', async () => {
    const b = make({ battery: 64, ssid: 'Souza_Casa', hrBase: 72 });
    await b.start();
    await server.waitUntil(() => server.telemetry.some((t) => t.readings.length > 0) && server.eventsOfType('boot').length > 0);
    const boot = server.eventsOfType('boot')[0]!;
    expect(boot).toMatchObject({ fw: '1.0.3', reset: 'poweron', partition: 'ota_0' });
    const t = server.telemetry.find((x) => x.readings.length > 0)!;
    expect(t).toMatchObject({ fw: '1.0.3', onWrist: true, wifi: { ssid: 'Souza_Casa' }, battery: { pct: 64, charging: false } });
    expect(t.motion).toBeUndefined();
    const r = t.readings[0]!;
    expect(r.mode).toBe('routine');
    expect(Math.abs(r.ts - Date.now())).toBeLessThan(10_000);
    expect(r.hr).toBeGreaterThan(55);
    expect(r.hr).toBeLessThan(95);
    // o próprio pacote de telemetria passa no esquema compartilhado
    expect(telemetryRequestSchema.safeParse(b.buildTelemetry().body).success).toBe(true);
  });

  it('aplica a configuração nova enviada pelo servidor', async () => {
    server.cfg = deviceConfigSchema.parse({ ...DEFAULT_DEVICE_CONFIG, version: 7, telemetryS: 30, fall: { ...DEFAULT_DEVICE_CONFIG.fall, impactG: 3 } });
    const b = make();
    const cfg = b.waitFor<{ version: number }>('config');
    await b.start();
    expect((await cfg).version).toBe(7);
    expect(b.config.fall.impactG).toBe(3);
    await server.waitUntil(() => server.telemetry.some((t) => t.cfg === 7));
  });

  it('fora do pulso não mede e não detecta queda (D17)', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    b.setOnWrist(false);
    await server.waitUntil(() => server.telemetry.some((t) => t.onWrist === false));
    expect(b.triggerFall()).toBe(false);
    expect(b.snapshot().phase).toBe('idle');
  });
});

describe('alerta', () => {
  it('queda sem cancelamento vira alerta, entra em acompanhamento e sai quando o painel encerra', async () => {
    const b = make({ hrBase: 72 });
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    const registered = b.waitFor<{ alertId: string; status: string }>('alert-registered');
    expect(b.triggerFall({ impactG: 3.8, freeFallMs: 180, orientationDeg: 72 })).toBe(true);
    const reg = await registered;
    expect(reg.status).toBe('created');
    const [alert] = server.eventsOfType('alert');
    expect(alert).toMatchObject({ trigger: 'fall', fw: '1.0.3', fall: { impactG: 3.8, freeFallMs: 180, orientationDeg: 72, thresholdG: 2.5 } });
    expect(alert!.windowEndedAt - alert!.triggeredAt).toBeGreaterThanOrEqual(70); // janela de 15 s acelerada 200×
    expect(alert!.windowEndedAt - alert!.triggeredAt).toBeLessThan(1000);
    expect(reg.alertId).toBe(server.alertIds.get(alert!.id));

    // acompanhamento: telemetria com imobilidade e leituras do alerta
    await server.waitUntil(() => server.telemetry.some((t) => t.motion?.still === true && t.readings.some((r) => r.mode === 'alert')));
    expect(b.snapshot().phase).toBe('followUp');

    // a pessoa se mexe
    b.setMoving(true);
    await server.waitUntil(() => server.telemetry.some((t) => t.motion?.still === false));

    // o painel encerra o alerta
    const ended = b.waitFor('follow-up-ended');
    server.followUp = null;
    await ended;
    expect(b.snapshot().phase).toBe('idle');
  });

  it('SOS cancelado dentro da janela gera só o registro de cancelamento (D02)', async () => {
    const b = make();
    await b.start();
    const opened = b.waitFor('alert-window');
    expect(b.holdSos()).toBe('holding');
    await opened;
    expect(b.tap()).toBe('cancelled');
    await server.waitUntil(() => server.eventsOfType('alert_cancelled').length === 1);
    const c = server.eventsOfType('alert_cancelled')[0]!;
    expect(c.trigger).toBe('sos');
    expect(c.cancelledAt).toBeGreaterThanOrEqual(c.triggeredAt);
    await new Promise((r) => setTimeout(r, 200));
    expect(server.eventsOfType('alert')).toHaveLength(0);
    expect(b.snapshot().phase).toBe('idle');
  });

  it('toque curto não aciona o SOS', async () => {
    const b = make({ fastWindow: false, speed: 1 });
    await b.start();
    expect(b.holdSos(100)).toBe('holding');
    await new Promise((r) => setTimeout(r, 250));
    expect(b.snapshot().phase).toBe('idle');
    expect(b.logs.entries.some((e) => e.msg.includes('Toque curto'))).toBe(true);
  });

  it('sem rede o alerta fica na fila, vibra e é enviado quando a rede volta (RF07, RF08)', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    b.setNetwork(false);
    const notSent = b.waitFor<string>('vibration', (p) => p === 'notSent');
    b.triggerFall();
    await notSent;
    expect(b.snapshot().queueSize).toBeGreaterThanOrEqual(1);
    expect(b.snapshot().phase).toBe('pending');
    expect(server.eventsOfType('alert')).toHaveLength(0);
    const registered = b.waitFor('alert-registered');
    b.setNetwork(true);
    await registered;
    expect(server.eventsOfType('alert')).toHaveLength(1);
    expect(b.snapshot().queueSize).toBe(0);
  });

  it('resposta perdida: o reenvio é reconhecido como duplicado e mantém o alerta original (UC01 6a)', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    server.dropEventResponses = 1;
    const registered = b.waitFor<{ status: string; alertId: string }>('alert-registered');
    b.triggerFall();
    const reg = await registered;
    expect(reg.status).toBe('duplicate');
    const alerts = server.eventsOfType('alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]!.id).toBe(alerts[1]!.id);
    expect(reg.alertId).toBe(server.alertIds.get(alerts[0]!.id));
  });

  it('servidor fora do ar: tenta de novo com espera crescente e entrega depois', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    server.down = true;
    b.triggerFall();
    await b.waitFor('vibration', (p) => p === 'notSent');
    expect(b.logs.entries.some((e) => /Nova tentativa em 1 s/.test(e.msg))).toBe(true);
    server.down = false;
    await b.waitFor('alert-registered', undefined, 8000);
    expect(server.eventsOfType('alert')).toHaveLength(1);
  });

  it('pulseira inativa: alerta ignorado libera a pulseira', async () => {
    server.inactive = true;
    const b = make();
    await b.start();
    const ignored = b.waitFor<{ reason: string }>('alert-ignored');
    b.triggerFall();
    expect((await ignored).reason).toBe('device_inactive');
    expect(b.snapshot().phase).toBe('idle');
    expect(b.snapshot().queueSize).toBe(0);
  });

  it('lote recusado com 400 é descartado e não trava a pulseira', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.eventsOfType('boot').length > 0);
    server.rejectEventBatches = 1;
    const ignored = b.waitFor('alert-ignored');
    b.triggerFall();
    await ignored;
    expect(b.snapshot().queueSize).toBe(0);
    expect(b.snapshot().phase).toBe('idle');
    expect(b.triggerFall()).toBe(true);
  });

  it('evento invalidado pelo servidor sai da fila', async () => {
    server.resultOverride = (e) => (e.type === 'boot' ? { id: e.id, status: 'invalid' } : null);
    const b = make();
    await b.start();
    await server.waitUntil(() => server.eventsOfType('boot').length > 0);
    await new Promise((r) => setTimeout(r, 100));
    expect(b.queuedEvents()).toHaveLength(0);
  });
});

describe('rede, relógio e energia', () => {
  it('sem SNTP: telemetria com ts 0, leituras e eventos esperam o horário do servidor (D12)', async () => {
    const b = make({ ntp: false });
    await b.start();
    await server.waitUntil(() => server.telemetry.length >= 1);
    expect(server.telemetry[0]!.ts).toBe(0);
    expect(server.telemetry[0]!.readings).toHaveLength(0);
    await server.waitUntil(() => server.eventsOfType('boot').length === 1 && server.telemetry.some((t) => t.readings.length > 0));
    const boot = server.eventsOfType('boot')[0]!;
    expect(Math.abs(boot.at - Date.now())).toBeLessThan(10_000);
    const withReadings = server.telemetry.find((t) => t.readings.length > 0)!;
    expect(withReadings.ts).toBeGreaterThan(0);
    expect(Math.abs(withReadings.readings[0]!.ts - Date.now())).toBeLessThan(10_000);
  });

  it('sem conexão por mais de 2 min (acelerado) vibra o aviso de rede (RF08)', async () => {
    server.down = true;
    const b = make();
    await b.start();
    await b.waitFor('vibration', (p) => p === 'offline', 5000);
    expect(b.snapshot().connected).toBe(false);
  });

  it('token recusado aparece no registro', async () => {
    const b = make({ token: `ewd.EW-0001.${'B'.repeat(43)}` });
    await b.start();
    await b.waitFor('telemetry-error');
    await new Promise((r) => setTimeout(r, 50));
    expect(b.logs.entries.some((e) => e.msg.includes('Token recusado'))).toBe(true);
  });

  it('bateria crítica entra em sono profundo e acorda no carregador (D07)', async () => {
    const b = make();
    await b.start();
    await server.waitUntil(() => server.eventsOfType('boot').length === 1);
    const slept = b.waitFor('sleep');
    b.setBattery(0);
    await slept;
    expect(b.snapshot().sleeping).toBe(true);
    const rebooted = b.waitFor<{ reason: string }>('reboot');
    b.setCharging(true);
    expect((await rebooted).reason).toBe('deepsleep');
    await server.waitUntil(() => server.eventsOfType('boot').some((e) => e.reset === 'deepsleep'));
    await server.waitUntil(() => server.telemetry.some((t) => t.battery.charging === true));
  });

  it('a fila sobrevive a reinicializações do simulador', async () => {
    const b = make();
    b.setNetwork(false);
    await b.start();
    b.triggerFall();
    await b.waitFor('vibration', (p) => p === 'notSent');
    await b.stop();
    expect(server.eventsOfType('alert')).toHaveLength(0);
    const again = make();
    const registered = again.waitFor('alert-registered');
    await again.start();
    await registered;
    expect(server.eventsOfType('alert')).toHaveLength(1);
    expect(server.eventsOfType('boot').length).toBeGreaterThanOrEqual(2);
  });
});
