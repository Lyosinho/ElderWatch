// Mostra as caixas (getBoundingClientRect) dos elementos que casam com seletores CSS,
// renderizando a rota com os fixtures — útil para ajustar posições ao pixel.
// Uso: node tools/pixel/scripts/web-boxes.mjs <fixture.json> "<seletor>" ["<seletor>" ...]
import fs from 'node:fs';
import { launchNative, routeFixtures } from './compare.mjs';

const [fixturePath, ...selectors] = process.argv.slice(2);
const fx = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const baseUrl = process.env.PW_URL ?? `http://localhost:${process.env.PW_PORT ?? 5180}`;
const { browser, context } = await launchNative({
  width: fx.viewport?.width ?? 1440,
  height: fx.viewport?.height ?? 900,
  dpr: fx.viewport?.dpr ?? 2,
});
await routeFixtures(context, fx);
const page = await context.newPage();
await page.clock.setFixedTime(new Date(fx.time));
await page.goto(new URL(fx.path ?? '/', baseUrl).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
for (const sel of selectors) {
  const boxes = await page.$$eval(sel, (els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent ?? '').trim().slice(0, 40),
        x: +r.x.toFixed(2),
        y: +r.y.toFixed(2),
        w: +r.width.toFixed(2),
        h: +r.height.toFixed(2),
        font: `${cs.fontSize}/${cs.lineHeight} ${cs.fontWeight}`,
      };
    }),
  );
  console.log(`== ${sel}`);
  for (const b of boxes) console.log(`  x ${b.x} y ${b.y} w ${b.w} h ${b.h}  [${b.font}] ${b.text}`);
}
await browser.close();
