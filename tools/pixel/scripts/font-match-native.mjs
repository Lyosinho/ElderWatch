// Variante com densidade NATIVA (--force-device-scale-factor), igual ao painel e às telas dos
// slides: a densidade emulada do Playwright mede textos ~0,7% mais largos.
// Encontra os parâmetros tipográficos (tamanho, peso, espaçamento, opsz) que reproduzem
// exatamente um trecho de texto de uma tela de referência (render @2x).
// Uso: node scripts/font-match.mjs <ref.png> <x0,y0,x1,y1 em px da imagem> "<texto>" [--sizes 14:18:0.5] [--weights 400:700:50] [--ls -0.03:0.01:0.005] [--invert] [--top 8]
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const [refPath, boxStr, text] = args;
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const flag = k => args.includes('--' + k);
const range = s => { const [a, b, st] = s.split(':').map(Number); const out = []; for (let v = a; v <= b + 1e-9; v += st) out.push(+v.toFixed(4)); return out; };
const sizes = range(opt('sizes', '12:28:0.5'));
const weights = range(opt('weights', '400:700:50'));
const lss = range(opt('ls', '-0.03:0.01:0.005'));
const ops = (opt('opsz', 'auto,none')).split(',');
const feats = (opt('feat', 'cv11')).split(',');
const invert = flag('invert');
const top = Number(opt('top', '8'));

const ref = PNG.sync.read(fs.readFileSync(refPath));
const [x0, y0, x1, y1] = boxStr.split(',').map(Number);
function inkMap(png, bx0, by0, bx1, by1, inv) {
  const w = bx1 - bx0, h = by1 - by0; const lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((by0 + y) * png.width + (bx0 + x)) * 4;
    let l = 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2];
    if (inv) l = 255 - l; lum[y * w + x] = l;
  }
  const border = []; for (let x = 0; x < w; x++) { border.push(lum[x], lum[(h - 1) * w + x]); } for (let y = 0; y < h; y++) { border.push(lum[y * w], lum[y * w + w - 1]); }
  border.sort((a, b) => a - b); const bg = border[border.length >> 1];
  let mn = 255; for (const v of lum) mn = Math.min(mn, v);
  const ink = new Float32Array(w * h); for (let k = 0; k < lum.length; k++) ink[k] = Math.max(0, Math.min(1, (bg - lum[k]) / Math.max(bg - mn, 1)));
  let minx = w, miny = h, maxx = -1, maxy = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x] > 0.25) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  return { ink, w, h, minx, miny, maxx, maxy, bw: maxx - minx + 1, bh: maxy - miny + 1 };
}
const R = inkMap(ref, x0, y0, x1, y1, invert);
console.log(`ref bbox ${R.bw}x${R.bh} (ink origin in image: ${x0 + R.minx},${y0 + R.miny})`);

const woff = fs.readFileSync(path.join(here, '..', 'fonts', 'InterVariable.woff2')).toString('base64');
const DPR = Number(opt('dpr', '2'));
const browser = await chromium.launch({ args: [`--force-device-scale-factor=${DPR}`, '--window-size=1600,1000', '--hide-scrollbars'] });
const context = await browser.newContext({ viewport: null });
const page = await context.newPage();
const V = [];
for (const s of sizes) for (const w of weights) for (const ls of lss) for (const op of ops) for (const f of feats) V.push({ s, w, ls, op, f });
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const results = [];
const CH = 400; // candidates per page
for (let c = 0; c < V.length; c += CH) {
  const chunk = V.slice(c, c + CH);
  let html = `<html><head><style>@font-face{font-family:'IX';src:url(data:font/woff2;base64,${woff}) format('woff2');font-weight:100 900;font-display:block}body{margin:0;background:#fff;color:#000;-webkit-font-smoothing:antialiased}div{position:absolute;left:10px;white-space:nowrap;font-family:'IX';line-height:1.6}</style></head><body>`;
  let y = 6; const pos = [];
  for (const v of chunk) {
    const opcss = v.op === 'auto' ? 'font-optical-sizing:auto;' : v.op === 'none' ? 'font-optical-sizing:none;' : `font-variation-settings:'opsz' ${v.op};`;
    const fcss = v.f === 'none' ? 'normal' : v.f.split('+').map(x => `'${x}'`).join(',');
    html += `<div style="top:${y}px;font-size:${v.s}px;font-weight:${v.w};letter-spacing:${v.ls}em;${opcss}font-feature-settings:${fcss}">${esc(text)}</div>`;
    pos.push(y); y += Math.ceil(v.s * 1.6) + 6;
  }
  html += '</body></html>';
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const rects = await page.$$eval('div', ds => ds.map(d => { const r = d.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
  const shot = PNG.sync.read(await page.screenshot({ fullPage: true, scale: 'device' }));
  chunk.forEach((v, k) => {
    const [rx, ry, rw, rh] = rects[k];
    const bx0 = Math.max(0, Math.floor(rx * DPR) - 4), by0 = Math.floor(ry * DPR), bx1 = Math.min(shot.width, Math.ceil((rx + rw) * DPR) + 8), by1 = Math.min(shot.height, Math.ceil((ry + rh) * DPR));
    const C = inkMap(shot, bx0, by0, bx1, by1, false);
    if (C.maxx < 0) return;
    const dW = C.bw - R.bw, dH = C.bh - R.bh;
    // diferença média de tinta alinhando pelo canto superior esquerdo do bbox
    let diff = 0, n = 0; const W = Math.max(C.bw, R.bw), H = Math.max(C.bh, R.bh);
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const a = (yy < R.bh && xx < R.bw) ? R.ink[(R.miny + yy) * R.w + R.minx + xx] : 0;
      const b = (yy < C.bh && xx < C.bw) ? C.ink[(C.miny + yy) * C.w + C.minx + xx] : 0;
      diff += Math.abs(a - b); n++;
    }
    results.push({ ...v, bw: C.bw, bh: C.bh, dW, dH, mad: diff / n });
  });
}
await browser.close();
results.sort((a, b) => (Math.abs(a.dW) + Math.abs(a.dH) * 2 + a.mad * 40) - (Math.abs(b.dW) + Math.abs(b.dH) * 2 + b.mad * 40));
for (const r of results.slice(0, top)) console.log(`size=${r.s}px weight=${r.w} ls=${r.ls}em opsz=${r.op} feat=${r.f} | bbox ${r.bw}x${r.bh} (dW=${r.dW} dH=${r.dH}) mad=${r.mad.toFixed(4)}`);
