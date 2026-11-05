import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { braceletDefaults, parseCli } from '../src/cli.js';
import { loadDevicesFile, upsertDevicesFile } from '../src/devices-file.js';
import { provisionDevice, ProvisionError } from '../src/provision.js';
import { applyStep, describeStep, parseScript, runScript } from '../src/script.js';
import type { VirtualBracelet } from '../src/bracelet.js';
import { formatStatus, TerminalUi } from '../src/terminal.js';

describe('terminal', () => {
  it('imprime o registro acima das linhas de estado e as redesenha', () => {
    let out = '';
    const stream = { isTTY: true, columns: 80, write: (s: string) => ((out += s), true) } as unknown as NodeJS.WriteStream;
    const ui = new TerminalUi({ out: stream, status: true, color: false });
    ui.setStatusProvider(() => ['estado 1', 'estado 2']);
    ui.print('linha A');
    expect(out).toBe('linha A\nestado 1\nestado 2');
    out = '';
    ui.print('linha B');
    expect(out).toBe('\r\x1b[1A\x1b[Jlinha B\nestado 1\nestado 2');
    out = '';
    ui.close();
    expect(out).toBe('\r\x1b[1A\x1b[J');
  });

  it('sem terminal só imprime o registro', () => {
    let out = '';
    const stream = { isTTY: false, write: (s: string) => ((out += s), true) } as unknown as NodeJS.WriteStream;
    const ui = new TerminalUi({ out: stream });
    ui.setStatusProvider(() => ['estado']);
    ui.print('linha');
    ui.close();
    expect(out).toBe('linha\n');
  });
});

/** Pulseira de mentira que só registra as chamadas. */
function stubBracelet(serial: string) {
  const calls: string[] = [];
  const b = {
    serial,
    triggerFall: (f?: { impactG?: number }) => (calls.push(`fall:${f?.impactG ?? '-'}`), true),
    holdSos: (ms?: number) => (calls.push(`sos:${ms ?? '-'}`), 'holding'),
    tap: () => (calls.push('tap'), 'cancelled'),
    setMoving: (m: boolean) => calls.push(`moving:${m}`),
    setOnWrist: (w: boolean) => calls.push(`wrist:${w}`),
    setNetwork: (up: boolean) => calls.push(`net:${up}`),
    setBattery: (p: number) => calls.push(`battery:${p}`),
    setCharging: (c: boolean) => calls.push(`charging:${c}`),
    sendTelemetryNow: async () => void calls.push('telemetry'),
    startExercise: (m: number) => calls.push(`exercise:${m}`),
  };
  return { b: b as unknown as VirtualBracelet, calls };
}

describe('roteiros', () => {
  it('aceita objeto ou lista, ordena por horário e rejeita ação desconhecida', () => {
    const s = parseScript([
      { at: 30, action: 'move' },
      { at: 5, action: 'fall', impactG: 3.8 },
    ]);
    expect(s.steps.map((x) => x.at)).toEqual([5, 30]);
    expect(parseScript({ description: 'x', steps: [] }).description).toBe('x');
    expect(() => parseScript({ steps: [{ at: 1, action: 'voar' }] })).toThrow(/Roteiro inválido/);
    expect(() => parseScript({ steps: [{ at: -1, action: 'fall' }] })).toThrow();
  });

  it('descreve os passos em português', () => {
    expect(describeStep({ at: 0, action: 'fall', impactG: 3.8 })).toBe('queda (3.8 g)');
    expect(describeStep({ at: 0, action: 'wrist', value: false })).toBe('tira a pulseira');
    expect(describeStep({ at: 0, action: 'offline' })).toBe('Wi-Fi desligado');
  });

  it('aplica cada ação na pulseira certa', () => {
    const { b, calls } = stubBracelet('EW-0001');
    for (const step of parseScript([
      { at: 0, action: 'fall', impactG: 3.8 },
      { at: 0, action: 'sos', holdMs: 1500 },
      { at: 0, action: 'cancel' },
      { at: 0, action: 'still' },
      { at: 0, action: 'move' },
      { at: 0, action: 'wrist', value: false },
      { at: 0, action: 'offline' },
      { at: 0, action: 'online' },
      { at: 0, action: 'battery', value: 18 },
      { at: 0, action: 'charging' },
      { at: 0, action: 'exercise', minutes: 20 },
      { at: 0, action: 'telemetry' },
    ]).steps) {
      applyStep(step, [b]);
    }
    expect(calls).toEqual([
      'fall:3.8',
      'sos:1500',
      'tap',
      'moving:false',
      'moving:true',
      'wrist:false',
      'net:false',
      'net:true',
      'battery:18',
      'charging:true',
      'exercise:20',
      'telemetry',
    ]);
  });

  describe('agenda', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('executa nos horários e termina no exit; device escolhe a pulseira', async () => {
      const a = stubBracelet('EW-0001');
      const c = stubBracelet('EW-0002');
      const seen: string[] = [];
      const run = runScript(
        parseScript([
          { at: 10, action: 'fall' },
          { at: 20, action: 'sos', device: 'EW-0002' },
          { at: 25, action: 'battery', value: 5, device: '*' },
          { at: 30, action: 'exit' },
          { at: 40, action: 'move' },
        ]),
        [a.b, c.b],
        (step, targets) => seen.push(`${step.at}:${targets.map((t) => t.serial).join('+')}`),
      );
      vi.advanceTimersByTime(9_999);
      expect(a.calls).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(a.calls).toEqual(['fall:-']);
      vi.advanceTimersByTime(15_000);
      expect(c.calls).toEqual(['sos:-', 'battery:5']);
      expect(a.calls).toEqual(['fall:-', 'battery:5']);
      vi.advanceTimersByTime(5_000);
      await expect(run.done).resolves.toBe('exit');
      vi.advanceTimersByTime(20_000);
      expect(a.calls).not.toContain('moving:true');
      expect(seen).toEqual(['10:EW-0001', '20:EW-0002', '25:EW-0001+EW-0002', '30:EW-0001']);
    });

    it('acusa pulseira inexistente', () => {
      const a = stubBracelet('EW-0001');
      expect(() => runScript(parseScript([{ at: 1, action: 'fall', device: 'EW-9999' }]), [a.b])).toThrow(/EW-9999/);
    });
  });
});

describe('linha de comando', () => {
  it('aceita o "--" do pnpm, subcomandos e flags', () => {
    expect(parseCli(['--', '--token', 'x']).command).toBe('run');
    expect(parseCli(['scenario', 'apresentacao', '--fall-at', '90'])).toMatchObject({
      command: 'scenario',
      sub: 'apresentacao',
      values: { 'fall-at': '90' },
    });
    expect(() => parseCli(['--inexistente'])).toThrow();
    expect(() => parseCli(['voar'])).toThrow(/Comando desconhecido/);
  });

  it('converte e valida números', () => {
    const d = braceletDefaults(parseCli(['--battery', '18', '--speed', '60', '--no-ntp', '--fast-window', '--drain', '2,5']).values);
    expect(d).toMatchObject({ battery: 18, speed: 60, ntp: false, fastWindow: true, drainPerHour: 2.5 });
    expect(() => braceletDefaults(parseCli(['--battery', '120']).values)).toThrow(/≤ 100/);
    expect(() => braceletDefaults(parseCli(['--ota-fail', 'explodir']).values)).toThrow(/ota-fail/);
  });

  it('linha de estado mostra janela, alerta e falta de rede', () => {
    const base = {
      serial: 'EW-0001', name: 'Maria Aparecida', fw: '1.0.3', partition: 'ota_0' as const, bootCount: 1, running: true,
      sleeping: false, batteryPct: 64, batteryMv: 3880, charging: false, plugged: false, onWrist: true, moving: false,
      stillForMs: 57_000, ssid: 'Souza_Casa', rssi: -58, networkUp: true, connected: true, lastContactAt: Date.now(),
      lastRttMs: 42, offlineSinceMs: null, queueSize: 0, pendingReadings: 0, phase: 'followUp' as const,
      windowTrigger: null, windowRemainingMs: 0, alertId: 'x', cfgVersion: 1, clockSynced: true, lastHr: 118,
      lastSpo2: 95, ota: null, lastError: null,
    };
    expect(formatStatus(base)).toContain('ALERTA aberto · parada há 0:57');
    expect(formatStatus({ ...base, phase: 'window', windowTrigger: 'fall', windowRemainingMs: 11_200 })).toContain('JANELA queda 12 s');
    expect(formatStatus({ ...base, networkUp: false, connected: false, offlineSinceMs: 65_000 })).toContain('SEM REDE');
    expect(formatStatus({ ...base, sleeping: true })).toContain('DORMINDO');
  });
});

describe('arquivo de pulseiras', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-devs-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('inclui e atualiza pelo número de série', () => {
    const file = path.join(dir, 'pulseiras.json');
    upsertDevicesFile(file, { serial: 'EW-0002', token: `ewd.EW-0002.${'a'.repeat(43)}`, name: 'José Carlos' }, 'http://x');
    upsertDevicesFile(file, { serial: 'EW-0001', token: `ewd.EW-0001.${'b'.repeat(43)}`, hrBase: 72 });
    upsertDevicesFile(file, { serial: 'EW-0002', token: `ewd.EW-0002.${'c'.repeat(43)}` });
    const f = loadDevicesFile(file);
    expect(f.api).toBe('http://x');
    expect(f.devices.map((d) => d.serial)).toEqual(['EW-0001', 'EW-0002']);
    expect(f.devices[1]).toMatchObject({ name: 'José Carlos', token: `ewd.EW-0002.${'c'.repeat(43)}` });
  });

  it('explica o erro de um arquivo inválido', () => {
    const file = path.join(dir, 'ruim.json');
    fs.writeFileSync(file, JSON.stringify({ devices: [{ token: 'abc' }] }));
    expect(() => loadDevicesFile(file)).toThrow(/devices\.0\.token/);
  });
});

describe('cadastro pelo painel (provision)', () => {
  let srv: http.Server;
  let url = '';
  const seen: string[] = [];
  let exists = false;
  beforeEach(async () => {
    seen.length = 0;
    exists = false;
    srv = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      seen.push(`${req.method} ${req.url} xrw=${req.headers['x-requested-with']} cookie=${req.headers.cookie ?? '-'}`);
      const send = (status: number, data: unknown, headers: Record<string, string | string[]> = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(data));
      };
      if (req.url === '/api/auth/login') {
        if (body.password !== 'elderwatch') return send(401, { error: 'invalid_credentials', message: 'E-mail ou senha incorretos' });
        return send(200, { user: {} }, { 'Set-Cookie': ['ew_session=abc123; HttpOnly; Path=/; SameSite=Lax'] });
      }
      if (req.headers.cookie !== 'ew_session=abc123') return send(401, { error: 'unauthorized', message: 'Entre de novo' });
      const token = (s: string, ch: string) => `ewd.${s}.${ch.repeat(43)}`;
      if (req.method === 'POST' && req.url === '/api/devices') {
        if (exists) return send(409, { error: 'conflict', message: 'Número de série já cadastrado' });
        return send(201, { device: { id: 'd1', serial: body.serial }, token: token(body.serial, 'k') });
      }
      if (req.method === 'GET' && req.url === '/api/devices') return send(200, [{ id: 'd9', serial: 'EW-0004' }]);
      if (req.method === 'POST' && req.url === '/api/devices/d9/token') {
        return send(200, { device: { id: 'd9', serial: 'EW-0004' }, token: token('EW-0004', 'r') });
      }
      send(404, { error: 'not_found', message: 'nada' });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    srv.closeAllConnections?.();
    await new Promise<void>((r) => srv.close(() => r()));
  });

  it('entra como administrador e cria a pulseira com o cabeçalho anti-CSRF', async () => {
    const r = await provisionDevice({ api: url, email: 'equipe@elderwatch.app', password: 'elderwatch', serial: 'EW-0004' });
    expect(r).toMatchObject({ serial: 'EW-0004', deviceId: 'd1', rotated: false });
    expect(r.token).toBe(`ewd.EW-0004.${'k'.repeat(43)}`);
    expect(seen[1]).toBe('POST /api/devices xrw=elderwatch cookie=ew_session=abc123');
  });

  it('com --rotate gera token novo para pulseira existente', async () => {
    exists = true;
    const r = await provisionDevice({ api: url, email: 'e', password: 'elderwatch', serial: 'EW-0004', rotate: true });
    expect(r).toMatchObject({ deviceId: 'd9', rotated: true });
  });

  it('explica senha errada e conflito sem --rotate', async () => {
    await expect(provisionDevice({ api: url, email: 'e', password: 'x', serial: 'EW-0004' })).rejects.toThrow(/401.*senha/);
    exists = true;
    const err = await provisionDevice({ api: url, email: 'e', password: 'elderwatch', serial: 'EW-0004' }).catch((e) => e);
    expect(err).toBeInstanceOf(ProvisionError);
    expect((err as ProvisionError).status).toBe(409);
  });
});
