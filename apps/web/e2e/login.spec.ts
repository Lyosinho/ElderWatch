/** Login (RF19): erros em linguagem simples e volta para o endereço pedido. */
import { expect, test } from '@playwright/test';
import { loadFixture, mockApi } from './admin-mocks';

const unauthorized = { status: 401, body: { error: 'unauthorized', message: 'Faça login para continuar.' } };

test.describe('login', () => {
  test('sem sessão, o endereço do site abre a apresentação e o "Entrar" leva ao login', async ({ page }) => {
    await mockApi(page, { handlers: { 'GET /api/me': () => unauthorized } });
    await page.goto('/');
    await expect(page).toHaveURL(/\/conheca$/);
    await page.getByRole('link', { name: 'Entrar', exact: true }).first().click();
    await expect(page).toHaveURL(/\/entrar$/);
    await expect(page.getByLabel('Senha', { exact: true })).toBeVisible();
  });

  test('senha errada mostra o erro e não sai da tela', async ({ page }) => {
    const api = await mockApi(page, {
      handlers: {
        'GET /api/me': () => unauthorized,
        'POST /api/auth/login': () => ({ status: 401, body: { error: 'invalid_credentials', message: 'E-mail ou senha incorretos.' } }),
      },
    });
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill('ana@elderwatch.app');
    await page.getByLabel('Senha', { exact: true }).fill('errada123');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByText('E-mail ou senha incorretos.')).toBeVisible();
    await expect(page).toHaveURL(/\/entrar$/);
    const login = api.writes().find((c) => c.path === '/api/auth/login');
    expect(login?.body).toEqual({ email: 'ana@elderwatch.app', password: 'errada123' });
    expect(login?.headers['x-requested-with']).toBe('elderwatch');
  });

  test('muitas tentativas e servidor fora do ar', async ({ page }) => {
    let attempt = 0;
    await mockApi(page, {
      handlers: {
        'GET /api/me': () => unauthorized,
        'POST /api/auth/login': () =>
          ++attempt === 1
            ? { status: 429, body: { error: 'rate_limited', message: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.' } }
            : { status: 503, body: { error: 'unavailable', message: 'Service Unavailable' } },
      },
    });
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill('ana@elderwatch.app');
    await page.getByLabel('Senha', { exact: true }).fill('qualquer1');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByText('Muitas tentativas de login. Aguarde alguns minutos e tente de novo.')).toBeVisible();
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByText('O servidor está com problemas agora. Tente de novo em instantes.')).toBeVisible();
  });

  test('valida os campos antes de enviar', async ({ page }) => {
    const api = await mockApi(page, { handlers: { 'GET /api/me': () => unauthorized } });
    await page.goto('/entrar');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByText('Informe o seu e-mail.')).toBeVisible();
    await expect(page.getByText('Informe a senha.')).toBeVisible();
    expect(api.writes()).toHaveLength(0);
  });

  test('entra e volta para a página pedida', async ({ page }) => {
    const fx = loadFixture('admin-devices');
    let loggedIn = false;
    await mockApi(page, {
      fixture: fx,
      handlers: {
        'GET /api/me': () => (loggedIn ? { body: fx.routes['GET /api/me'] } : unauthorized),
        'POST /api/auth/login': () => {
          loggedIn = true;
          return { body: fx.routes['GET /api/me'] };
        },
      },
    });
    await page.goto('/entrar?next=%2Fpulseiras');
    await page.getByLabel('E-mail').fill('equipe@elderwatch.app');
    await page.getByLabel('Senha', { exact: true }).fill('elderwatch');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/pulseiras$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Pulseiras' })).toBeVisible();
  });

  test('não aceita redirecionar para fora do painel', async ({ page }) => {
    const fx = loadFixture('admin-devices');
    let loggedIn = false;
    await mockApi(page, {
      fixture: fx,
      routes: { 'GET /api/overview': undefined },
      handlers: {
        'GET /api/me': () => (loggedIn ? { body: fx.routes['GET /api/me'] } : unauthorized),
        'POST /api/auth/login': () => {
          loggedIn = true;
          return { body: fx.routes['GET /api/me'] };
        },
      },
    });
    await page.goto('/entrar?next=%2F%2Fexemplo.com');
    await page.getByLabel('E-mail').fill('equipe@elderwatch.app');
    await page.getByLabel('Senha', { exact: true }).fill('elderwatch');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
  });

  test('sessão encerrada com o painel aberto volta ao login sem laço', async ({ page }) => {
    const fx = loadFixture('admin-devices');
    let loggedIn = true;
    const meOr401 = () => (loggedIn ? { body: fx.routes['GET /api/me'] } : unauthorized);
    await mockApi(page, {
      fixture: fx,
      handlers: {
        'GET /api/me': meOr401,
        'GET /api/firmware': () => (loggedIn ? { body: fx.routes['GET /api/firmware'] } : unauthorized),
      },
    });
    await page.goto('/pulseiras');
    await expect(page.getByRole('heading', { level: 1, name: 'Pulseiras' })).toBeVisible();
    // a sessão termina em outra aba; o painel aberto troca de tela e leva 401
    loggedIn = false;
    await page.evaluate(() => {
      const w = window as unknown as { __nav: number };
      w.__nav = 0;
      for (const k of ['pushState', 'replaceState'] as const) {
        const orig = history[k].bind(history);
        history[k] = (...args: Parameters<History['pushState']>) => {
          w.__nav += 1;
          return orig(...args);
        };
      }
      history.pushState({}, '', '/pulseiras/firmware');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByLabel('Senha', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/entrar\?next=/);
    expect(await page.evaluate(() => (window as unknown as { __nav: number }).__nav)).toBeLessThan(6);
  });
});
