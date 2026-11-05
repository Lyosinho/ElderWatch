// Fidelidade com o BACKEND REAL: para cada tela dos slides, sobe a API com o roteiro dos slides
// (SEED=slides) e o relógio parado no horário da tela, abre o painel de verdade (Vite com proxy)
// logado como a Ana e compara com a referência. Sem fixtures: os dados vêm do motor de regras.
//
// Uso: node tools/pixel/scripts/live-slides.mjs   (usa as portas 3200 e 5190; libera ao final)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveCompare } from './live-compare.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const API_PORT = Number(process.env.LIVE_API_PORT ?? 3200);
const WEB_PORT = Number(process.env.LIVE_WEB_PORT ?? 5190);
const API = `http://127.0.0.1:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const outRoot = path.join(here, '..', 'out', 'live');

const SLIDES = [
  { name: 'slide-04', ref: '01-visao-geral.png', time: '2026-09-27T14:30:00-03:00', path: () => '/' },
  { name: 'slide-05', ref: '02-alerta-chegando.png', time: '2026-09-27T14:33:02-03:00', path: () => '/' },
  {
    name: 'slide-06',
    ref: '03-detalhe-alerta.png',
    time: '2026-09-27T14:34:10-03:00',
    path: (ids) => `/alertas/${ids.alert}`,
  },
  {
    name: 'slide-07',
    ref: '04-pagina-pessoa.png',
    time: '2026-09-27T16:05:00-03:00',
    path: (ids) => `/pessoas/${ids.maria}`,
  },
  { name: 'slide-08', ref: '05-historico.png', time: '2026-09-27T18:00:00-03:00', path: () => '/historico' },
  {
    name: 'slide-09',
    ref: '06b-celular-socorro.png',
    time: '2026-09-27T14:32:40-03:00',
    path: (ids) => `/alertas/${ids.alert}`,
    width: 390,
    height: 844,
    dpr: 1.6923,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* ainda subindo */
    }
    await sleep(300);
  }
  throw new Error(`Tempo esgotado esperando ${url}`);
}

function startApi(time) {
  return spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: path.join(root, 'apps', 'api'),
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(API_PORT),
      HOST: '127.0.0.1',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'pglite:memory',
      SEED: 'slides',
      DEMO_CLOCK: time,
      DEMO_CLOCK_MODE: 'frozen',
      JOBS: 'false',
      APP_URL: WEB,
    },
    stdio: 'ignore',
  });
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.once('exit', r));
  child.kill();
  await Promise.race([done, sleep(5000)]);
}

/** Ids do roteiro (pessoa e alerta aberto da Maria) consultando a própria API. */
async function ids() {
  const login = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'elderwatch' },
    body: JSON.stringify({ email: 'ana@elderwatch.app', password: 'elderwatch' }),
  });
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  const get = async (p) => (await fetch(`${API}${p}`, { headers: { cookie } })).json();
  const people = await get('/api/people');
  const maria = people.people.find((p) => p.elder.shortName === 'Maria').elder.id;
  const active = await get('/api/alerts/active');
  const alert = active.find((a) => a.elder.id === maria)?.id ?? null;
  return { maria, alert };
}

const vite = spawn(
  process.execPath,
  [
    path.join(root, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js'),
    '--port',
    String(WEB_PORT),
    '--strictPort',
  ],
  {
    cwd: path.join(root, 'apps', 'web'),
    env: { ...process.env, ELDERWATCH_API_URL: API },
    stdio: 'ignore',
  },
);
const results = [];
try {
  await waitHttp(WEB);
  for (const s of SLIDES) {
    const api = startApi(s.time);
    try {
      await waitHttp(`${API}/api/health`, 120_000);
      const route = s.path(await ids());
      const r = await liveCompare({
        base: WEB,
        route,
        ref: s.ref,
        time: s.time,
        out: path.join(outRoot, s.name),
        width: s.width ?? 1440,
        height: s.height ?? 900,
        dpr: s.dpr ?? 2,
      });
      results.push({ slide: s.name, ref: s.ref, route, mismatchPct: r.mismatchPct });
      console.log(`${s.name}  ${r.mismatchPct.toFixed(3)}%  ${route}`);
    } finally {
      await stop(api);
    }
  }
} finally {
  await stop(vite);
}
fs.mkdirSync(outRoot, { recursive: true });
fs.writeFileSync(path.join(outRoot, 'summary.json'), JSON.stringify(results, null, 1) + '\n');
