/** Ajustes: usuários (administração), perfil, contatos (RN05) e navegação por seção. */
import { expect, test } from '@playwright/test';
import type { UserSummary } from '@elderwatch/shared';
import { loadFixture, mockApi } from './admin-mocks';

test.describe('ajustes', () => {
  test('administrador cria um usuário cuidador', async ({ page }) => {
    const fx = loadFixture('settings-admin');
    let users = fx.routes['GET /api/users'] as UserSummary[];
    const api = await mockApi(page, {
      fixture: fx,
      handlers: {
        'GET /api/users': () => ({ body: users }),
        'POST /api/users': (req) => {
          const b = req.body as { name: string; email: string; role: 'caregiver'; elderIds: string[] };
          const created: UserSummary = {
            id: 'b7c8d9e0-f1a2-4b3c-8d4e-5f6a7b8c9d55',
            name: b.name,
            email: b.email,
            phone: null,
            role: b.role,
            active: true,
            elderIds: b.elderIds,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          };
          users = [...users, created];
          return { body: created };
        },
      },
    });
    await page.goto('/ajustes#usuarios');
    await page.getByRole('button', { name: 'Adicionar usuário' }).click();
    const dialog = page.getByRole('dialog', { name: 'Adicionar usuário' });
    await dialog.getByRole('button', { name: 'Criar conta' }).click();
    await expect(dialog.getByText('Informe o nome (pelo menos 2 letras).')).toBeVisible();
    await expect(dialog.getByText('Use pelo menos 8 caracteres.')).toBeVisible();

    await dialog.getByLabel('Nome').fill('Joana Lima');
    await dialog.getByLabel('E-mail').fill('Joana.Lima@Exemplo.com');
    await dialog.getByLabel('Senha inicial').fill('cuidar2026');
    await dialog.getByText('Maria Aparecida').click();
    await dialog.getByRole('button', { name: 'Criar conta' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Conta de Joana Lima criada.', { exact: false })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Joana Lima' })).toBeVisible();

    const post = api.writes().find((c) => c.path === '/api/users');
    expect(post?.body).toEqual({
      name: 'Joana Lima',
      email: 'joana.lima@exemplo.com',
      phone: null,
      role: 'caregiver',
      password: 'cuidar2026',
      elderIds: ['1f0e2d3c-4b5a-4968-8776-655443322111'],
    });
  });

  test('e-mail já usado aparece no campo', async ({ page }) => {
    await mockApi(page, {
      fixture: loadFixture('settings-admin'),
      handlers: { 'POST /api/users': () => ({ status: 409, body: { error: 'email_exists', message: 'Já existe uma conta com este e-mail.' } }) },
    });
    await page.goto('/ajustes#usuarios');
    await page.getByRole('button', { name: 'Adicionar usuário' }).click();
    const dialog = page.getByRole('dialog', { name: 'Adicionar usuário' });
    await dialog.getByLabel('Nome').fill('Ana Duplicada');
    await dialog.getByLabel('E-mail').fill('ana@elderwatch.app');
    await dialog.getByLabel('Senha inicial').fill('12345678');
    await dialog.getByRole('button', { name: 'Criar conta' }).click();
    await expect(dialog.getByText('Já existe uma conta com este e-mail.')).toBeVisible();
  });

  test('cuidador não vê a seção de usuários e navega pelas seções', async ({ page }) => {
    await mockApi(page, { fixture: loadFixture('settings-caregiver') });
    await page.goto('/ajustes');
    await expect(page.getByRole('heading', { name: 'Seu perfil' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Usuários' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Contatos de emergência' }).click();
    await expect(page).toHaveURL(/#contatos$/);
    await expect(page.getByRole('heading', { name: 'Contatos de Maria' })).toBeVisible();
    await expect(page.getByText('SMS, só quedas', { exact: false })).toBeVisible();
  });

  test('remover o último contato ativo mostra a regra RN05', async ({ page }) => {
    await mockApi(page, {
      fixture: loadFixture('settings-caregiver'),
      handlers: {
        'DELETE /api/contacts/c1300000-0000-4000-8000-000000000013': () => ({
          status: 409,
          body: { error: 'last_active_contact', message: 'A Maria precisa de pelo menos um contato ativo enquanto a pulseira estiver ativa (RN05).' },
        }),
      },
    });
    await page.goto('/ajustes#contatos');
    await page.getByRole('button', { name: 'Editar Dra. Lúcia Mendes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar Dra. Lúcia Mendes' });
    await dialog.getByRole('button', { name: 'Remover' }).click();
    await dialog.getByRole('button', { name: 'Remover' }).click();
    await expect(dialog.getByText('A Maria precisa de pelo menos um contato ativo enquanto a pulseira estiver ativa (RN05).')).toBeVisible();
  });

  test('perfil salva só quando muda e normaliza o telefone', async ({ page }) => {
    const fx = loadFixture('settings-caregiver');
    const api = await mockApi(page, {
      fixture: fx,
      handlers: { 'PATCH /api/me': (req) => ({ body: { ...(fx.routes['GET /api/me'] as object), user: { ...(fx.routes['GET /api/me'] as { user: object }).user, ...(req.body as object) } } }) },
    });
    await page.goto('/ajustes#perfil');
    const save = page.getByRole('button', { name: 'Salvar perfil' });
    await expect(save).toBeDisabled();
    await page.getByLabel('Telefone').fill('(34) 98888-7777');
    await save.click();
    await expect(page.getByText('Perfil atualizado.')).toBeVisible();
    expect(api.writes().find((c) => c.path === '/api/me')?.body).toEqual({ name: 'Ana Souza', phone: '+5534988887777' });
  });
});
