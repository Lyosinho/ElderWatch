// Captura uma rota do painel com fixtures em qualquer tamanho de tela (sem comparação).
// Uso: node tools/pixel/scripts/web-shot.mjs <fixture.json> <largura>x<altura> <saida.png> [--full] [--path /rota]
import fs from 'node:fs';
import { launchNative, routeFixtures } from './compare.mjs';

const [fixturePath, size, outFile, ...rest] = process.argv.slice(2);
const fx = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const [width, height] = size.split('x').map(Number);
const full = rest.includes('--full');
const pi = rest.indexOf('--path');
const route = pi >= 0 ? rest[pi + 1] : fx.path;
const { browser, context } = await launchNative({ width, height, dpr: 2 });
await routeFixtures(context, fx);
const page = await context.newPage();
await page.clock.setFixedTime(new Date(fx.time));
await page.goto(new URL(route, `http://localhost:${process.env.PW_PORT ?? 5180}`).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: outFile, fullPage: full, scale: 'css' });
await browser.close();
console.log('captura:', outFile);
