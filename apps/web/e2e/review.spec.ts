/**
 * Regressões encontradas na revisão do painel: entrega do alerta em qualquer tela (RN03),
 * link para o histórico, redirecionamento seguro do login e tabelas que cabem em telas de
 * notebook (1180–1366 px) sem texto sobreposto ou cortado.
 */
import { expect, test, type Page } from '@playwright/test';
import { loadFixtures, type Fixture } from './helpers';

const ALERT = 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1';

function fixture(name: string): Fixture {
  const fx = loadFixtures().find((f) => f.name === name);
  if (!fx) throw new Error(`fixture ${name} não encontrado`);
  return fx;
}

/** Atende /api com o fixture (GET) e registra as escritas; POSTs respondem 204 por padrão. */
async function serve(page: Page, fx: Fixture, extra: Record<string, unknown> = {}): Promise<string[]> {
  const writes: string[] = [];
  const routes = { ...fx.routes, ...extra };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `retry: 3600000\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.parse(fx.time) })}\n\n`,
      });
    }
    const key = `${req.method()} ${url.pathname}`;
    if (req.method() !== 'GET') writes.push(key);
    const body = routes[`${key}${url.search}`] ?? routes[key];
    if (body === undefined && req.method() !== 'GET') return route.fulfill({ status: 204, body: '' });
    if (body === undefined) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: 'Sem fixture' }) });
    }
    if (body === null) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.clock.setFixedTime(new Date(fx.time));
  return writes;
}

test.describe('revisão do painel', () => {
  test('alerta aberto conta como exibido mesmo com a pessoa em outra tela (RN03)', async ({ page }) => {
    const fx = fixture('slide-05-alert-overview');
    const writes = await serve(page, fx);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/ajustes#sobre');
    // a barra lateral mostra o alerta em laranja em qualquer tela
    await expect(page.getByText('Pode ter caído, há', { exact: false })).toBeVisible();
    await expect.poll(() => writes.filter((w) => w === `POST /api/alerts/${ALERT}/displayed`).length).toBe(1);
    // ver a barra lateral não é "abrir o alerta"
    expect(writes).not.toContain(`POST /api/alerts/${ALERT}/seen`);
  });

  test('o link do alerta encerrado abre o histórico no mês certo', async ({ page }) => {
    const fx = fixture('alert-detail-closed');
    await serve(page, fx);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(fx.path);
    const link = page.getByRole('link', { name: 'Ver no histórico de alertas' });
    await expect(link).toHaveAttribute('href', /\/historico\?periodo=2026-09$/);
  });

  test('o login não segue um "next" com barra invertida', async ({ page }) => {
    const fx = fixture('slide-04-overview');
    const me = fx.routes['GET /api/me'];
    let loggedIn = false;
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth/login') {
        loggedIn = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) });
      }
      if (url.pathname === '/api/me' && !loggedIn) {
        return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized', message: 'Entre de novo.' }) });
      }
      if (url.pathname === '/api/stream') return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'retry: 3600000\n\n' });
      const body = fx.routes[`GET ${url.pathname}`];
      return route.fulfill({ status: body === undefined ? 404 : 200, contentType: 'application/json', body: JSON.stringify(body ?? { error: 'not_found', message: 'x' }) });
    });
    await page.clock.setFixedTime(new Date(fx.time));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/entrar?next=%2F%5Cexemplo.invalid%2Fx');
    await page.getByLabel('E-mail').fill('ana@elderwatch.app');
    await page.getByLabel('Senha', { exact: true }).fill('elderwatch');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await expect(page.getByRole('heading', { name: /Boa tarde, Ana/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('tabela de usuários vira lista quando não cabe (1280 px) e segue tabela em 1440 px', async ({ page }) => {
    const fx = fixture('settings-admin');
    await serve(page, fx);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(fx.path);
    const table = page.getByRole('table', { name: 'Usuários' });
    await expect(table.getByRole('cell', { name: /Administração/ })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Papel' })).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(table.getByRole('columnheader', { name: 'Papel' })).toBeVisible();
  });

  for (const width of [1180, 1280]) {
    test(`lista de pulseiras sem texto sobreposto em ${width} px`, async ({ page }) => {
      const fx = fixture('admin-devices');
      await serve(page, fx);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(fx.path);
      const table = page.getByRole('table', { name: 'Pulseiras' });
      await expect(table).toBeVisible();
      const overlap = await table.evaluate((el) => {
        // parte visível de um texto: o retângulo do texto recortado pelos ancestrais com overflow ≠ visible
        const visibleRight = (node: Text, cell: Element): number => {
          const range = document.createRange();
          range.selectNodeContents(node);
          let right = range.getBoundingClientRect().right;
          for (let a = node.parentElement; a && a !== cell.parentElement; a = a.parentElement) {
            if (getComputedStyle(a).overflowX !== 'visible') right = Math.min(right, a.getBoundingClientRect().right);
          }
          return right;
        };
        // em cada linha, o texto de uma célula não pode invadir a célula seguinte
        for (const row of el.querySelectorAll('[role="row"]')) {
          const cells = [...row.querySelectorAll(':scope > [role="cell"]')] as HTMLElement[];
          for (let i = 0; i < cells.length - 1; i++) {
            const next = cells[i + 1]!.getBoundingClientRect();
            if (next.width === 0 || getComputedStyle(cells[i + 1]!).display === 'none') continue;
            const walker = document.createTreeWalker(cells[i]!, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
              if (!n.textContent?.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(n);
              const r = range.getBoundingClientRect();
              const sameLine = r.top < next.bottom && next.top < r.bottom;
              if (sameLine && visibleRight(n, cells[i]!) > next.left + 1) return `${n.textContent} × ${cells[i + 1]!.textContent}`;
            }
          }
          // nada passa da borda direita da tabela
          const last = row.querySelector(':scope > [role="cell"]:last-child, :scope > [role="columnheader"]:last-child') as HTMLElement | null;
          if (last && last.scrollWidth > last.clientWidth + 1 && getComputedStyle(last).overflowX === 'visible') return `${last.textContent} passa da tabela`;
          for (const child of last ? [...last.querySelectorAll('*')] : []) {
            if (child.getBoundingClientRect().right > el.getBoundingClientRect().right + 1) return `${child.textContent} passa da tabela`;
          }
        }
        return null;
      });
      expect(overlap).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  for (const width of [1280, 1366]) {
    test(`histórico mostra o tempo de resposta inteiro em ${width} px`, async ({ page }) => {
      const fx = fixture('slide-08-history');
      await serve(page, fx);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(fx.path);
      const text = page.getByText('1 min 34 s', { exact: true });
      await expect(text).toBeVisible();
      const ok = await text.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const table = el.closest('[role="table"]')!.getBoundingClientRect();
        // nada recortado: o texto termina dentro da tabela e é mostrado por inteiro
        return r.right <= table.right + 0.5 && el.scrollWidth <= el.clientWidth + 1;
      });
      expect(ok).toBe(true);
    });
  }

  test('sair do painel apaga a assinatura de push deste aparelho (servidor e navegador)', async ({ page }) => {
    const fx = fixture('settings-caregiver');
    const writes = await serve(page, fx);
    await page.addInitScript(() => {
      const endpoint = 'https://push.exemplo/abc';
      const sub = {
        endpoint,
        unsubscribe: async () => ((window as unknown as { __unsubscribed: boolean }).__unsubscribed = true),
        toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
      };
      Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => ({ pushManager: { getSubscription: async () => sub } }) });
      Object.defineProperty(navigator.serviceWorker, 'register', { value: async () => ({}) });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/ajustes');
    await page.getByRole('button', { name: 'Sair do painel' }).click();
    await expect.poll(() => writes.includes('POST /api/auth/logout')).toBe(true);
    const del = writes.indexOf('DELETE /api/push/subscriptions');
    expect(del).toBeGreaterThan(-1);
    expect(del).toBeLessThan(writes.indexOf('POST /api/auth/logout'));
    expect(await page.evaluate(() => (window as unknown as { __unsubscribed?: boolean }).__unsubscribed)).toBe(true);
  });

  test('detalhe da pulseira sem rolagem horizontal em 1024 px', async ({ page }) => {
    const fx = fixture('admin-device-maria');
    await serve(page, fx);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(fx.path);
    await expect(page.getByRole('heading', { name: 'Últimas detecções de queda' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});
