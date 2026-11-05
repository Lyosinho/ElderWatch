// Ajuste fino de um elemento do painel contra a tela de referência, no mesmo pipeline do teste
// visual (Chromium com densidade nativa + fixtures). Para cada variante de CSS, injeta
// `<seletor> { <declarações> !important }`, captura só a região e mede a diferença de pixels.
// Uso:
//   node tools/pixel/scripts/web-tune.mjs <fixture.json> <x0,y0,x1,y1 em px CSS> "<seletor>" \
//        "font-size:16px;letter-spacing:0" "font-size:16.25px;letter-spacing:0.01em" ...
// Atalho de grade: --grid "font-size=16,16.25 letter-spacing=0,0.01em font-weight=400,450"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { launchNative, routeFixtures } from './compare.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const [fixturePath, regionStr, selector, ...rest] = argv;
const fx = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const [x0, y0, x1, y1] = regionStr.split(',').map(Number);
let variants = rest.filter((v) => !v.startsWith('--'));
const gi = rest.indexOf('--grid');
if (gi >= 0) {
  const axes = rest[gi + 1].split(/\s+/).map((a) => {
    const [prop, vals] = a.split('=');
    return vals.split(',').map((v) => `${prop}:${v}`);
  });
  variants = axes.reduce((acc, axis) => acc.flatMap((a) => axis.map((b) => (a ? `${a};${b}` : b))), ['']);
}
if (!variants.length) variants = [''];

const dpr = fx.viewport?.dpr ?? 2;
const ref = PNG.sync.read(fs.readFileSync(path.join(here, '..', 'reference', fx.reference)));
const X0 = Math.round(x0 * dpr), Y0 = Math.round(y0 * dpr), X1 = Math.round(x1 * dpr), Y1 = Math.round(y1 * dpr);
const W = X1 - X0, H = Y1 - Y0;
const refCrop = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) ref.data.copy(refCrop, y * W * 4, ((Y0 + y) * ref.width + X0) * 4, ((Y0 + y) * ref.width + X1) * 4);
for (let i = 3; i < refCrop.length; i += 4) refCrop[i] = 255;

const { browser, context } = await launchNative({ width: fx.viewport?.width ?? 1440, height: fx.viewport?.height ?? 900, dpr });
await routeFixtures(context, fx);
const page = await context.newPage();
await page.clock.setFixedTime(new Date(fx.time));
await page.goto(new URL(fx.path ?? '/', `http://localhost:${process.env.PW_PORT ?? 5180}`).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);

const results = [];
for (const v of variants) {
  const css = v ? `${selector}{${v.split(';').filter(Boolean).map((d) => `${d} !important`).join(';')}}` : '';
  const handle = css ? await page.addStyleTag({ content: css }) : null;
  await page.waitForTimeout(80);
  const shot = PNG.sync.read(await page.screenshot({ clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, scale: 'device' }));
  const w = Math.min(W, shot.width), h = Math.min(H, shot.height);
  const a = Buffer.alloc(w * h * 4), b = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    refCrop.copy(a, y * w * 4, y * W * 4, y * W * 4 + w * 4);
    shot.data.copy(b, y * w * 4, y * shot.width * 4, y * shot.width * 4 + w * 4);
  }
  for (let i = 3; i < b.length; i += 4) b[i] = 255;
  const count = pixelmatch(a, b, null, w, h, { threshold: 0.1, includeAA: false });
  let mad = 0;
  for (let i = 0; i < a.length; i += 4) mad += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  results.push({ v: v || '(atual)', count, mad: mad / (w * h * 3) });
  if (handle) await handle.evaluate((el) => el.remove());
}
await browser.close();
results.sort((p, q) => p.count - q.count || p.mad - q.mad);
for (const r of results.slice(0, Number(process.env.TOP ?? 8))) console.log(`${String(r.count).padStart(6)} px  mad ${r.mad.toFixed(2)}  ${r.v}`);
