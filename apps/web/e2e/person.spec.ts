/**
 * Página da pessoa (slide 7) e batimentos por período (RF14): textos do estado, navegação para
 * o histórico filtrado, para o alerta e para o histórico de batimentos, e troca de período.
 */
import { expect, test, type Page } from '@playwright/test';
import { loadFixtures, routeFixture, type Fixture } from './helpers';

const MARIA = '1f0e2d3c-4b5a-4968-8776-655443322111';

function fixture(name: string): Fixture {
  const fx = loadFixtures().find((f) => f.name === name);
  if (!fx) throw new Error(`fixture ${name} não encontrado`);
  return fx;
}

/** Junta as rotas de vários fixtures (navegação entre telas). */
function merged(...names: string[]): Fixture {
  const all = names.map(fixture);
  return { ...all[0]!, routes: Object.assign({}, ...all.map((f) => f.routes)) };
}

async function open(page: Page, fx: Fixture, path = fx.path) {
  const missing = await routeFixture(page, fx);
  await page.clock.setFixedTime(new Date(fx.time));
  await page.goto(path);
  return missing;
}

test.describe('página da pessoa', () => {
  test('mostra o estado, a pulseira e os alertas recentes como no slide 7', async ({ page }) => {
    const missing = await open(page, fixture('slide-07-person'));
    await expect(page.getByRole('heading', { level: 1, name: 'Maria Aparecida' })).toBeVisible();
    await expect(page.getByText('78 anos, mora sozinha. Rua Olegário Maciel, 412, Centro, Patos de Minas')).toBeVisible();
    await expect(page.getByText('Tudo bem agora')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ligar para Maria' })).toHaveAttribute('href', 'tel:+5534998112040');
    await expect(page.getByRole('img', { name: /Batimentos de Maria nas últimas 24 horas; último valor 72 bpm/ })).toBeVisible();
    await expect(page.getByText('Dura até amanhã, por volta das 19h')).toBeVisible();
    await expect(page.getByText('Souza_Casa, sinal bom')).toBeVisible();
    await expect(page.getByText('1.0.3, atualizada em 20/09')).toBeVisible();
    await expect(page.getByText('Recebeu ajuda (Ana, 20 s)')).toBeVisible();
    await expect(page.getByText('Cancelado na pulseira em 9 s')).toBeVisible();
    await expect(page.getByText('Recebeu ajuda (Pedro, 1 min 34 s)')).toBeVisible();
    expect([...missing]).toEqual([]);
  });

  test('"Ver todos" abre o histórico filtrado pela pessoa', async ({ page }) => {
    await open(page, merged('slide-07-person', 'slide-08-history'));
    await page.getByRole('link', { name: 'Ver todos' }).click();
    await expect(page).toHaveURL(new RegExp(`/historico\\?pessoa=${MARIA}$`));
    await expect(page.getByRole('button', { name: 'Pessoa: Maria Aparecida' })).toBeVisible();
  });

  test('um alerta recente leva ao detalhe do alerta', async ({ page }) => {
    await open(page, fixture('slide-07-person'));
    await page.getByRole('link', { name: /Botão SOS/ }).click();
    await expect(page).toHaveURL(/\/alertas\/a6e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e6$/);
  });

  test('o selo de bateria baixa aparece em roxo', async ({ page }) => {
    await open(page, fixture('person-maria-attention'));
    await expect(page.getByText('Bateria em 14%').first()).toBeVisible();
    await expect(page.getByText('Carregar hoje')).toBeVisible();
  });
});

test.describe('batimentos e oxigenação por período', () => {
  test('o título do gráfico leva à página e o período muda pela URL', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.pathname.endsWith('/readings')) requests.push(u.search);
    });
    await open(page, merged('slide-07-person', 'readings-maria'));
    await page.getByRole('link', { name: 'Batimentos nas últimas 24 horas' }).click();
    await expect(page).toHaveURL(new RegExp(`/pessoas/${MARIA}/batimentos$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Batimentos e oxigenação' })).toBeVisible();
    await expect(page.getByRole('radio', { name: '24 horas' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Maria Aparecida · uma média a cada 10 minutos')).toBeVisible();

    await page.getByRole('radio', { name: '7 dias' }).click();
    await expect(page).toHaveURL(/dias=7/);
    await expect(page.getByRole('heading', { name: 'Batimentos, 7 dias' })).toBeVisible();
    await expect(page.getByText('Maria Aparecida · uma média por hora')).toBeVisible();

    await page.getByRole('radio', { name: '90 dias' }).click();
    await expect(page.getByRole('heading', { name: 'Batimentos, 90 dias' })).toBeVisible();
    // o título muda junto com a URL; o pedido do período novo sai logo depois
    await expect.poll(() => requests).toEqual(['?days=1', '?days=7', '?days=90']);

    await page.getByRole('link', { name: 'Voltar para a Maria' }).click();
    await expect(page).toHaveURL(new RegExp(`/pessoas/${MARIA}$`));
  });

  test('a página avisa sobre retenção e uso não clínico', async ({ page }) => {
    await open(page, fixture('readings-maria'));
    await expect(page.getByText('As leituras ficam guardadas por 90 dias. São valores de acompanhamento, não são diagnóstico.')).toBeVisible();
  });
});
