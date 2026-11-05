// Compara uma tela do painel servida pelo BACKEND REAL (sem fixtures) com a referência dos slides.
// Pré-requisito: API com o cenário dos slides e relógio fixo, ex.:
//   DATABASE_URL=pglite:memory SEED=slides DEMO_CLOCK=2026-09-27T14:30:00-03:00 DEMO_CLOCK_MODE=frozen pnpm --filter @elderwatch/api dev
//   pnpm --filter @elderwatch/web dev   (Vite em http://localhost:5173 com proxy para a API)
// Uso: node tools/pixel/scripts/live-compare.mjs --path / --ref 01-visao-geral.png --time 2026-09-27T14:30:00-03:00 [--out ...]
//      [--email ana@elderwatch.app --password elderwatch] [--url http://localhost:5173] [--viewport 1440x900 --dpr 2]
// No Git Bash, use MSYS_NO_PATHCONV=1 para que "/" não vire um caminho do Windows.
// A referência do celular (06b-celular-socorro.png) já traz a barra de status, o indicador de início
// e os cantos transparentes: comparePng ignora esses pixels, igual ao projeto `pixel-mobile`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { launchNative, comparePng } from './compare.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Entra no painel com a conta informada, abre a rota e compara com a referência.
 * Devolve a porcentagem de pixels diferentes e grava screenshot.png e diff.png em `out`.
 */
export async function liveCompare({
  base = 'http://localhost:5173',
  route = '/',
  ref = '01-visao-geral.png',
  time,
  out = path.join(here, '..', 'out', 'live-' + path.basename(ref, '.png')),
  width = 1440,
  height = 900,
  dpr = 2,
  email = 'ana@elderwatch.app',
  password = 'elderwatch',
  wait = 800,
}) {
  fs.mkdirSync(out, { recursive: true });
  const { browser, context } = await launchNative({ width, height, dpr });
  try {
    const page = await context.newPage();
    if (time) await page.clock.setFixedTime(new Date(time));
    const login = await page.request.post(`${base}/api/auth/login`, {
      data: { email, password },
      headers: { 'X-Requested-With': 'elderwatch' },
    });
    if (!login.ok()) throw new Error(`login falhou: ${login.status()} ${await login.text()}`);
    await page.goto(base + route, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(wait);
    const shot = await page.screenshot({ scale: 'device' });
    fs.writeFileSync(path.join(out, 'screenshot.png'), shot);
    const refPng = PNG.sync.read(fs.readFileSync(path.join(here, '..', 'reference', ref)));
    const res = comparePng(refPng, PNG.sync.read(shot));
    fs.writeFileSync(path.join(out, 'diff.png'), PNG.sync.write(res.diff));
    return { ref, route, time: time ?? null, mismatchPct: +res.pct.toFixed(3), out };
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const arg = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 ? argv[i + 1] : d;
  };
  const [w, h] = arg('viewport', '1440x900').split('x').map(Number);
  const result = await liveCompare({
    base: arg('url', 'http://localhost:5173'),
    route: arg('path', '/'),
    ref: arg('ref', '01-visao-geral.png'),
    time: arg('time'),
    out: arg('out') ? path.resolve(arg('out')) : undefined,
    width: w,
    height: h,
    dpr: Number(arg('dpr', '2')),
    email: arg('email', 'ana@elderwatch.app'),
    password: arg('password', 'elderwatch'),
    wait: Number(arg('wait', '800')),
  });
  console.log(JSON.stringify(result, null, 1));
}
