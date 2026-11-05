import { chromium } from 'playwright';
const out = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 1200 } });
const variants = [];
const head='Quem recebe os alertas', body='Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.';
for (const w of [500,600,650,700]) for (const ls of [0,-0.01,-0.02,-0.03]) for (const op of ['auto','none']) variants.push({id:`head_w${w}_ls${ls}_op${op}`, t:head, size:24, w, ls, op});
for (const ls of [0,-0.005,-0.01,0.005]) for (const op of ['auto','none']) for (const ff of ['normal','"cv11" 1']) variants.push({id:`body_ls${ls}_op${op}_${ff==='normal'?'n':'cv11'}`, t:body, size:16, w:400, ls, op, ff});
let html = `<html><head><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=block"><style>body{margin:0;background:#fff;color:#1d2427} div{position:absolute;left:20px;white-space:nowrap;font-family:'Inter';}</style></head><body>`;
let y=10;
for (const v of variants){ html+=`<div id="${v.id.replace(/[^a-zA-Z0-9_]/g,'_')}" style="top:${y}px;font-size:${v.size}px;font-weight:${v.w};letter-spacing:${v.ls}em;font-optical-sizing:${v.op};font-feature-settings:${v.ff||'normal'}">${v.t}</div>`; y+=40; }
html+='</body></html>';
await page.setViewportSize({width:1400, height: y+50});
await page.setContent(html,{waitUntil:'networkidle'});
await page.evaluate(()=>document.fonts.ready);
for (const v of variants){ const id=v.id.replace(/[^a-zA-Z0-9_]/g,'_'); await page.locator('#'+id).screenshot({path:`${out}/InterVar__${id}.png`}); }
await browser.close();
console.log('done', variants.length);
