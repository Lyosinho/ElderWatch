import { chromium } from 'playwright';
const out = process.argv[2];
const fonts = [
 'Inter','Inter Tight','Instrument Sans','Geist','Manrope','Figtree','Plus Jakarta Sans','DM Sans','Onest','Golos Text',
 'Rethink Sans','Albert Sans','Hanken Grotesk','Schibsted Grotesk','Public Sans','Work Sans','Be Vietnam Pro','Outfit',
 'Sora','Urbanist','Lexend','Red Hat Display','Red Hat Text','Wix Madefor Display','Wix Madefor Text','Bricolage Grotesque','Space Grotesk',
 'Funnel Display','Funnel Sans','Host Grotesk','Libre Franklin','Archivo','Familjen Grotesk','Mona Sans','Hubot Sans','Gantari','Karla',
 'IBM Plex Sans','Rubik','Nunito Sans','Mulish','Montserrat','Poppins','Roboto','Open Sans','Source Sans 3','Noto Sans',
 'Atkinson Hyperlegible Next','Readex Pro','Encode Sans','Epilogue','Jost','Questrial','Didact Gothic','Gabarito','Afacad','Sen',
 'Parkinsans','Radio Canada Big','Google Sans','Google Sans Flex','Lato','Raleway','Kumbh Sans','Commissioner','Overused Grotesk','Geologica','Inclusive Sans','Reddit Sans','Anek Latin','Hind','Mukta','Asap','Barlow','Cabin','Chivo','Heebo','Assistant','Tenor Sans','Lexend Deca','Spline Sans','Satoshi','General Sans','Switzer','Cabinet Grotesk'
];
const fam = f => f.replace(/ /g,'+') + ':wght@400;500;600;700';
const tests = [
  { id:'head', text:'Quem recebe os alertas', size:24, weights:[500,600,700] },
  { id:'body', text:'Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.', size:16, weights:[400] },
  { id:'body11', text:'Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.', size:16, weights:[400], ff:'"cv11" 1' },
];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 800 } });
const ok = [];
for (const f of fonts) {
  const href = 'https://fonts.googleapis.com/css2?family=' + fam(f) + '&display=block';
  let html = `<html><head><link rel="stylesheet" href="${href}"><style>body{margin:0;background:#fff;color:#1d2427;-webkit-font-smoothing:antialiased} div{position:absolute;left:20px;white-space:nowrap;font-family:'${f}', 'ZZZ';}</style></head><body>`;
  let y = 10; const ids=[];
  for (const t of tests) for (const w of t.weights) {
    const id = `${t.id}_${w}`; ids.push(id);
    html += `<div id="${id}" style="top:${y}px;font-size:${t.size}px;font-weight:${w};${t.ff?`font-feature-settings:${t.ff};`:''}">${t.text}</div>`;
    y += 50;
  }
  html += '</body></html>';
  try {
    await page.setContent(html, { waitUntil: 'networkidle', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate((f) => document.fonts.check(`16px "${f}"`) && [...document.fonts].some(ff => ff.family.replace(/"/g,'') === f && ff.status === 'loaded'), f);
    if (!loaded) { console.log('NOFONT', f); continue; }
    for (const id of ids) {
      await page.locator('#'+id).screenshot({ path: `${out}/${f.replace(/ /g,'_')}__${id}.png` });
    }
    ok.push(f);
  } catch (e) { console.log('ERR', f, e.message.slice(0,80)); }
}
console.log('OK', ok.length, ok.join(', '));
await browser.close();
