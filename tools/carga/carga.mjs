#!/usr/bin/env node
/**
 * Teste de carga: N pulseiras virtuais mandam telemetria a cada 5 s, como o firmware 1.1.12,
 * com um batimento por envio, em estágios crescentes. Mede cada requisição no cliente e lê a tela
 * "Saúde do sistema" no fim de cada estágio (memória do processo e p95 medido no servidor).
 *
 *   CARGA_SENHA=… node tools/carga/carga.mjs --api http://localhost:3000 --email equipe@elderwatch.app \
 *     [--estagios 10,50,100,200] [--estagio-s 60] [--intervalo-s 5] [--saida carga.json] [--manter]
 *
 * As pulseiras de teste (EW-CARGA-001…) são criadas sem pessoa vinculada e apagadas no fim. Sem
 * pessoa, o servidor não grava as leituras de batimento: a carga real por envio é um pouco maior.
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';

const { values: opt } = parseArgs({
  options: {
    api: { type: 'string', default: 'http://localhost:3000' },
    email: { type: 'string' },
    estagios: { type: 'string', default: '10,50,100,200' },
    'estagio-s': { type: 'string', default: '60' },
    'intervalo-s': { type: 'string', default: '5' },
    prefixo: { type: 'string', default: 'EW-CARGA-' },
    saida: { type: 'string' },
    manter: { type: 'boolean', default: false },
  },
});

const API = opt.api.replace(/\/+$/, '');
const password = process.env.CARGA_SENHA;
if (!opt.email || !password) {
  console.error('Informe --email e a senha na variável CARGA_SENHA.');
  process.exit(2);
}
const stages = opt.estagios.split(',').map(Number);
const stageMs = Number(opt['estagio-s']) * 1000;
const intervalMs = Number(opt['intervalo-s']) * 1000;
const PANEL = { 'content-type': 'application/json', 'x-requested-with': 'elderwatch' };

async function login() {
  const res = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: PANEL, body: JSON.stringify({ email: opt.email, password }) });
  if (!res.ok) throw new Error(`login: HTTP ${res.status}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

const cookie = await login();
const panel = (path, init = {}) => fetch(`${API}${path}`, { ...init, headers: { ...PANEL, cookie, ...init.headers } });

async function removeTestDevices() {
  const list = await (await panel('/api/devices')).json();
  const ours = list.filter((d) => d.serial.startsWith(opt.prefixo));
  for (const d of ours) await panel(`/api/devices/${d.id}`, { method: 'DELETE' });
  return ours.length;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

const leftovers = await removeTestDevices();
if (leftovers) console.log(`removidas ${leftovers} pulseiras de teste de uma execução anterior`);

const max = Math.max(...stages);
const devices = [];
for (let i = 1; i <= max; i += 1) {
  const serial = `${opt.prefixo}${String(i).padStart(3, '0')}`;
  const res = await panel('/api/devices', { method: 'POST', body: JSON.stringify({ serial, label: 'Teste de carga' }) });
  if (res.status !== 201) throw new Error(`cadastro de ${serial}: HTTP ${res.status}`);
  const { device, token } = await res.json();
  devices.push({ id: device.id, serial, token, boot: 1, sent: 0 });
}
console.log(`${devices.length} pulseiras de teste cadastradas em ${API}`);

let stage = 0;
const samples = [];
const startedAt = Date.now();

async function sendTelemetry(d) {
  const ts = Date.now();
  const body = {
    fw: '1.1.12',
    boot: d.boot,
    uptime: Math.round((ts - startedAt) / 1000),
    ts,
    battery: { pct: 80, mv: 3950, charging: false },
    wifi: { ssid: 'Casa', rssi: -58 },
    onWrist: true,
    queue: 0,
    heap: 150_000,
    cfg: 1,
    readings: [{ ts: ts - 1000, hr: 60 + Math.round(Math.random() * 30), spo2: 96 + Math.round(Math.random() * 3), q: 0.8 }],
  };
  const t0 = performance.now();
  let status = 0;
  try {
    const res = await fetch(`${API}/api/device/v1/telemetry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.token}`, 'x-firmware-version': '1.1.12' },
      body: JSON.stringify(body),
    });
    status = res.status;
    await res.arrayBuffer();
  } catch {
    status = 0;
  }
  samples.push({ stage, ms: performance.now() - t0, status, at: Date.now() });
  d.sent += 1;
}

const timers = [];
function startDevice(d) {
  // início espalhado no intervalo, como pulseiras ligadas em horas diferentes
  const first = setTimeout(() => {
    void sendTelemetry(d);
    timers.push(setInterval(() => void sendTelemetry(d), intervalMs));
  }, Math.random() * intervalMs);
  timers.push(first);
}

const results = [];
let running = 0;
for (const [i, target] of stages.entries()) {
  stage = i;
  while (running < target) startDevice(devices[running++]);
  await new Promise((r) => setTimeout(r, stageMs));
  const mine = samples.filter((s) => s.stage === i);
  const ms = mine.map((s) => s.ms).sort((a, b) => a - b);
  const errors = mine.filter((s) => s.status < 200 || s.status >= 300).length;
  const health = await (await panel('/api/admin/system')).json().catch(() => null);
  const row = {
    pulseiras: target,
    requisicoes: mine.length,
    porSegundo: Math.round((mine.length / (stageMs / 1000)) * 10) / 10,
    p50Ms: percentile(ms, 50),
    p95Ms: percentile(ms, 95),
    p99Ms: percentile(ms, 99),
    maxMs: ms.length ? Math.round(ms[ms.length - 1]) : null,
    erros: errors,
    servidorP95Ms: health?.latency?.api_device?.p95Ms ?? null,
    memoriaMb: health?.instance?.rssMb ?? null,
  };
  results.push(row);
  console.log(
    `${String(target).padStart(4)} pulseiras · ${String(row.porSegundo).padStart(5)} req/s · p50 ${row.p50Ms} ms · p95 ${row.p95Ms} ms · p99 ${row.p99Ms} ms · máx ${row.maxMs} ms · erros ${errors} · memória ${row.memoriaMb} MB`,
  );
}

timers.forEach((t) => {
  clearTimeout(t);
  clearInterval(t);
});
await new Promise((r) => setTimeout(r, 1000));
if (!opt.manter) console.log(`pulseiras de teste apagadas: ${await removeTestDevices()}`);
if (opt.saida) {
  fs.writeFileSync(opt.saida, JSON.stringify({ api: API, intervaloS: intervalMs / 1000, estagioS: stageMs / 1000, quando: new Date().toISOString(), resultados: results }, null, 2));
  console.log(`resultado em ${opt.saida}`);
}
