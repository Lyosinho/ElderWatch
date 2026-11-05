/**
 * Atualização remota (RF09, RF10, RNF08, RNF09, RN06, UC04) contra o servidor falso.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VirtualBracelet, validateImage, type BraceletOptions } from '../src/bracelet.js';
import { memorySink } from '../src/log.js';
import { FakeDeviceServer, TEST_TOKEN, fakeFirmware, offerFor } from './helpers/fake-server.js';

let server: FakeDeviceServer;
let dir: string;
let bracelets: VirtualBracelet[] = [];

function make(over: Partial<BraceletOptions> = {}): VirtualBracelet {
  const b = new VirtualBracelet({
    api: server.url,
    token: TEST_TOKEN,
    dataDir: dir,
    speed: 200,
    fastWindow: true,
    seed: 9,
    exercise: false,
    battery: 80,
    log: memorySink(),
    requestTimeoutMs: 3000,
    ...over,
  });
  bracelets.push(b);
  return b;
}

const otaStatuses = () => server.eventsOfType('ota').map((e) => (e.error ? `${e.status}:${e.error}` : e.status));

beforeEach(async () => {
  server = await new FakeDeviceServer().start();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-ota-'));
  bracelets = [];
});

afterEach(async () => {
  await Promise.all(bracelets.map((b) => b.stop()));
  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  expect(server.protocolErrors).toEqual([]);
});

describe('OTA', () => {
  it('baixa, confere o SHA-256, reinicia na outra partição e confirma depois do autoteste', async () => {
    const bin = fakeFirmware('1.0.4');
    server.ota = { offer: offerFor(bin, '1.0.4'), binary: bin };
    const b = make();
    const done = b.waitFor<{ status: string }>('ota', (e) => e.status === 'succeeded', 10_000);
    await b.start();
    await done;
    await server.waitUntil(() => otaStatuses().includes('succeeded'));
    expect(otaStatuses()).toEqual(['downloading', 'installed', 'succeeded']);
    expect(server.downloads).toBe(1);
    const snap = b.snapshot();
    expect(snap.fw).toBe('1.0.4');
    expect(snap.partition).toBe('ota_1');
    const boots = server.eventsOfType('boot');
    expect(boots.map((x) => `${x.fw}/${x.reset}/${x.partition}`)).toEqual(['1.0.3/poweron/ota_0', '1.0.4/software/ota_1']);
    // telemetria posterior já informa a versão nova
    await server.waitUntil(() => server.telemetry.some((t) => t.fw === '1.0.4'));
  });

  it('imagem corrompida no caminho é descartada e a pulseira continua na versão anterior (UC04 4a)', async () => {
    const bin = fakeFirmware('1.0.4');
    server.ota = { offer: offerFor(bin, '1.0.4'), binary: bin, corruptDownload: true };
    const b = make();
    await b.start();
    await server.waitUntil(() => otaStatuses().some((s) => s.startsWith('failed')));
    expect(otaStatuses()).toEqual(['downloading', 'failed:sha256_mismatch']);
    expect(b.snapshot().fw).toBe('1.0.3');
    expect(server.eventsOfType('boot')).toHaveLength(1);
  });

  it('versão nova que falha no autoteste volta sozinha para a anterior (RF10, UC04 6a)', async () => {
    const bin = fakeFirmware('1.0.5');
    server.ota = { offer: offerFor(bin, '1.0.5'), binary: bin };
    const b = make({ otaFail: 'self-test' });
    await b.start();
    await server.waitUntil(() => otaStatuses().some((s) => s.startsWith('rolled_back')), 10_000);
    expect(otaStatuses()).toEqual(['downloading', 'installed', 'rolled_back:self_test_failed']);
    const boots = server.eventsOfType('boot').map((x) => `${x.fw}/${x.partition}`);
    expect(boots).toEqual(['1.0.3/ota_0', '1.0.5/ota_1', '1.0.3/ota_0']);
    expect(b.snapshot().fw).toBe('1.0.3');
    // não tenta o mesmo job de novo
    await new Promise((r) => setTimeout(r, 400));
    expect(server.downloads).toBe(1);
  });

  it('bateria abaixo de 40% adia a atualização uma única vez (RNF09)', async () => {
    const bin = fakeFirmware('1.0.4');
    server.ota = { offer: offerFor(bin, '1.0.4'), binary: bin };
    const b = make({ battery: 30 });
    await b.start();
    await server.waitUntil(() => otaStatuses().length > 0);
    await server.waitUntil(() => server.telemetry.length >= 4);
    expect(otaStatuses()).toEqual(['postponed:low_battery']);
    expect(server.downloads).toBe(0);
    // com bateria suficiente, segue normalmente
    b.setBattery(85);
    await server.waitUntil(() => otaStatuses().includes('succeeded'), 10_000);
  });

  it('alerta em andamento adia a atualização (RN06)', async () => {
    const bin = fakeFirmware('1.0.4');
    const b = make();
    await b.start();
    await server.waitUntil(() => server.telemetry.length > 0);
    b.triggerFall();
    await b.waitFor('alert-registered');
    server.ota = { offer: offerFor(bin, '1.0.4'), binary: bin };
    await server.waitUntil(() => otaStatuses().length > 0);
    expect(otaStatuses()).toEqual(['postponed:alert_pending']);
    expect(server.downloads).toBe(0);
  });

  it('falha de download é informada', async () => {
    const bin = fakeFirmware('1.0.4');
    server.ota = { offer: offerFor(bin, '1.0.4'), binary: bin };
    const b = make({ otaFail: 'download' });
    await b.start();
    await server.waitUntil(() => otaStatuses().some((s) => s.startsWith('failed')));
    expect(otaStatuses()).toEqual(['downloading', 'failed:download_failed']);
    expect(b.snapshot().fw).toBe('1.0.3');
  });

  it('imagem sem o byte mágico ou com versão embutida diferente é rejeitada', async () => {
    const good = fakeFirmware('1.0.4');
    expect(validateImage(good, offerFor(good, '1.0.4'))).toBeNull();
    const noMagic = fakeFirmware('1.0.4', 4096, { magic: 0x00 });
    expect(validateImage(noMagic, offerFor(noMagic, '1.0.4'))).toMatch(/0xE9/);
    const wrong = fakeFirmware('1.0.4', 4096, { markerVersion: '1.0.9' });
    expect(validateImage(wrong, offerFor(wrong, '1.0.4'))).toMatch(/1\.0\.9/);

    server.ota = { offer: offerFor(noMagic, '1.0.4'), binary: noMagic };
    const b = make();
    await b.start();
    await server.waitUntil(() => otaStatuses().some((s) => s.startsWith('failed')));
    expect(otaStatuses()).toEqual(['downloading', 'failed:image_invalid']);
  });

  it('retoma o autoteste se o processo cair depois de instalar', async () => {
    const bin = fakeFirmware('1.0.4');
    const offer = offerFor(bin, '1.0.4', crypto.randomUUID());
    // estado gravado como se a pulseira tivesse acabado de instalar e reiniciar
    const stateDir = path.join(dir, 'EW-0001');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, 'state.json'),
      JSON.stringify({
        version: 1,
        serial: 'EW-0001',
        bootCount: 3,
        fw: '1.0.4',
        partition: 'ota_1',
        cfg: (await import('@elderwatch/shared')).DEFAULT_DEVICE_CONFIG,
        pendingOta: { jobId: offer.jobId, version: '1.0.4', previousVersion: '1.0.3', previousPartition: 'ota_0' },
        failedOtaJobs: [],
      }),
    );
    const b = make();
    await b.start();
    await server.waitUntil(() => otaStatuses().includes('succeeded'));
    expect(server.eventsOfType('boot')[0]).toMatchObject({ fw: '1.0.4', reset: 'software', partition: 'ota_1' });
    expect(b.snapshot().fw).toBe('1.0.4');
  });
});
