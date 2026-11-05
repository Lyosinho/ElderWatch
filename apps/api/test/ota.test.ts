import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { firmwareReleaseSchema, otaJobSchema, telemetryResponseSchema } from '@elderwatch/shared';
import { eq } from 'drizzle-orm';
import { devices, notices, otaJobs } from '../src/db/schema.js';
import { OTA_PARTITION_BYTES, readVersionMarker, validateFirmwareImage } from '../src/modules/firmware/service.js';
import { demoFirmwareBinary } from '../src/seed/data.js';
import { T, addContact, addDevice, addElder, addUser, alertEv, deviceClient, hexId, login, makeEnv, panel, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv({ at: '2026-09-27T10:00:00' });
});
afterEach(() => env.close());

function multipart(fields: Record<string, string>, file?: { name: string; data: Buffer }) {
  const boundary = '----ElderWatchTeste';
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
    parts.push(file.data, Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

async function setup() {
  await addUser(env.ctx, { name: 'Equipe', email: 'equipe@teste.app', role: 'admin' });
  const ana = await addUser(env.ctx, { name: 'Ana', email: 'ana@teste.app' });
  const elder = await addElder(env.ctx, { caregivers: [ana.id] });
  await addContact(env.ctx, elder.id, { name: 'Ana', userId: ana.id });
  const { device, token } = await addDevice(env.ctx, { serial: 'EW-0001', elderId: elder.id, fw: '1.0.3' });
  const cookie = await login(env.app, 'equipe@teste.app');
  const upload = async (version: string, data: Buffer) => {
    const m = multipart({ version, notes: 'Notas da versão' }, { name: `elderwatch-${version}.bin`, data });
    return env.app.inject({ method: 'POST', url: '/api/firmware', headers: { ...m.headers, cookie, 'x-requested-with': 'elderwatch' }, payload: m.payload });
  };
  return { device, token, adm: panel(env.app, cookie), upload, elder };
}

describe('validação do binário (RNF08)', () => {
  it('aceita imagem do ESP32-C3 com a marca de versão certa', () => {
    const bin = demoFirmwareBinary('1.0.4');
    expect(readVersionMarker(bin)).toBe('1.0.4');
    expect(validateFirmwareImage(bin, '1.0.4').sha256).toBe(createHash('sha256').update(bin).digest('hex'));
  });

  it('recusa arquivo inválido, de outro chip, grande demais ou de outra versão', () => {
    const bin = demoFirmwareBinary('1.0.4');
    const notEsp = Buffer.from(bin);
    notEsp[0] = 0x00;
    expect(() => validateFirmwareImage(notEsp, '1.0.4')).toThrowError(/cabeçalho inválido/);
    const otherChip = Buffer.from(bin);
    otherChip.writeUInt16LE(0x0009, 12);
    expect(() => validateFirmwareImage(otherChip, '1.0.4')).toThrowError(/ESP32-C3/);
    const big = Buffer.alloc(OTA_PARTITION_BYTES + 1, 0);
    big[0] = 0xe9;
    expect(() => validateFirmwareImage(big, '1.0.4')).toThrowError(/não cabe/);
    expect(() => validateFirmwareImage(bin, '1.0.5')).toThrowError(/versão 1.0.4/);
    const noMarker = Buffer.from(bin);
    noMarker.fill(0xff, 200, 400);
    expect(() => validateFirmwareImage(noMarker, '1.0.4')).toThrowError(/marca de versão/);
  });
});

describe('atualização remota (RF09, RF10, RF18, UC04)', () => {
  it('upload → publicação → oferta → download verificado → sucesso', async () => {
    const { device, token, adm, upload } = await setup();
    const up = await upload('1.0.4', demoFirmwareBinary('1.0.4'));
    expect(up.statusCode).toBe(201);
    const rel = firmwareReleaseSchema.parse(up.json());
    expect(rel.status).toBe('draft');
    expect((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).statusCode).toBe(409);
    const dc = deviceClient(env.app, token);
    // rascunho não é oferecido
    expect((await dc.telemetry({ ts: env.clock.nowMs(), battery: { pct: 80, mv: 4000, charging: false } })).json().ota).toBeNull();
    expect((await adm.post(`/api/firmware/${rel.id}/publish`)).json().status).toBe('published');

    const t = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs(), battery: { pct: 80, mv: 4000, charging: false } })).json());
    expect(t.ota).toMatchObject({ version: '1.0.4', size: rel.sizeBytes, sha256: rel.sha256, url: `/api/device/v1/firmware/${t.ota!.jobId}` });
    const dl = await dc.firmware(t.ota!.jobId);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['x-firmware-sha256']).toBe(rel.sha256);
    expect(createHash('sha256').update(dl.rawPayload).digest('hex')).toBe(rel.sha256);

    const ev = (status: string, extra: Record<string, unknown> = {}) => ({ id: hexId(), type: 'ota', at: env.clock.nowMs(), jobId: t.ota!.jobId, status, version: '1.0.4', ...extra });
    await dc.events([ev('downloading'), ev('installed')]);
    expect((await env.ctx.db.select().from(otaJobs).where(eq(otaJobs.id, t.ota!.jobId)))[0]!.status).toBe('rebooting');
    env.clock.advance(60_000);
    await dc.events([ev('succeeded')]);
    const [job] = await env.ctx.db.select().from(otaJobs).where(eq(otaJobs.id, t.ota!.jobId));
    expect(job!.status).toBe('succeeded');
    const [d] = await env.ctx.db.select().from(devices).where(eq(devices.id, device.id));
    expect(d!.fwVersion).toBe('1.0.4');
    const n = await env.ctx.db.select().from(notices);
    expect(n.map((x) => [x.type, x.data.version, x.data.fromVersion])).toEqual([['firmware_updated', '1.0.4', '1.0.3']]);
    const list = (await adm.get('/api/firmware')).json() as Array<{ version: string; stats: { succeeded: number; devicesOnVersion: number } }>;
    expect(list[0]).toMatchObject({ version: '1.0.4', stats: { succeeded: 1, devicesOnVersion: 1 } });
    // já atualizada: nada mais a oferecer
    expect((await dc.telemetry({ ts: env.clock.nowMs(), fw: '1.0.4' })).json().ota).toBeNull();
  });

  it('bloqueia com bateria abaixo de 40% e com alerta aberto (RNF09, RN06)', async () => {
    const { device, token, adm, upload } = await setup();
    const rel = firmwareReleaseSchema.parse((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).json());
    await adm.post(`/api/firmware/${rel.id}/publish`);
    const dc = deviceClient(env.app, token);
    expect((await dc.telemetry({ ts: env.clock.nowMs(), battery: { pct: 39, mv: 3700, charging: false } })).json().ota).toBeNull();
    // alerta aberto
    env.clock.set(T('2026-09-27T10:05:15'));
    await dc.events([alertEv({ triggeredAt: T('2026-09-27T10:05:00').getTime() })]);
    expect((await dc.telemetry({ ts: env.clock.nowMs(), battery: { pct: 90, mv: 4100, charging: false } })).json().ota).toBeNull();
    // e o administrador também não consegue mandar
    const [job] = await env.ctx.db.select().from(otaJobs);
    await env.ctx.db.delete(otaJobs).where(eq(otaJobs.id, job!.id));
    const req = await adm.post(`/api/devices/${device.id}/ota`, { releaseId: rel.id });
    expect(req.statusCode).toBe(409);
    expect(req.json().error).toBe('alert_open');
  });

  it('imagem corrompida no caminho: a pulseira recusa e o job falha (UC04 4a)', async () => {
    const { device, token, adm, upload } = await setup();
    const rel = firmwareReleaseSchema.parse((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).json());
    const created = await adm.post(`/api/devices/${device.id}/ota`, { releaseId: rel.id, faultInjection: 'corrupt_download' });
    expect(created.statusCode).toBe(201);
    const job = otaJobSchema.parse(created.json());
    expect(job).toMatchObject({ status: 'pending', faultInjection: 'corrupt_download', fromVersion: '1.0.3' });
    const dc = deviceClient(env.app, token);
    const t = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs() })).json());
    expect(t.ota?.jobId).toBe(job.id);
    const dl = await dc.firmware(job.id);
    expect(dl.headers['x-firmware-sha256']).toBe(rel.sha256);
    expect(createHash('sha256').update(dl.rawPayload).digest('hex')).not.toBe(rel.sha256);
    expect(dl.rawPayload.length).toBe(rel.sizeBytes);
    await dc.events([{ id: hexId(), type: 'ota', at: env.clock.nowMs(), jobId: job.id, status: 'failed', version: '1.0.4', error: 'sha256_mismatch' }]);
    const [j] = await env.ctx.db.select().from(otaJobs);
    expect(j).toMatchObject({ status: 'failed', error: 'sha256_mismatch' });
    const [d] = await env.ctx.db.select().from(devices);
    expect(d!.fwVersion).toBe('1.0.3');
  });

  it('versão que não confirma o boot volta sozinha (RF10, UC04 6a) e não é reoferecida', async () => {
    const { token, adm, upload } = await setup();
    const rel = firmwareReleaseSchema.parse((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).json());
    await adm.post(`/api/firmware/${rel.id}/publish`);
    const dc = deviceClient(env.app, token);
    const t = telemetryResponseSchema.parse((await dc.telemetry({ ts: env.clock.nowMs() })).json());
    const ev = (status: string, extra: Record<string, unknown> = {}) => ({ id: hexId(), type: 'ota', at: env.clock.nowMs(), jobId: t.ota!.jobId, status, version: '1.0.4', ...extra });
    await dc.events([ev('downloading'), ev('installed')]);
    env.clock.advance(120_000);
    await dc.events([ev('rolled_back', { error: 'self_test_failed' })]);
    const [j] = await env.ctx.db.select().from(otaJobs);
    expect(j).toMatchObject({ status: 'rolled_back', error: 'self_test_failed' });
    const n = (await env.ctx.db.select().from(notices)).map((x) => x.type);
    expect(n).toEqual(['firmware_rollback']);
    expect((await dc.telemetry({ ts: env.clock.nowMs(), fw: '1.0.3' })).json().ota).toBeNull();
  });

  it('só a pulseira dona do job baixa o binário', async () => {
    const { device, adm, upload } = await setup();
    const rel = firmwareReleaseSchema.parse((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).json());
    const job = otaJobSchema.parse((await adm.post(`/api/devices/${device.id}/ota`, { releaseId: rel.id })).json());
    const other = await addDevice(env.ctx, { serial: 'EW-0002' });
    expect((await deviceClient(env.app, other.token).firmware(job.id)).statusCode).toBe(404);
    // cancelar enquanto pendente
    expect((await adm.del(`/api/devices/${device.id}/ota`)).statusCode).toBe(204);
    expect((await adm.del(`/api/devices/${device.id}/ota`)).statusCode).toBe(404);
  });

  it('retirar uma versão cancela as ofertas pendentes; rascunho pode ser excluído', async () => {
    const { device, adm, upload } = await setup();
    const rel = firmwareReleaseSchema.parse((await upload('1.0.4', demoFirmwareBinary('1.0.4'))).json());
    await adm.post(`/api/devices/${device.id}/ota`, { releaseId: rel.id });
    expect((await adm.post(`/api/firmware/${rel.id}/retire`)).json().status).toBe('retired');
    const [j] = await env.ctx.db.select().from(otaJobs);
    expect(j!.status).toBe('cancelled');
    const draft = firmwareReleaseSchema.parse((await upload('1.0.5', demoFirmwareBinary('1.0.5'))).json());
    expect((await adm.del(`/api/firmware/${draft.id}`)).statusCode).toBe(204);
  });
});
