/**
 * Telas de alerta (slides 5, 6 e 9): visão geral em modo alerta → "Estou a caminho" → detalhe →
 * encerramento → página da pessoa, e a tela de socorro no celular. A API é simulada com os
 * fixtures; as escritas (POST) são registradas para conferir quantas vezes e com que corpo saíram.
 */
import { expect, test, type Page } from '@playwright/test';
import { loadFixtures, type Fixture } from './helpers';

const ALERT = 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1';
const MARIA = '1f0e2d3c-4b5a-4968-8776-655443322111';
const TITLE = 'Maria Aparecida pode ter caído';

function fixture(name: string): Fixture {
  const fx = loadFixtures().find((f) => f.name === name);
  if (!fx) throw new Error(`fixture ${name} não encontrado`);
  return fx;
}

interface Write {
  path: string;
  body: unknown;
}

/**
 * Atende /api com `routes` (objeto mutável: o teste troca as respostas no meio do fluxo) e guarda
 * cada escrita em `writes`. `onWrite` pode devolver a resposta de um POST específico.
 */
async function serve(page: Page, time: string, routes: Record<string, unknown>, writes: Write[], onWrite?: (w: Write) => unknown) {
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `retry: 3600000\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.parse(time) })}\n\n`,
      });
    }
    const key = `${req.method()} ${url.pathname}`;
    let body: unknown = routes[`${key}${url.search}`] ?? routes[key];
    if (req.method() !== 'GET') {
      let sent: unknown = null;
      try {
        sent = req.postDataJSON();
      } catch {
        sent = req.postData();
      }
      const w = { path: url.pathname, body: sent };
      writes.push(w);
      const custom = onWrite?.(w);
      if (custom !== undefined) body = custom;
    }
    if (body === undefined) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: 'Sem fixture' }) });
    }
    if (body === null) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.clock.setFixedTime(new Date(time));
}

const count = (writes: Write[], suffix: string) => writes.filter((w) => w.path === `/api/alerts/${ALERT}/${suffix}`).length;

test.describe('alerta no painel', () => {
  test('visão geral em alerta → "Estou a caminho" → detalhe → encerrar → página da pessoa', async ({ page }) => {
    const before = fixture('slide-05-alert-overview');
    const after = fixture('alert-overview-after-ack');
    const closed = fixture('alert-detail-closed');
    const person = fixture('slide-07-person');
    const routes: Record<string, unknown> = { ...person.routes, ...before.routes };
    const writes: Write[] = [];
    await serve(page, before.time, routes, writes, (w) => {
      if (w.path.endsWith('/on-the-way')) {
        // a partir daqui a API responde com o alerta assumido pela Ana
        Object.assign(routes, after.routes);
        return after.routes[`GET /api/alerts/${ALERT}`];
      }
      if (w.path.endsWith('/close')) return closed.routes[`GET /api/alerts/${ALERT}`];
      return undefined;
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByRole('timer', { name: /Alerta enviado há 42 s/ })).toBeVisible();
    await expect(page.getByText('O que aconteceu até agora')).toBeVisible();
    await expect(page.getByText('Quem foi avisado')).toBeVisible();
    // exibido e visto: uma vez cada, mesmo com o relógio andando
    await expect.poll(() => count(writes, 'displayed')).toBe(1);
    await expect.poll(() => count(writes, 'seen')).toBe(1);

    await page.clock.setFixedTime(new Date(after.time));
    await page.getByRole('button', { name: 'Estou a caminho' }).click();
    await expect(page).toHaveURL(new RegExp(`/alertas/${ALERT}$`));
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByText(/Você avisou às 14:33:05 que está a caminho/)).toBeVisible();
    expect(count(writes, 'on-the-way')).toBe(1);

    // encerrar só depois de dizer como ela está
    const submit = page.getByRole('button', { name: 'Encerrar alerta' });
    await expect(submit).toBeDisabled();
    await expect(page.getByText('Escolha como ela está para encerrar.')).toBeVisible();
    await page.getByRole('textbox', { name: 'O que aconteceu (opcional)' }).fill('  Escorregou no banheiro.  ');
    await expect(submit).toBeDisabled();
    await page.getByRole('radio', { name: 'Recebeu ajuda' }).check();
    await expect(submit).toBeEnabled();
    await expect(page.getByText('Escolha como ela está para encerrar.')).toBeHidden();
    await submit.click();

    await expect(page).toHaveURL(new RegExp(`/pessoas/${MARIA}$`));
    await expect(page.getByText('Alerta encerrado.')).toBeVisible();
    const close = writes.filter((w) => w.path === `/api/alerts/${ALERT}/close`);
    expect(close).toHaveLength(1);
    expect(close[0]!.body).toEqual({ outcome: 'helped', note: 'Escorregou no banheiro.' });
    // nada repetido ao trocar de tela
    expect(count(writes, 'displayed')).toBe(1);
    expect(count(writes, 'seen')).toBe(1);
  });
});

test.describe('socorro no celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('o detalhe vira a tela de socorro; "Abrir o painel completo" mostra o painel', async ({ page }) => {
    const fx = fixture('slide-09-mobile-alert');
    const writes: Write[] = [];
    await serve(page, fx.time, { ...fx.routes }, writes);
    await page.goto(`/alertas/${ALERT}`);

    const dialog = page.getByRole('alertdialog', { name: TITLE });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('timer', { name: /Alerta enviado há 20 s/ })).toBeVisible();
    await expect(dialog.getByText('Em casa, Rua Olegário Maciel, 412')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Ligar para Maria' })).toHaveAttribute('href', 'tel:+5534998112040');
    await expect(dialog.getByRole('link', { name: 'Ligar para o SAMU, 192' })).toHaveAttribute('href', 'tel:192');
    await expect(dialog.getByRole('button', { name: 'Estou a caminho' })).toBeVisible();
    await expect.poll(() => count(writes, 'displayed')).toBe(1);

    await dialog.getByRole('link', { name: 'Abrir o painel completo' }).click();
    await expect(page).toHaveURL(new RegExp(`/alertas/${ALERT}\\?completo=1$`));
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByText('Encerrar o alerta')).toBeVisible();
  });

  test('a visão geral em alerta também vira a tela de socorro, e "Estou a caminho" fica nela', async ({ page }) => {
    const fx = fixture('slide-05-alert-overview');
    const after = fixture('alert-overview-after-ack');
    const routes: Record<string, unknown> = { ...fx.routes };
    const writes: Write[] = [];
    await serve(page, fx.time, routes, writes, (w) => {
      if (!w.path.endsWith('/on-the-way')) return undefined;
      Object.assign(routes, after.routes);
      return after.routes[`GET /api/alerts/${ALERT}`];
    });
    await page.goto('/');

    const dialog = page.getByRole('alertdialog', { name: TITLE });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Estou a caminho' }).click();
    await expect(dialog.getByRole('button', { name: 'Você está a caminho' })).toBeDisabled();
    await expect(page).toHaveURL(/\/$/);
    expect(count(writes, 'on-the-way')).toBe(1);
  });
});
