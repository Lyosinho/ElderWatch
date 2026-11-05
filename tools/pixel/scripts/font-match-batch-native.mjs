// Mede em lote os estilos tipográficos de vários trechos das telas de referência.
// Uso: node scripts/font-match-batch.mjs samples.json > result.json
// samples.json: [{ "id": "page-title", "ref": "01-visao-geral.png", "box": [x0,y0,x1,y1] (px da imagem 2x), "text": "...", "invert": false }]
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const samples = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const only = process.argv[3];
const refCache = {};
function loadRef(name) { return refCache[name] ??= PNG.sync.read(fs.readFileSync(path.join(here, '..', 'reference', name))); }
function inkMap(png, bx0, by0, bx1, by1, inv) {
  const w = bx1 - bx0, h = by1 - by0; const lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((by0 + y) * png.width + (bx0 + x)) * 4; let l = 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2]; if (inv) l = 255 - l; lum[y * w + x] = l; }
  const border = []; for (let x = 0; x < w; x++) border.push(lum[x], lum[(h - 1) * w + x]); for (let y = 0; y < h; y++) border.push(lum[y * w], lum[y * w + w - 1]);
  border.sort((a, b) => a - b); const bg = border[border.length >> 1]; let mn = 255; for (const v of lum) mn = Math.min(mn, v);
  const ink = new Float32Array(w * h); for (let k = 0; k < lum.length; k++) ink[k] = Math.max(0, Math.min(1, (bg - lum[k]) / Math.max(bg - mn, 1)));
  let minx = w, miny = h, maxx = -1, maxy = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x] > 0.25) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
  return { ink, w, h, minx, miny, maxx, maxy, bw: maxx - minx + 1, bh: maxy - miny + 1 };
}
const woff = fs.readFileSync(path.join(here, '..', 'fonts', 'InterVariable.woff2')).toString('base64');
// Densidade NATIVA por dpr (um navegador por densidade), como o painel e as telas dos slides.
const browsers = {};
async function nativePage(dpr) {
  if (!browsers[dpr]) {
    const b = await chromium.launch({ args: [`--force-device-scale-factor=${dpr}`, '--window-size=1800,1000', '--hide-scrollbars'] });
    const c = await b.newContext({ viewport: null });
    browsers[dpr] = { b, p: await c.newPage() };
  }
  return browsers[dpr].p;
}
async function getPage(dpr) { return nativePage(dpr); }
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function evalCands(R, text, cands, dpr = 2) {
  const page = await getPage(dpr);
  const out = [];
  const CH = 300;
  for (let c = 0; c < cands.length; c += CH) {
    const chunk = cands.slice(c, c + CH);
    let html = `<html><head><style>@font-face{font-family:'IX';src:url(data:font/woff2;base64,${woff}) format('woff2');font-weight:100 900;font-display:block}body{margin:0;background:#fff;color:#000}div{position:absolute;left:10px;white-space:nowrap;font-family:'IX';line-height:1.6}</style></head><body>`;
    let y = 6;
    for (const v of chunk) { html += `<div style="top:${y}px;font-size:${v.s}px;font-weight:${v.w};letter-spacing:${v.ls}em;font-optical-sizing:${v.op};font-feature-settings:${(v.f||'cv11').split('+').map(x=>`'${x}'`).join(',')}">${esc(text)}</div>`; y += Math.ceil(v.s * 1.6) + 6; }
    html += '</body></html>';
    await page.setContent(html, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
    const rects = await page.$$eval('div', ds => ds.map(d => { const r = d.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    const shot = PNG.sync.read(await page.screenshot({ fullPage: true, scale: 'device' }));
    chunk.forEach((v, k) => {
      const [rx, ry, rw, rh] = rects[k];
      const bx0 = Math.max(0, Math.floor(rx * dpr) - 4), by0 = Math.floor(ry * dpr), bx1 = Math.min(shot.width, Math.ceil((rx + rw) * dpr) + 8), by1 = Math.min(shot.height, Math.ceil((ry + rh) * dpr));
      const C = inkMap(shot, bx0, by0, bx1, by1, false); if (C.maxx < 0) return;
      let diff = 0, n = 0; const W = Math.max(C.bw, R.bw), H = Math.max(C.bh, R.bh);
      for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) { const a = (yy < R.bh && xx < R.bw) ? R.ink[(R.miny + yy) * R.w + R.minx + xx] : 0; const b = (yy < C.bh && xx < C.bw) ? C.ink[(C.miny + yy) * C.w + C.minx + xx] : 0; diff += Math.abs(a - b); n++; }
      out.push({ ...v, bw: C.bw, bh: C.bh, dW: C.bw - R.bw, dH: C.bh - R.bh, mad: diff / n });
    });
  }
  const key = r => Math.abs(r.dW) + Math.abs(r.dH) * 2 + r.mad * 40;
  out.sort((a, b) => key(a) - key(b));
  return out;
}
const rng = (a, b, st) => { const o = []; for (let v = a; v <= b + 1e-9; v += st) o.push(+v.toFixed(4)); return o; };
const results = [];
for (const smp of samples) {
  if (only && smp.id !== only) continue;
  const ref = loadRef(smp.ref);
  const [x0, y0, x1, y1] = smp.box;
  const R = inkMap(ref, x0, y0, x1, y1, !!smp.invert);
  // estimativa inicial de tamanho pela altura do bbox (aprox.)
  const coarse = [];
  const dpr = smp.dpr || 2;
  const est = R.bh / dpr;
  const sizes = smp.sizes ? rng(...smp.sizes) : rng(Math.max(8, Math.floor(est / 1.05) - 1), Math.ceil(est / 0.6) + 1, 1);
  const featList = smp.feats || ['cv11'];
  for (const f of featList) for (const s of sizes) for (const w of (smp.weights ? rng(...smp.weights) : [400, 500, 600, 700])) for (const ls of [-0.02, 0]) coarse.push({ s, w, ls, op: 'auto', f });
  const c1 = await evalCands(R, smp.text, coarse, dpr);
  const b1 = c1[0];
  const fine = [];
  for (const s of rng(b1.s - 0.75, b1.s + 0.75, 0.25)) for (const w of rng(Math.max(300, b1.w - 75), Math.min(800, b1.w + 75), 25)) for (const ls of rng(-0.03, 0.01, 0.005)) for (const op of ['auto', 'none']) fine.push({ s, w, ls, op, f: b1.f });
  const c2 = await evalCands(R, smp.text, fine, dpr);
  const best = c2.slice(0, 5).map(r => `${r.s}px w${r.w} ls${r.ls} op:${r.op} f:${r.f} bbox ${r.bw}x${r.bh} dW${r.dW} dH${r.dH} mad${r.mad.toFixed(3)}`);
  const ox = smp.origin ? smp.origin[0] : 0, oy = smp.origin ? smp.origin[1] : 0;
  const inkTop = (y0 + R.miny - oy) / dpr, inkLeft = (x0 + R.minx - ox) / dpr;
  results.push({ id: smp.id, ref: smp.ref, text: smp.text, refBBox: [R.bw, R.bh], inkLeftCss: inkLeft, inkTopCss: inkTop, best });
  console.error(`[${smp.id}] ${best[0]}`);
}
for (const { b } of Object.values(browsers)) await b.close();
console.log(JSON.stringify(results, null, 1));
