/** Versões de firmware (RF18): conferência do arquivo e erros de validação do servidor. */
import { expect, test } from '@playwright/test';
import type { FirmwareRelease } from '@elderwatch/shared';
import { loadFixture, mockApi } from './admin-mocks';

/** Binário mínimo no formato do ESP32-C3 com a marca de versão do ElderWatch. */
function firmwareBin(version: string, opts: { magic?: number; chip?: number } = {}): Buffer {
  const b = Buffer.alloc(8192);
  b[0] = opts.magic ?? 0xe9;
  b.writeUInt16LE(opts.chip ?? 0x0005, 12);
  b.write(`ELDERWATCH_FW_VERSION=${version}\0`, 2048, 'latin1');
  return b;
}

test.describe('versões de firmware', () => {
  test('recusa no navegador um arquivo que não é firmware de ESP32-C3', async ({ page }) => {
    const api = await mockApi(page, { fixture: loadFixture('admin-firmware') });
    await page.goto('/pulseiras/firmware');
    await page.locator('input[type="file"]').setInputFiles({ name: 'firmware.bin', mimeType: 'application/octet-stream', buffer: firmwareBin('1.0.5', { magic: 0x7f }) });
    await expect(page.getByText('Este arquivo não é um firmware de ESP32-C3.')).toBeVisible();
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    expect(api.writes()).toHaveLength(0);
  });

  test('lê a versão gravada no arquivo e aponta versão digitada diferente', async ({ page }) => {
    await mockApi(page, { fixture: loadFixture('admin-firmware') });
    await page.goto('/pulseiras/firmware');
    await page.locator('input[type="file"]').setInputFiles({ name: 'firmware.bin', mimeType: 'application/octet-stream', buffer: firmwareBin('1.0.5') });
    const version = page.getByLabel('Versão', { exact: true });
    await expect(version).toHaveValue('1.0.5');
    await expect(page.getByText('versão 1.0.5 gravada no arquivo')).toBeVisible();
    await version.fill('1.0.6');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('A versão gravada no arquivo é 1.0.5, mas você informou 1.0.6.')).toBeVisible();
  });

  test('mostra o erro de validação do servidor em linguagem simples', async ({ page }) => {
    const api = await mockApi(page, {
      fixture: loadFixture('admin-firmware'),
      handlers: {
        'POST /api/firmware': () => ({ status: 400, body: { error: 'wrong_chip', message: 'Este firmware não foi compilado para o ESP32-C3.' } }),
      },
    });
    await page.goto('/pulseiras/firmware');
    await page.locator('input[type="file"]').setInputFiles({ name: 'elderwatch-1.0.5.bin', mimeType: 'application/octet-stream', buffer: firmwareBin('1.0.5') });
    await page.getByLabel('O que mudou (opcional)').fill('Teste de validação.');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('Este firmware foi compilado para outro chip, não para o ESP32-C3.')).toBeVisible();
    const post = api.writes().find((c) => c.path === '/api/firmware');
    expect(post?.headers['x-requested-with']).toBe('elderwatch');
    expect(String(post?.headers['content-type'])).toContain('multipart/form-data');
  });

  test('envio aceito vira rascunho e pode ser publicado', async ({ page }) => {
    const fx = loadFixture('admin-firmware');
    let releases = fx.routes['GET /api/firmware'] as FirmwareRelease[];
    const draft: FirmwareRelease = {
      ...releases[1]!,
      id: 'f1050000-0000-4000-8000-000000000105',
      version: '1.0.5',
      notes: 'Ajuste fino.',
      status: 'draft',
      publishedAt: null,
      stats: { devicesOnVersion: 0, inProgress: 0, succeeded: 0, failed: 0, rolledBack: 0 },
    };
    const api = await mockApi(page, {
      fixture: fx,
      handlers: {
        'GET /api/firmware': () => ({ body: releases }),
        'POST /api/firmware': () => {
          releases = [draft, ...releases];
          return { body: draft };
        },
        [`POST /api/firmware/${draft.id}/publish`]: () => {
          releases = releases.map((r) => (r.id === draft.id ? { ...r, status: 'published', publishedAt: new Date().toISOString() } : r));
          return { body: releases[0] };
        },
      },
    });
    await page.goto('/pulseiras/firmware');
    await page.locator('input[type="file"]').setInputFiles({ name: 'firmware.bin', mimeType: 'application/octet-stream', buffer: firmwareBin('1.0.5') });
    await page.getByLabel('O que mudou (opcional)').fill('Ajuste fino.');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('Versão 1.0.5 enviada como rascunho. Publique quando quiser liberar.')).toBeVisible();

    const row = page.getByRole('row').filter({ hasText: '1.0.5' });
    await row.getByRole('button', { name: 'Publicar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Publicar a versão 1.0.5?' });
    await dialog.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText('Versão 1.0.5 publicada.')).toBeVisible();
    expect(api.writes().map((c) => `${c.method} ${c.path}`)).toEqual(['POST /api/firmware', `POST /api/firmware/${draft.id}/publish`]);
  });
});
