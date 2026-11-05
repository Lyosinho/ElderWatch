#!/usr/bin/env node
/**
 * Linha de comando do simulador de pulseira do ElderWatch.
 *
 *   pnpm simulator -- --api http://localhost:3000 --token ewd.EW-0001.…        (uma pulseira, interativo)
 *   pnpm simulator -- --devices pulseiras.json                                   (várias pulseiras)
 *   pnpm simulator -- provision --email … --password … --serial EW-0004 --save pulseiras.json
 *   pnpm simulator -- scenario apresentacao --devices pulseiras.json [--fall-at 90]
 *
 * Detalhes em docs/SIMULADOR.md.
 */
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { VirtualBracelet, serialFromToken, type BraceletOptions, type OtaFailMode } from './bracelet.js';
import { loadDevicesFile, OTA_FAIL_MODES, upsertDevicesFile, type DeviceEntry } from './devices-file.js';
import { formatEntry, formatJson, type LogEntry, type LogSink } from './log.js';
import { provisionDevice } from './provision.js';
import {
  createPresentationBracelets,
  PRESENTATION_CAST,
  PRESENTATION_HELP,
  presentationAction,
  schedulePresentationBeats,
} from './scenario.js';
import { describeStep, loadScript, runScript } from './script.js';
import { formatStatus, HELP_LINE, HELP_TEXT, TerminalUi } from './terminal.js';

const USAGE = `Simulador de pulseira do ElderWatch

Uso:
  elderwatch-sim [run] --token <ewd.SERIAL.SEGREDO> [opções]
  elderwatch-sim [run] --devices <pulseiras.json> [opções]
  elderwatch-sim provision --email <admin> --password <senha> --serial <EW-0004> [--save pulseiras.json] [--rotate]
  elderwatch-sim scenario apresentacao (--devices <pulseiras.json> | --provision --email … --password …) [--fall-at <s>]
  elderwatch-sim help

Opções da pulseira:
  --api <url>            backend (padrão http://localhost:3000)
  --token <token>        token gerado no cadastro da pulseira
  --serial <serial>      número de série (padrão: o do token)
  --name <nome>          nome da pessoa (só exibição)
  --fw <versão>          versão do firmware (padrão 1.0.3 ou a gravada no estado)
  --data-dir <pasta>     estado e fila persistentes (padrão .sim-data)
  --fresh                apaga estado e fila antes de começar
  --hr-base <bpm>        média de batimentos (padrão 72)
  --spo2-base <%>        média de oxigenação (padrão 97)
  --battery <%>          carga inicial (padrão 80)
  --drain <%/h>          descarga por hora (padrão 2,2)
  --charging             começa no carregador
  --ssid <rede>          nome do Wi-Fi (padrão Casa_WiFi)
  --rssi <dBm>           sinal médio (padrão -58)
  --speed <n>            acelera telemetria, leituras e bateria (padrão 1)
  --fast-window          acelera também a janela de 15 s e o SOS
  --no-ntp               sem SNTP: hora vem do servidor
  --clock-skew <ms>      desvio inicial do relógio (com --no-ntp)
  --ota-fail <modo>      self-test | download | corrupt
  --seed <n>             semente das curvas
  --no-exercise          sem caminhadas aleatórias
  --tz <fuso>            fuso para o ritmo circadiano (padrão America/Sao_Paulo)

Execução:
  --script <arquivo>     roteiro de ações (ver docs/SIMULADOR.md)
  --non-interactive      sem teclado (CI, testes, segundo plano)
  --duration <s>         encerra depois de N segundos
  --log <pretty|json>    formato do registro (padrão pretty)
  --quiet                não mostra cada telemetria
  --verbose              mostra também leituras e detalhes da fila

Cadastro (provision):
  --email, --password    administrador do painel
  --serial, --label      pulseira a criar
  --rotate               se já existir, gera um token novo
  --save <arquivo>       grava/atualiza o arquivo de pulseiras

Cenário apresentacao:
  --fall-at <s>          queda automática da Maria depois de N segundos (ou tecla q)
  --jose-sos-at <s>      SOS do José cancelado em 4 s depois de N segundos (ou tecla j)
  --provision            cria/renova os tokens de EW-0001, EW-0002 e EW-0003 (com --email/--password)

${HELP_LINE}`;

type Values = Record<string, string | boolean | undefined>;

const OPTIONS = {
  api: { type: 'string' },
  token: { type: 'string' },
  serial: { type: 'string' },
  name: { type: 'string' },
  fw: { type: 'string' },
  'data-dir': { type: 'string' },
  fresh: { type: 'boolean' },
  'hr-base': { type: 'string' },
  'spo2-base': { type: 'string' },
  battery: { type: 'string' },
  drain: { type: 'string' },
  charging: { type: 'boolean' },
  ssid: { type: 'string' },
  rssi: { type: 'string' },
  speed: { type: 'string' },
  'fast-window': { type: 'boolean' },
  'no-ntp': { type: 'boolean' },
  'clock-skew': { type: 'string' },
  'ota-fail': { type: 'string' },
  seed: { type: 'string' },
  'no-exercise': { type: 'boolean' },
  tz: { type: 'string' },
  script: { type: 'string' },
  devices: { type: 'string' },
  'non-interactive': { type: 'boolean' },
  duration: { type: 'string' },
  log: { type: 'string' },
  quiet: { type: 'boolean' },
  verbose: { type: 'boolean' },
  email: { type: 'string' },
  password: { type: 'string' },
  label: { type: 'string' },
  save: { type: 'string' },
  rotate: { type: 'boolean' },
  'fall-at': { type: 'string' },
  'jose-sos-at': { type: 'string' },
  provision: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

class UsageError extends Error {}

/** Pasta padrão do estado: dentro do pacote do simulador, independente de onde o comando rodou. */
const DEFAULT_DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.sim-data');

/** Caminhos informados pelo usuário são relativos à pasta onde ele chamou o pnpm (INIT_CWD). */
export function resolveUserPath(p: string): string {
  return path.resolve(process.env.INIT_CWD ?? process.cwd(), p);
}

function num(v: Values, key: string, min?: number, max?: number): number | undefined {
  const raw = v[key];
  if (raw === undefined || typeof raw !== 'string') return undefined;
  const n = Number(raw.replace(',', '.'));
  if (!Number.isFinite(n)) throw new UsageError(`--${key} precisa ser um número (recebido "${raw}")`);
  if (min !== undefined && n < min) throw new UsageError(`--${key} deve ser ≥ ${min}`);
  if (max !== undefined && n > max) throw new UsageError(`--${key} deve ser ≤ ${max}`);
  return n;
}

function str(v: Values, key: string): string | undefined {
  const raw = v[key];
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

/** Interpreta os argumentos (exportado para testes). */
export function parseCli(argv: string[]): { command: string; sub: string | null; values: Values } {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  let parsed;
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw new UsageError(err instanceof Error ? err.message : String(err));
  }
  const positionals = parsed.positionals.filter((p) => p !== '--');
  const command = positionals[0] ?? 'run';
  if (!['run', 'provision', 'scenario', 'help'].includes(command)) {
    throw new UsageError(`Comando desconhecido: ${command}`);
  }
  return { command, sub: positionals[1] ?? null, values: parsed.values as Values };
}

/** Opções comuns de pulseira a partir das flags (sem token/serial). */
export function braceletDefaults(v: Values): Omit<BraceletOptions, 'token' | 'api'> {
  const otaFail = str(v, 'ota-fail');
  if (otaFail && !(OTA_FAIL_MODES as readonly string[]).includes(otaFail)) {
    throw new UsageError(`--ota-fail deve ser: ${OTA_FAIL_MODES.filter((m) => m !== 'none').join(', ')}`);
  }
  return {
    fw: str(v, 'fw'),
    dataDir: str(v, 'data-dir') ? resolveUserPath(str(v, 'data-dir')!) : DEFAULT_DATA_DIR,
    hrBase: num(v, 'hr-base', 40, 130),
    spo2Base: num(v, 'spo2-base', 85, 100),
    battery: num(v, 'battery', 0, 100),
    drainPerHour: num(v, 'drain', 0, 100),
    charging: v.charging === true ? true : undefined,
    ssid: str(v, 'ssid'),
    rssi: num(v, 'rssi', -100, -20),
    speed: num(v, 'speed', 0.1, 10_000),
    fastWindow: v['fast-window'] === true,
    ntp: v['no-ntp'] === true ? false : true,
    clockSkewMs: num(v, 'clock-skew'),
    otaFail: (otaFail as OtaFailMode | undefined) ?? 'none',
    seed: num(v, 'seed'),
    exercise: v['no-exercise'] === true ? false : undefined,
    tz: str(v, 'tz'),
    logTelemetry: v.quiet !== true,
  };
}

function entryToOptions(e: DeviceEntry, defaults: Omit<BraceletOptions, 'token' | 'api'>, api: string, log: LogSink): BraceletOptions {
  return {
    ...defaults,
    api,
    token: e.token,
    serial: e.serial ?? serialFromToken(e.token) ?? undefined,
    name: e.name,
    fw: e.fw ?? defaults.fw,
    hrBase: e.hrBase ?? defaults.hrBase,
    spo2Base: e.spo2Base ?? defaults.spo2Base,
    battery: e.battery ?? defaults.battery,
    drainPerHour: e.drain ?? defaults.drainPerHour,
    charging: e.charging ?? defaults.charging,
    ssid: e.ssid ?? defaults.ssid,
    rssi: e.rssi ?? defaults.rssi,
    onWrist: e.onWrist,
    otaFail: e.otaFail ?? defaults.otaFail,
    seed: e.seed ?? defaults.seed,
    exercise: e.exercise ?? defaults.exercise,
    log,
  };
}

interface Output {
  ui: TerminalUi | null;
  sink: LogSink;
  info(msg: string): void;
  close(): void;
}

function createOutput(v: Values, interactive: boolean): Output {
  const json = str(v, 'log') === 'json';
  if (str(v, 'log') && !['json', 'pretty'].includes(str(v, 'log')!)) throw new UsageError('--log deve ser pretty ou json');
  const verbose = v.verbose === true;
  if (json) {
    const sink: LogSink = (e: LogEntry) => {
      if (e.level === 'debug' && !verbose) return;
      process.stdout.write(`${formatJson(e)}\n`);
    };
    return {
      ui: null,
      sink,
      info: (msg) => sink({ ts: Date.now(), serial: '-', level: 'info', kind: 'system', msg }),
      close: () => {},
    };
  }
  const ui = new TerminalUi({ status: interactive && !!process.stdout.isTTY });
  const sink: LogSink = (e: LogEntry) => {
    if (e.level === 'debug' && !verbose) return;
    ui.print(formatEntry(e, ui.color));
  };
  return { ui, sink, info: (msg) => ui.print(msg), close: () => ui.close() };
}

/** Teclado em modo bruto; devolve uma função para desligar. */
function onKeys(handler: (key: string, ctrl: boolean) => void): () => void {
  if (!process.stdin.isTTY) return () => {};
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  const listener = (_str: string | undefined, key: { name?: string; sequence?: string; ctrl?: boolean }) => {
    const name = key?.name ?? key?.sequence ?? _str ?? '';
    handler(String(name).toLowerCase(), !!key?.ctrl);
  };
  process.stdin.on('keypress', listener);
  return () => {
    process.stdin.off('keypress', listener);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
  };
}

async function runBracelets(
  bracelets: VirtualBracelet[],
  out: Output,
  v: Values,
  interactive: boolean,
  keyAction?: (key: string, selected: VirtualBracelet) => string | null,
  helpText = HELP_TEXT,
  extra?: { stop?: () => void },
): Promise<void> {
  let selected = 0;
  let finished = false;
  let resolveExit!: () => void;
  const exited = new Promise<void>((r) => (resolveExit = r));

  out.ui?.setStatusProvider(() =>
    bracelets.map((b, i) => formatStatus(b.snapshot(), { selected: bracelets.length > 1 && i === selected, index: bracelets.length > 1 ? i : undefined })),
  );
  for (const b of bracelets) b.on('state', () => out.ui?.redraw());

  const shutdown = async (reason: string) => {
    if (finished) return;
    finished = true;
    out.info(`Encerrando (${reason})…`);
    extra?.stop?.();
    stopKeys();
    await Promise.all(bracelets.map((b) => b.stop()));
    out.close();
    resolveExit();
  };

  const stopKeys = interactive
    ? onKeys((key, ctrl) => {
        if (ctrl && key === 'c') return void shutdown('Ctrl+C');
        const b = bracelets[selected]!;
        if (/^[1-9]$/.test(key)) {
          const idx = Number(key) - 1;
          if (idx < bracelets.length) {
            selected = idx;
            out.info(`Pulseira selecionada: ${bracelets[idx]!.serial}${bracelets[idx]!.name ? ` (${bracelets[idx]!.name})` : ''}`);
          }
          return;
        }
        const custom = keyAction?.(key, b);
        if (custom) return void out.info(custom);
        switch (key) {
          case 'q':
            b.triggerFall();
            break;
          case 's':
            b.holdSos();
            break;
          case 'c':
            b.tap();
            break;
          case 'm':
            b.toggleMoving();
            break;
          case 'w':
            b.toggleWrist();
            break;
          case 'o':
            b.toggleNetwork();
            break;
          case 'b':
            b.cycleBattery();
            break;
          case 'l':
            b.toggleCharging();
            break;
          case 't':
            void b.sendTelemetryNow();
            break;
          case 'h':
            out.info(helpText);
            break;
          case 'x':
          case 'escape':
            void shutdown('tecla x');
            break;
          default:
            break;
        }
      })
    : () => {};

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await Promise.all(bracelets.map((b) => b.start()));
  if (interactive) out.info(helpText === HELP_TEXT ? HELP_LINE : helpText);

  const scriptFile = str(v, 'script');
  if (scriptFile) {
    const script = loadScript(resolveUserPath(scriptFile));
    out.info(`Roteiro: ${script.description ?? scriptFile} (${script.steps.length} passo(s))`);
    const run = runScript(script, bracelets, (step, targets) =>
      out.info(`[roteiro +${step.at}s] ${targets.map((t) => t.serial).join(', ')}: ${describeStep(step)}`),
    );
    void run.done.then((r) => {
      if (r === 'exit') void shutdown('fim do roteiro');
    });
  }
  const duration = num(v, 'duration', 1);
  if (duration) setTimeout(() => void shutdown(`duração de ${duration} s`), duration * 1000).unref?.();

  await exited;
}

async function commandRun(v: Values): Promise<void> {
  const interactive = v['non-interactive'] !== true && !!process.stdin.isTTY;
  const out = createOutput(v, interactive);
  const defaults = braceletDefaults(v);
  let api = str(v, 'api') ?? 'http://localhost:3000';
  let entries: DeviceEntry[];
  const devicesFile = str(v, 'devices');
  if (devicesFile) {
    const file = loadDevicesFile(resolveUserPath(devicesFile));
    api = str(v, 'api') ?? file.api ?? api;
    entries = file.devices;
  } else {
    const token = str(v, 'token');
    if (!token) throw new UsageError('Informe --token (ou --devices com várias pulseiras). Gere um token com o comando provision.');
    entries = [{ token, serial: str(v, 'serial'), name: str(v, 'name') }];
  }
  const bracelets = entries.map((e) => {
    const opts = entryToOptions(e, defaults, api, out.sink);
    const serial = opts.serial ?? serialFromToken(opts.token);
    if (v.fresh === true && serial && opts.dataDir) VirtualBracelet.wipe(opts.dataDir, serial);
    return new VirtualBracelet(opts);
  });
  out.info(`Simulando ${bracelets.length} pulseira(s) contra ${api}${defaults.speed && defaults.speed !== 1 ? ` (velocidade ${defaults.speed}×)` : ''}`);
  await runBracelets(bracelets, out, v, interactive);
}

async function commandProvision(v: Values): Promise<void> {
  const api = str(v, 'api') ?? 'http://localhost:3000';
  const email = str(v, 'email');
  const password = str(v, 'password');
  const serial = str(v, 'serial')?.toUpperCase();
  if (!email || !password || !serial) throw new UsageError('provision exige --email, --password e --serial');
  const r = await provisionDevice({ api, email, password, serial, label: str(v, 'label') ?? null, rotate: v.rotate === true });
  process.stdout.write(`${r.rotated ? 'Novo token gerado' : 'Pulseira cadastrada'}: ${r.serial}\n${r.token}\n`);
  const save = str(v, 'save');
  if (save) {
    const d = braceletDefaults(v);
    upsertDevicesFile(
      resolveUserPath(save),
      {
        serial: r.serial,
        token: r.token,
        ...(str(v, 'name') ? { name: str(v, 'name') } : {}),
        ...(d.hrBase !== undefined ? { hrBase: d.hrBase } : {}),
        ...(d.battery !== undefined ? { battery: d.battery } : {}),
        ...(d.ssid ? { ssid: d.ssid } : {}),
      },
      api,
    );
    process.stdout.write(`Gravado em ${save}\n`);
  }
}

async function commandScenario(sub: string | null, v: Values): Promise<void> {
  if (sub !== 'apresentacao') throw new UsageError('Cenários disponíveis: apresentacao');
  const interactive = v['non-interactive'] !== true && !!process.stdin.isTTY;
  let api = str(v, 'api') ?? 'http://localhost:3000';
  const tokens: Record<string, string> = {};
  const devicesFile = str(v, 'devices');
  if (devicesFile) {
    const file = loadDevicesFile(resolveUserPath(devicesFile));
    api = str(v, 'api') ?? file.api ?? api;
    for (const d of file.devices) {
      const serial = d.serial ?? serialFromToken(d.token);
      if (serial) tokens[serial] = d.token;
    }
  }
  if (v.provision === true) {
    const email = str(v, 'email');
    const password = str(v, 'password');
    if (!email || !password) throw new UsageError('--provision exige --email e --password de administrador');
    for (const c of PRESENTATION_CAST) {
      const r = await provisionDevice({ api, email, password, serial: c.serial, label: c.name, rotate: true });
      tokens[c.serial] = r.token;
      const save = str(v, 'save');
      if (save) upsertDevicesFile(resolveUserPath(save), { serial: c.serial, token: r.token, name: c.name }, api);
    }
  }
  const missing = PRESENTATION_CAST.filter((c) => !tokens[c.serial]).map((c) => `${c.serial} (${c.name})`);
  if (missing.length) {
    throw new UsageError(
      `Faltam tokens para: ${missing.join(', ')}. Use --devices com as três pulseiras ou --provision --email … --password ….`,
    );
  }
  const out = createOutput(v, interactive);
  const defaults = braceletDefaults(v);
  const bracelets = createPresentationBracelets({
    api,
    tokens,
    log: out.sink,
    speed: defaults.speed,
    fastWindow: defaults.fastWindow,
    dataDir: str(v, 'data-dir') ? resolveUserPath(str(v, 'data-dir')!) : path.join(DEFAULT_DATA_DIR, 'apresentacao'),
    logTelemetry: defaults.logTelemetry,
  });
  const fallAt = num(v, 'fall-at', 0);
  const joseSosAt = num(v, 'jose-sos-at', 0);
  out.info(
    `Cenário da apresentação: Maria (EW-0001), José (EW-0002) e Helena (EW-0003) em ${api}.${
      fallAt !== undefined ? ` Queda da Maria em ${fallAt} s.` : ' Tecla q: queda da Maria.'
    }`,
  );
  const stopBeats = schedulePresentationBeats(bracelets, { fallAt, joseSosAt }, (d) => out.info(`[cenário] ${d}`));
  await runBracelets(
    bracelets,
    out,
    v,
    interactive,
    (key) => presentationAction(key, bracelets),
    PRESENTATION_HELP,
    { stop: stopBeats },
  );
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  try {
    const { command, sub, values } = parseCli(argv);
    if (values.help === true || command === 'help') {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    if (command === 'provision') await commandProvision(values);
    else if (command === 'scenario') await commandScenario(sub, values);
    else await commandRun(values);
    return 0;
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`${err.message}\n\nUse "elderwatch-sim help" para ver as opções.\n`);
      return 2;
    }
    process.stderr.write(`Erro: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

const isEntry = (() => {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return /[\\/]cli\.(ts|js|mjs)$/.test(entry);
})();

if (isEntry) {
  void main().then((code) => {
    process.exitCode = code;
    // dá tempo de o terminal voltar ao modo normal antes de sair
    setTimeout(() => process.exit(code), 50).unref?.();
  });
}
