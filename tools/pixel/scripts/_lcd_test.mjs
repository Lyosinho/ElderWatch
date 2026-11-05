import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
const woff = fs.readFileSync('fonts/InterVariable.woff2').toString('base64');
for (const args of [[], ['--enable-lcd-text'], ['--enable-lcd-text','--force-device-scale-factor=2']]) {
  const browser = await chromium.launch({ args });
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 400, height: 100 } });
  await page.setContent(`<html><head><style>@font-face{font-family:IX;src:url(data:font/woff2;base64,${woff}) format('woff2');font-weight:100 900}body{margin:0;background:#edf0f0;color:#1d2427}div{font:600 31px IX;font-feature-settings:'cv11';padding:10px}</style></head><body><div>Boa tarde, Ana</div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const png = PNG.sync.read(await page.screenshot());
  let colored = 0;
  for (let i = 0; i < png.data.length; i += 4) { const r = png.data[i], g = png.data[i+1], b = png.data[i+2]; if (Math.max(r,g,b) - Math.min(r,g,b) > 30) colored++; }
  console.log(JSON.stringify(args), 'colored px:', colored);
  await browser.close();
}
