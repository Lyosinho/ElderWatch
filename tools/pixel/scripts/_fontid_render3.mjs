import { chromium } from 'playwright';
import fs from 'node:fs';
const [out, woff] = process.argv.slice(2);
const b64 = fs.readFileSync(woff).toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 1200 } });
const head='Quem recebe os alertas', body='Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.', name='Maria Aparecida', title='Histórico de alertas';
const V=[];
for (const ff of ['normal',"'cv11'"]) for (const op of ['auto','none','32']) {
  for (const w of [600,650,700]) for (const ls of [0,-0.01,-0.02]) V.push({id:`head_w${w}_ls${ls}_op${op}_${ff==='normal'?'n':'cv11'}`, t:head, size:24, w, ls, op, ff});
  for (const ls of [0,0.005,-0.005]) V.push({id:`body_ls${ls}_op${op}_${ff==='normal'?'n':'cv11'}`, t:body, size:16, w:400, ls, op, ff});
  for (const w of [500,550,600]) V.push({id:`name_w${w}_op${op}_${ff==='normal'?'n':'cv11'}`, t:name, size:16, w, ls:0, op, ff});
  for (const w of [600,650,700]) for (const ls of [0,-0.01,-0.02,-0.03]) V.push({id:`title_w${w}_ls${ls}_op${op}_${ff==='normal'?'n':'cv11'}`, t:title, size:40, w, ls, op, ff});
}
let html = `<html><head><style>@font-face{font-family:'InterX';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:100 900;font-display:block}body{margin:0;background:#fff;color:#1d2427} div{position:absolute;left:20px;white-space:nowrap;font-family:'InterX';}</style></head><body>`;
let y=10;
const sid = s => s.replace(/[^a-zA-Z0-9_]/g,'_');
for (const v of V){ const opcss = v.op==='auto'?'font-optical-sizing:auto;':(v.op==='none'?'font-optical-sizing:none;':`font-variation-settings:'opsz' ${v.op};`); html+=`<div id="${sid(v.id)}" style="top:${y}px;font-size:${v.size}px;font-weight:${v.w};letter-spacing:${v.ls}em;${opcss}font-feature-settings:${v.ff}">${v.t}</div>`; y+=v.size*2; }
html+='</body></html>';
await page.setViewportSize({width:1400, height: y+60});
await page.setContent(html,{waitUntil:'load'});
await page.evaluate(()=>document.fonts.ready);
for (const v of V){ await page.locator('#'+sid(v.id)).screenshot({path:`${out}/R__${sid(v.id)}.png`}); }
await browser.close(); console.log('done', V.length);
