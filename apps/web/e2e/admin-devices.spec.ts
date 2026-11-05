/** Pulseiras e atualização remota (RF17, RF09, RN06, RNF09). */
import { expect, test } from '@playwright/test';
import type { DeviceSummary } from '@elderwatch/shared';
import { loadFixture, mockApi } from './admin-mocks';

const TOKEN = `ewd.EW-0005.${'Zk3mQ9vX2pL7tR4wY8nB1cD6fG0hJ5sA9eU2iO7qWxE'.slice(0, 43)}`;

test.describe('pulseiras', () => {
  test('cadastrar mostra o código de acesso uma única vez', async ({ page }) => {
    const fx = loadFixture('admin-devices');
    let devices = fx.routes['GET /api/devices'] as DeviceSummary[];
    const created: DeviceSummary = {
      ...devices[devices.length - 1]!,
      id: 'd5d6e7f8-a9b0-4cb4-8e5f-6a7b8c9d0e05',
      serial: 'EW-0005',
      label: null,
      tokenHint: TOKEN.slice(-4),
      createdAt: new Date().toISOString(),
    };
    const api = await mockApi(page, {
      fixture: fx,
      handlers: {
        'GET /api/devices': () => ({ body: devices }),
        'POST /api/devices': () => {
          devices = [...devices, created];
          return { body: { device: created, token: TOKEN } };
        },
      },
    });
    await page.goto('/pulseiras');
    await page.getByRole('button', { name: 'Cadastrar pulseira' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Cadastrar pulseira' });
    await dialog.getByLabel('Número de série').fill('ew-0005');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();

    const reveal = page.getByRole('dialog', { name: 'Pulseira EW-0005 cadastrada' });
    await expect(reveal).toBeVisible();
    await expect(reveal.getByText(TOKEN, { exact: true })).toBeVisible();
    await expect(reveal.getByText(`token ${TOKEN}`)).toBeVisible();
    const post = api.writes().find((c) => c.path === '/api/devices');
    expect(post?.body).toEqual({ serial: 'EW-0005', label: null });

    await reveal.getByRole('button', { name: 'Concluir' }).click();
    await expect(reveal).toBeHidden();
    // o código não fica em lugar nenhum da tela depois de fechar
    await expect(page.getByText(TOKEN)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /EW-0005/ })).toBeVisible();
  });

  test('número de série repetido aparece no campo', async ({ page }) => {
    await mockApi(page, {
      fixture: loadFixture('admin-devices'),
      handlers: {
        'POST /api/devices': () => ({
          status: 409,
          body: { error: 'serial_exists', message: 'Já existe uma pulseira com o número de série EW-0001.' },
        }),
      },
    });
    await page.goto('/pulseiras');
    await page.getByRole('button', { name: 'Cadastrar pulseira' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Cadastrar pulseira' });
    await dialog.getByLabel('Número de série').fill('EW-0001');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(dialog.getByText('Já existe uma pulseira com o número de série EW-0001.')).toBeVisible();
  });

  test('cuidador vê as pulseiras sem ações de administração', async ({ page }) => {
    await mockApi(page, { fixture: loadFixture('admin-devices-caregiver') });
    await page.goto('/pulseiras');
    await expect(page.getByRole('heading', { level: 1, name: 'Pulseiras' })).toBeVisible();
    await expect(page.getByRole('link', { name: /EW-0001/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cadastrar pulseira' })).toHaveCount(0);
    await expect(page.getByText('Versões de firmware')).toHaveCount(0);
  });
});

test.describe('atualização remota', () => {
  test('bloqueada com alerta aberto (RN06)', async ({ page }) => {
    const fx = loadFixture('admin-device-alert');
    await mockApi(page, { fixture: fx });
    await page.goto(fx.path);
    await expect(page.getByRole('heading', { name: 'Atualização remota' })).toBeVisible();
    await expect(page.getByText('Há um alerta aberto desta pulseira. A atualização só pode começar depois que ele for encerrado (RN06).')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar atualização' })).toBeDisabled();
  });

  test('bloqueada com bateria abaixo de 40% (RNF09)', async ({ page }) => {
    const fx = loadFixture('admin-device-low-battery');
    await mockApi(page, { fixture: fx });
    await page.goto(fx.path);
    await expect(page.getByText(/A bateria está em 14%\. A atualização só começa com 40% ou mais/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar atualização' })).toBeDisabled();
  });

  test('envia uma versão com o download corrompido para o teste de aceite', async ({ page }) => {
    const fx = loadFixture('admin-device-maria');
    const api = await mockApi(page, {
      fixture: fx,
      handlers: {
        'POST /api/devices/d1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01/ota': (req) => ({
          body: {
            id: 'e9000000-0000-4000-8000-0000000000a9',
            deviceId: 'd1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01',
            release: { id: (req.body as { releaseId: string }).releaseId, version: '1.0.4' },
            fromVersion: '1.0.3',
            status: 'pending',
            error: null,
            faultInjection: 'corrupt_download',
            requestedBy: { id: '9c3e5a74-5b6d-4e8a-9c3f-4d7b0a1e2c33', name: 'Equipe ElderWatch', initials: 'EE' },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            finishedAt: null,
          },
        }),
      },
    });
    await page.goto(fx.path);
    await page.getByLabel('Versão', { exact: true }).selectOption({ label: '1.0.4 (rascunho)' });
    await page.getByText('Corromper o download (teste)').click();
    const send = page.getByRole('button', { name: 'Enviar atualização' });
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.getByText('Versão 1.0.4 enviada. A pulseira recebe na próxima comunicação.')).toBeVisible();
    const post = api.writes().find((c) => c.path.endsWith('/ota'));
    expect(post?.body).toEqual({ releaseId: 'f1040000-0000-4000-8000-000000000104', faultInjection: 'corrupt_download' });
  });

  test('mostra o histórico com falhas em linguagem simples', async ({ page }) => {
    const fx = loadFixture('admin-device-maria');
    await mockApi(page, { fixture: fx });
    await page.goto(fx.path);
    await expect(page.getByText('Voltou para a versão anterior')).toBeVisible();
    await expect(page.getByText('O arquivo chegou corrompido e foi descartado. A pulseira continua na versão 1.0.3.')).toBeVisible();
    await expect(page.getByText('Confirmada em 20/09, 10:14.')).toBeVisible();
  });
});
