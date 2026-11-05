// Captura uma tela do painel e compara com a tela de referência dos slides.
//
// Uso (com o painel servido, ex.: `pnpm --filter @elderwatch/web exec vite --port 5180`):
//   node tools/pixel/scripts/compare.mjs --fixtures apps/web/e2e/fixtures/slide-04-overview.json \
//        [--url http://localhost:5180] [--path /] [--ref 01-visao-geral.png] [--out tools/pixel/out/overview] \
//        [--viewport 1440x900] [--dpr 2] [--time 2026-09-27T17:30:00Z] [--threshold 0.1] [--wait 400]
//
// O fixture (JSON) define `time`, `path`, `reference` e as respostas da API por rota
// ("GET /api/overview": {...}). As chamadas a /api são atendidas pelo Playwright; o SSE
// (/api/stream) recebe só o evento "hello". A hora do navegador fica fixa em `time`.
// Saídas em --out: screenshot.png, diff.png, overlay.png (50%), side-by-side.png e summary.json.
// A comparação ignora a moldura de apresentação da referência (3 px nas bordas e cantos transparentes).
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pixelRoot = path.resolve(here, '..');

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};

const fixturePath = arg('fixtures');
const fixture = fixturePath ? JSON.parse(fs.readFileSync(fixturePath, 'utf8')) : null;
const baseUrl = arg('url', `http://localhost:${process.env.PW_PORT ?? 5180}`);
const routePath = arg('path', fixture?.path ?? '/');
const refName = arg('ref', fixture?.reference);
const outDir = path.resolve(arg('out', path.join(pixelRoot, 'out', fixture?.name ?? 'compare')));
const [vw, vh] = arg('viewport', fixture?.viewport ? `${fixture.viewport.width}x${fixture.viewport.height}` : '1440x900')
  .split('x')
  .map(Number);
const dpr = Number(arg('dpr', fixture?.viewport?.dpr ?? 2));
const time = arg('time', fixture?.time);
const threshold = Number(arg('threshold', '0.1'));
const waitMs = Number(arg('wait', '400'));
const frame = Number(arg('frame', '3'));

fs.mkdirSync(outDir, { recursive: true });

/**
 * Abre o Chromium com densidade de pixels NATIVA (--force-device-scale-factor) em vez da
 * emulação do Playwright: só assim as caixas são alinhadas a pixels do dispositivo (meio
 * pixel CSS em 2×), como no Chrome de verdade em telas de alta densidade — e como nas telas
 * de referência. Com a emulação, tudo é arredondado para pixels CSS inteiros.
 */
export async function launchNative({ width = 1440, height = 900, dpr = 2 } = {}) {
  const browser = await chromium.launch({
    args: [`--force-device-scale-factor=${dpr}`, `--window-size=${width},${height}`, '--hide-scrollbars'],
  });
  const context = await browser.newContext({
    viewport: null,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    serviceWorkers: 'block',
  });
  return { browser, context };
}

/** Registra as rotas de fixture no contexto. Exportado para reaproveitamento. */
export async function routeFixtures(context, fx) {
  const missing = new Set();
  await context.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    // Só a API: módulos do Vite como /src/api/client.ts seguem normalmente.
    if (!url.pathname.startsWith('/api/')) {
      await route.continue();
      return;
    }
    if (url.pathname === '/api/stream') {
      const serverTime = fx?.time ? Date.parse(fx.time) : Date.now();
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `retry: 3600000\ndata: ${JSON.stringify({ type: 'hello', serverTime })}\n\n`,
      });
      return;
    }
    const keyQ = `${req.method()} ${url.pathname}${url.search}`;
    const key = `${req.method()} ${url.pathname}`;
    const routes = fx?.routes ?? {};
    const body = keyQ in routes ? routes[keyQ] : routes[key];
    if (body === undefined) {
      missing.add(keyQ);
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: 'Sem fixture' }) });
      return;
    }
    if (body === null) {
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return missing;
}

/** Compara duas imagens PNG do mesmo tamanho, ignorando a moldura da referência. */
export function comparePng(ref, shot, { threshold: thr = 0.1, frame: fr = 3 } = {}) {
  const { width, height } = ref;
  const a = Buffer.from(ref.data);
  const b = Buffer.from(shot.data);
  let masked = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inFrame = x < fr || y < fr || x >= width - fr || y >= height - fr;
      if (inFrame || a[i + 3] < 255) {
        // fora da comparação: copia a referência (opaca) para a captura
        a[i + 3] = 255;
        b[i] = a[i];
        b[i + 1] = a[i + 1];
        b[i + 2] = a[i + 2];
        b[i + 3] = 255;
        masked++;
      }
    }
  }
  const diff = new PNG({ width, height });
  const count = pixelmatch(a, b, diff.data, width, height, { threshold: thr, includeAA: false, alpha: 0.25 });
  return { count, total: width * height - masked, pct: (count / (width * height - masked)) * 100, diff, refOpaque: a };
}

async function main() {
  if (!refName) throw new Error('Informe --ref ou um fixture com "reference".');
  const refPath = path.isAbsolute(refName) ? refName : path.join(pixelRoot, 'reference', refName);
  const ref = PNG.sync.read(fs.readFileSync(refPath));

  const { browser, context } = await launchNative({ width: vw, height: vh, dpr });
  const missing = fixture ? await routeFixtures(context, fixture) : new Set();
  const page = await context.newPage();
  if (time) await page.clock.setFixedTime(new Date(time));
  await page.goto(new URL(routePath, baseUrl).href, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(waitMs);
  const shotBuf = await page.screenshot({ fullPage: false, scale: 'device' });
  await browser.close();

  fs.writeFileSync(path.join(outDir, 'screenshot.png'), shotBuf);
  const shot = PNG.sync.read(shotBuf);
  if (shot.width !== ref.width || shot.height !== ref.height) {
    throw new Error(`Tamanhos diferentes: captura ${shot.width}x${shot.height}, referência ${ref.width}x${ref.height}`);
  }
  const { count, total, pct, diff, refOpaque } = comparePng(ref, shot, { threshold, frame });
  fs.writeFileSync(path.join(outDir, 'diff.png'), PNG.sync.write(diff));

  const overlay = new PNG({ width: ref.width, height: ref.height });
  for (let i = 0; i < overlay.data.length; i += 4) {
    overlay.data[i] = (refOpaque[i] + shot.data[i]) >> 1;
    overlay.data[i + 1] = (refOpaque[i + 1] + shot.data[i + 1]) >> 1;
    overlay.data[i + 2] = (refOpaque[i + 2] + shot.data[i + 2]) >> 1;
    overlay.data[i + 3] = 255;
  }
  fs.writeFileSync(path.join(outDir, 'overlay.png'), PNG.sync.write(overlay));

  const side = new PNG({ width: ref.width * 2, height: ref.height });
  for (let y = 0; y < ref.height; y++) {
    refOpaque.copy(side.data, y * ref.width * 2 * 4, y * ref.width * 4, (y + 1) * ref.width * 4);
    shot.data.copy(side.data, (y * ref.width * 2 + ref.width) * 4, y * ref.width * 4, (y + 1) * ref.width * 4);
  }
  fs.writeFileSync(path.join(outDir, 'side-by-side.png'), PNG.sync.write(side));

  const summary = { fixture: fixture?.name ?? null, reference: refName, mismatched: count, total, mismatchPct: Number(pct.toFixed(3)), missingRoutes: [...missing] };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  if (missing.size) console.warn('Rotas sem fixture:', [...missing].join(', '));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
