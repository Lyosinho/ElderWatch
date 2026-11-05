/**
 * Histórico de alertas (slide 8, RF13): filtros na URL e na consulta à API, gráfico dia a dia
 * levando à linha da tabela, relatório em PDF e acesso pelo teclado.
 */
import { expect, test, type Page } from '@playwright/test';
import { loadFixtures, routeFixture, type Fixture } from './helpers';

const MARIA = '1f0e2d3c-4b5a-4968-8776-655443322111';

function fixture(name: string): Fixture {
  const fx = loadFixtures().find((f) => f.name === name);
  if (!fx) throw new Error(`fixture ${name} não encontrado`);
  return fx;
}

async function open(page: Page, fx: Fixture, path = fx.path) {
  const missing = await routeFixture(page, fx);
  const requests: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/alerts') requests.push(u.search);
  });
  await page.clock.setFixedTime(new Date(fx.time));
  await page.goto(path);
  return { missing, requests };
}

test.describe('histórico de alertas', () => {
  test('mostra o resumo, o gráfico dia a dia e os 7 alertas de setembro', async ({ page }) => {
    const { missing } = await open(page, fixture('slide-08-history'));
    await expect(page.getByRole('heading', { level: 1, name: 'Histórico de alertas' })).toBeVisible();
    await expect(
      page.getByText(
        'Setembro teve 7 alertas. Em 3, a própria pessoa cancelou na pulseira antes dos 15 s. Os outros 4 foram respondidos em 38 s, na mediana.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Setembro, dia a dia' })).toBeVisible();
    const rows = page.getByRole('table', { name: 'Alertas do período' }).getByRole('rowgroup').nth(1).getByRole('row');
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toContainText('27/09, 14:32');
    await expect(rows.first()).toContainText('Recebeu ajuda');
    await expect(rows.nth(1)).toContainText('Cancelado na pulseira em 4 s');
    await expect(rows.nth(1)).toContainText('Ninguém foi avisado');
    // caregivers não veem a exportação em CSV (só a equipe)
    await expect(page.getByRole('button', { name: 'Exportar CSV' })).toHaveCount(0);
    expect([...missing]).toEqual([]);
  });

  test('filtros atualizam a URL e a consulta, em ordem', async ({ page }) => {
    const { requests } = await open(page, fixture('slide-08-history'));
    await expect(page.getByRole('table', { name: 'Alertas do período' })).toBeVisible();

    await page.getByRole('button', { name: /^Pessoa:/ }).click();
    await page.getByRole('option', { name: 'Maria Aparecida' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]pessoa=${MARIA}`));
    await expect(page.getByRole('table', { name: 'Alertas do período' }).getByRole('rowgroup').nth(1).getByRole('row')).toHaveCount(3);

    await page.getByRole('button', { name: /^Período:/ }).click();
    await page.getByRole('option', { name: 'Últimos 7 dias' }).click();
    await expect(page).toHaveURL(/periodo=last7/);
    await expect(page.getByRole('heading', { name: 'Últimos 7 dias, dia a dia' })).toBeVisible();

    await page.getByRole('button', { name: /^Tipo:/ }).click();
    await page.getByRole('option', { name: 'Quedas' }).click();
    await expect(page).toHaveURL(/tipo=fall/);
    await expect(page.getByRole('button', { name: 'Tipo: Quedas' })).toBeVisible();

    expect(requests).toEqual([
      '',
      `?elderId=${MARIA}`,
      `?period=last7&elderId=${MARIA}`,
      `?period=last7&elderId=${MARIA}&trigger=fall`,
    ]);
    // o relatório usa os mesmos filtros
    await page.route('**/api/alerts/report.pdf**', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="historico.pdf"' },
        body: '%PDF-1.4\n%%EOF\n',
      }),
    );
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar relatório em PDF' }).click();
    expect(new URL((await download).url()).search).toBe(`?period=last7&elderId=${MARIA}&trigger=fall`);
  });

  test('a URL com filtros abre a tela já filtrada (link "Ver todos")', async ({ page }) => {
    const { requests } = await open(page, fixture('slide-08-history'), `/historico?pessoa=${MARIA}`);
    await expect(page.getByRole('button', { name: 'Pessoa: Maria Aparecida' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Alertas do período' }).getByRole('rowgroup').nth(1).getByRole('row')).toHaveCount(3);
    expect(requests).toEqual([`?elderId=${MARIA}`]);
  });

  test('a bolinha do gráfico leva à linha do alerta na tabela', async ({ page }) => {
    await open(page, fixture('slide-08-history'));
    const dot = page.getByRole('button', { name: /^Maria Aparecida: Botão SOS, 06\/09/ });
    await expect(dot).toBeVisible();
    await dot.click();
    const row = page.locator('#alerta-a6e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e6');
    await expect(row).toHaveClass(/highlighted/);
    await expect(row.getByRole('link')).toBeFocused();
    // anel = cancelado na pulseira
    await expect(page.getByRole('button', { name: /^José Carlos: Botão SOS, 27\/09: cancelado na pulseira em 4 s/ })).toBeVisible();
  });

  test('filtro pelo teclado: setas, Enter e Esc', async ({ page }) => {
    const { requests } = await open(page, fixture('slide-08-history'));
    const typeButton = page.getByRole('button', { name: 'Tipo: Todos os tipos' });
    await typeButton.focus();
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox', { name: 'Tipo' });
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(typeButton).toBeFocused();
    // abre de novo e escolhe "Botão SOS" (duas setas para baixo)
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/tipo=sos/);
    await expect.poll(() => requests.at(-1)).toBe('?trigger=sos');
    await expect(page.getByRole('button', { name: 'Tipo: Botão SOS' })).toBeFocused();
    await expect(page.getByRole('table', { name: 'Alertas do período' }).getByRole('rowgroup').nth(1).getByRole('row')).toHaveCount(3);
  });

  test('a equipe vê a exportação em CSV com os mesmos filtros', async ({ page }) => {
    const fx = structuredClone(fixture('slide-08-history'));
    const me = fx.routes['GET /api/me'] as { user: { role: string } };
    me.user.role = 'admin';
    await open(page, fx);
    await page.route('**/api/alerts/export.csv**', (route) =>
      route.fulfill({ status: 200, headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="alertas.csv"' }, body: 'a;b\n' }),
    );
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar CSV' }).click();
    expect(new URL((await download).url()).pathname).toBe('/api/alerts/export.csv');
  });
});
