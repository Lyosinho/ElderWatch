// Fumaça do BUILD DE PRODUÇÃO: a própria API (apps/api/dist) serve o painel (apps/web/dist).
// Sobe o servidor com o roteiro dos slides às 14:33:02 (alerta aberto), visita todas as rotas
// como a Ana e como a equipe e falha se houver erro no console, violação de CSP, erro de página,
// service worker não registrado, manifest com tipo errado ou deep link quebrado.
//
// Pré-requisito: pnpm build (na raiz). Uso: node apps/web/scripts/prod-smoke.mjs  (porta 3191)
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const PORT = Number(process.env.SMOKE_PORT ?? 3191);
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const fail = (msg) => problems.push(msg);

async function waitHttp(url, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* subindo */
    }
    await sleep(300);
  }
  throw new Error(`Tempo esgotado esperando ${url}`);
}

const server = spawn(process.execPath, ['dist/server.js'], {
  cwd: path.join(root, 'apps', 'api'),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(PORT),
    HOST: '127.0.0.1',
    LOG_LEVEL: 'warn',
    DATABASE_URL: 'pglite:memory',
    WEB_DIST: '../web/dist',
    SEED: 'slides',
    DEMO_CLOCK: '2026-09-27T14:33:02-03:00',
    DEMO_CLOCK_MODE: 'frozen',
    JOBS: 'false',
    APP_URL: BASE,
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});

let browser;
try {
  await waitHttp(`${BASE}/api/health`, 120_000);

  // Arquivos estáticos e cabeçalhos
  const index = await fetch(`${BASE}/`);
  if (!index.ok || !String(index.headers.get('content-type')).includes('text/html'))
    fail(`/ não devolveu HTML (${index.status})`);
  if (!String(index.headers.get('content-security-policy') ?? '').includes("default-src 'self'"))
    fail('CSP ausente em /');
  const manifest = await fetch(`${BASE}/manifest.webmanifest`);
  const mType = String(manifest.headers.get('content-type'));
  if (!manifest.ok || !/application\/(manifest\+)?json/.test(mType))
    fail(`manifest com tipo ${mType} (${manifest.status})`);
  else {
    const m = await manifest.json();
    if (!m.name || !Array.isArray(m.icons) || m.icons.length === 0) fail('manifest sem nome ou ícones');
  }
  const sw = await fetch(`${BASE}/sw.js`);
  if (!sw.ok || !String(sw.headers.get('content-type')).includes('javascript'))
    fail(`sw.js inválido (${sw.status} ${sw.headers.get('content-type')})`);
  if (!/no-cache|no-store|max-age=0/.test(String(sw.headers.get('cache-control'))))
    fail(`sw.js com cache: ${sw.headers.get('cache-control')}`);
  const deep = await fetch(`${BASE}/pessoas/qualquer-coisa`);
  if (!deep.ok || !String(deep.headers.get('content-type')).includes('text/html'))
    fail('rota do painel sem fallback para o index.html');
  // rota desconhecida da API não pode cair no index.html do painel (401 sem sessão ou 404, sempre JSON)
  const apiUnknown = await fetch(`${BASE}/api/nao-existe`);
  if (
    ![401, 404].includes(apiUnknown.status) ||
    !String(apiUnknown.headers.get('content-type')).includes('application/json')
  ) {
    fail(
      `/api/nao-existe devolveu ${apiUnknown.status} ${apiUnknown.headers.get('content-type')} (esperado JSON 401/404, não o painel)`,
    );
  }

  browser = await chromium.launch();
  for (const who of ['ana@elderwatch.app', 'equipe@elderwatch.app']) {
    const context = await browser.newContext({
      baseURL: BASE,
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    const errs = [];
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      // antes do login, o painel pergunta /api/me e recebe 401: o navegador registra esse 401
      // por conta própria; é o comportamento esperado da tela de entrada, não um erro do painel
      if (
        /status of 401/.test(m.text()) &&
        m.location().url.endsWith('/api/me') &&
        page.url().includes('/entrar')
      )
        return;
      errs.push(m.text());
    });
    page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));

    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill(who);
    await page.getByLabel('Senha', { exact: true }).fill('elderwatch');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.waitForURL(`${BASE}/`);

    const ids = await page.evaluate(async () => {
      const people = await (await fetch('/api/people')).json();
      const active = await (await fetch('/api/alerts/active')).json();
      const devices = await (await fetch('/api/devices')).json();
      return {
        maria: people.people[0].elder.id,
        alert: active[0]?.id ?? null,
        device: devices[0]?.id ?? null,
      };
    });
    const routes = [
      '/',
      '/historico',
      `/pessoas/${ids.maria}`,
      `/pessoas/${ids.maria}/batimentos?dias=7`,
      `/alertas/${ids.alert}`,
      '/pulseiras',
      `/pulseiras/${ids.device}`,
      '/ajustes',
      '/rota-que-nao-existe',
    ];
    if (who.startsWith('equipe')) routes.push('/pulseiras/firmware', '/ajustes#usuarios');
    for (const r of routes) {
      await page.goto(r, { waitUntil: 'networkidle' });
      if ((await page.locator('main h1').count()) === 0) fail(`${who} ${r}: página sem título (h1)`);
    }
    // deep links com recarga
    for (const r of [`/alertas/${ids.alert}`, `/pessoas/${ids.maria}`, `/pulseiras/${ids.device}`]) {
      await page.goto(r, { waitUntil: 'networkidle' });
      await page.reload({ waitUntil: 'networkidle' });
      if ((await page.locator('main h1').count()) === 0) fail(`${who} ${r}: recarregar quebrou a página`);
    }
    const swOk = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/');
      return !!reg;
    });
    if (!swOk) fail(`${who}: service worker não registrado`);
    for (const e of errs) fail(`${who}: ${e}`);
    console.log(
      `${who}: ${routes.length} rotas + 3 recargas, ${errs.length} erros no console, service worker ${swOk ? 'registrado' : 'AUSENTE'}`,
    );
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
}

if (problems.length) {
  console.error('\nProblemas encontrados:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('OK: build de produção sem erros de console, CSP, service worker e deep links.');
