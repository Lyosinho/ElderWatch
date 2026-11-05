// Gera os ícones PNG do PWA a partir da marca do ElderWatch (mesma geometria do LogoMark).
// Uso: node tools/pixel/scripts/web-icons.mjs  →  apps/web/public/icons/*.png
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', '..', '..', 'apps', 'web', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });

const mark = (color) =>
  `<rect x="1.15" y="1.15" width="25.7" height="25.7" rx="7.35" fill="none" stroke="${color}" stroke-width="2.3"/>` +
  `<circle cx="17.75" cy="18.15" r="5.15" fill="none" stroke="${color}" stroke-width="2.3"/>`;

const icons = [
  // ícone comum: quadrado arredondado escuro com a marca clara
  { file: 'icon-192.png', size: 192, bg: '#3a4346', radius: 0.22, markScale: 0.56, color: '#eef1f1' },
  { file: 'icon-512.png', size: 512, bg: '#3a4346', radius: 0.22, markScale: 0.56, color: '#eef1f1' },
  // maskable: fundo sangrado e marca dentro da zona segura (círculo de 80%)
  { file: 'icon-maskable-512.png', size: 512, bg: '#3a4346', radius: 0, markScale: 0.46, color: '#eef1f1' },
  // selo monocromático (Android usa só o canal alfa)
  { file: 'badge-72.png', size: 72, bg: 'transparent', radius: 0, markScale: 0.8, color: '#ffffff' },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
for (const ic of icons) {
  const s = ic.size;
  const m = s * ic.markScale;
  const off = (s - m) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    ${ic.bg === 'transparent' ? '' : `<rect width="${s}" height="${s}" rx="${s * ic.radius}" fill="${ic.bg}"/>`}
    <g transform="translate(${off} ${off}) scale(${m / 28})">${mark(ic.color)}</g></svg>`;
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.locator('svg').screenshot({ path: path.join(out, ic.file), omitBackground: true });
  console.log('ícone:', ic.file);
}
await browser.close();
