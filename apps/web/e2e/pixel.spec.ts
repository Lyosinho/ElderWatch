/**
 * Fidelidade visual com as telas dos slides (1440×900 @2x). Cada fixture em e2e/fixtures com
 * `reference` vira um teste: a rota é renderizada com as respostas da API do fixture e o relógio
 * fixo no horário do slide, e a diferença de pixels precisa ficar abaixo do limite.
 *
 * Limite padrão: 0,6% dos pixels (a Visão geral fica em ~0,31%; o que sobra é antisserrilhamento
 * e posicionamento subpixel dos glifos — nada visível na sobreposição). Ajuste por fixture com
 * `maxMismatchPct`. Rode: pnpm --filter @elderwatch/web e2e --project=pixel (sem `--`: o pnpm repassaria
 * o separador e o Playwright rodaria todos os projetos)
 *
 * Fixtures com viewport de celular (largura < 600 px, slide 9) ganham a marca @celular e rodam no
 * projeto `pixel-mobile` (390 × 844 a 1,6923×): --project=pixel-mobile. Na referência do celular, a
 * barra de status, o indicador de início e os cantos do aparelho são transparentes e ficam fora da
 * comparação (tools/pixel/scripts/web-mobile-ref.py).
 */
import { expect, test } from '@playwright/test';
import { compareWithReference, loadFixtures, routeFixture } from './helpers';

const DEFAULT_MAX_MISMATCH_PCT = 0.6;

for (const fx of loadFixtures().filter((f) => f.reference)) {
  const phone = (fx.viewport?.width ?? 1440) < 600;
  test(`tela ${fx.name} confere com ${fx.reference}${phone ? ' @celular' : ''}`, async ({ page }, testInfo) => {
    const missing = await routeFixture(page, fx);
    await page.clock.setFixedTime(new Date(fx.time));
    await page.goto(fx.path, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const shot = await page.screenshot({ scale: 'device' });
    expect([...missing], 'todas as chamadas à API têm fixture').toEqual([]);
    const result = compareWithReference(shot, fx.reference!);
    await testInfo.attach('captura', { body: shot, contentType: 'image/png' });
    await testInfo.attach('diferenca', { body: result.diffPng, contentType: 'image/png' });
    expect(result.mismatchPct, `diferença de ${result.mismatchPct.toFixed(3)}%`).toBeLessThan(
      fx.maxMismatchPct ?? DEFAULT_MAX_MISMATCH_PCT,
    );
  });
}
