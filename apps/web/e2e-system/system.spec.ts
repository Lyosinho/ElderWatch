/**
 * Ponta a ponta de verdade: pulseiras virtuais → API → motor de alertas → SSE → painel no
 * navegador. Os testes rodam em série e contam uma história contínua a partir das 14:30 de
 * 27/09/2026 (roteiro dos slides), com o relógio do servidor andando.
 *
 * Pulseiras: Maria com a janela de 15 s REAL (a contagem de verdade); José e Helena aceleradas
 * (speed 15, janela acelerada) para os cenários que não medem a janela.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type PlaywrightWorkerArgs,
} from '@playwright/test';
import { VirtualBracelet, silentSink } from '@elderwatch/simulator';
import {
  alertDetailSchema,
  overviewResponseSchema,
  type AlertDetail,
  type OverviewResponse,
} from '@elderwatch/shared';

const API_PORT = 3200;
const WEB_PORT = 5190;
const DEVICE_API = `http://127.0.0.1:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const PASSWORD = 'elderwatch';

/** Token das pulseiras de DEMONSTRAÇÃO (mesma regra do seed; pulseiras reais têm token aleatório). */
const demoToken = (serial: string) =>
  `ewd.${serial}.${createHash('sha256').update(`elderwatch-demo:${serial}`).digest('base64url')}`;

/** Imagem sintética de firmware ESP32-C3 válida para o servidor e para a pulseira virtual. */
function firmwareImage(version: string, size = 48 * 1024): Buffer {
  const b = Buffer.alloc(size, 0xff);
  b[0] = 0xe9; // byte mágico
  b[1] = 3;
  b[2] = 2;
  b[3] = 0x1f;
  b.writeUInt32LE(0x40380080, 4);
  b[8] = 0xee;
  b.writeUInt16LE(0x0005, 12); // chip id do ESP32-C3
  Buffer.from(`ELDERWATCH_FW_VERSION=${version}\0`, 'latin1').copy(b, 256);
  Buffer.from(`ElderWatch ${version} (teste de sistema)`, 'utf8').copy(b, 320);
  return b;
}

async function apiAs(
  playwright: PlaywrightWorkerArgs['playwright'],
  email: string,
): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({
    baseURL: WEB,
    extraHTTPHeaders: { 'x-requested-with': 'elderwatch' },
  });
  const r = await ctx.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(r.ok(), `login de ${email}`).toBe(true);
  return ctx;
}

async function loginPage(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: WEB,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(`${WEB}/`);
  return { context, page };
}

async function alertDetail(api: APIRequestContext, id: string): Promise<AlertDetail> {
  const r = await api.get(`/api/alerts/${id}`);
  expect(r.status()).toBe(200);
  return alertDetailSchema.parse(await r.json());
}

/** Espera até o detalhe do alerta satisfazer a condição e o devolve. */
async function waitAlert(
  api: APIRequestContext,
  id: string,
  pred: (d: AlertDetail) => boolean,
  timeout = 20_000,
): Promise<AlertDetail> {
  let last: AlertDetail | null = null;
  await expect
    .poll(
      async () => {
        last = await alertDetail(api, id);
        return pred(last);
      },
      { timeout, intervals: [250, 500, 1000] },
    )
    .toBe(true);
  return last!;
}

async function overview(api: APIRequestContext): Promise<OverviewResponse> {
  return overviewResponseSchema.parse(await (await api.get('/api/overview')).json());
}

function bracelet(
  serial: string,
  name: string,
  opts: Partial<ConstructorParameters<typeof VirtualBracelet>[0]> = {},
) {
  return new VirtualBracelet({
    api: DEVICE_API,
    token: demoToken(serial),
    name,
    dataDir: null,
    ntp: false, // a hora vem do servidor (relógio de demonstração)
    exercise: false,
    drainPerHour: 0.2,
    log: silentSink,
    logTelemetry: false,
    seed: serial.length,
    ...opts,
  });
}

async function until(fn: () => boolean, timeout = 15_000, what = 'condição'): Promise<void> {
  const end = Date.now() + timeout;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`Tempo esgotado esperando: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test.describe.configure({ mode: 'serial' });

test.describe('sistema completo: pulseira → servidor → painel', () => {
  let maria: VirtualBracelet;
  let jose: VirtualBracelet;
  let helena: VirtualBracelet;
  let ana: APIRequestContext;
  let admin: APIRequestContext;
  let anaCtx: BrowserContext;
  let page: Page;
  let mariaAlertId = '';

  test.beforeAll(async ({ playwright }) => {
    maria = bracelet('EW-0001', 'Maria Aparecida', { battery: 64, hrBase: 74 });
    jose = bracelet('EW-0002', 'José Carlos', { battery: 82, hrBase: 69, speed: 15, fastWindow: true });
    helena = bracelet('EW-0003', 'Helena Ferreira', { battery: 14, hrBase: 71, speed: 15, fastWindow: true });
    await Promise.all([maria.start(), jose.start(), helena.start()]);
    await until(
      () => [maria, jose, helena].every((b) => b.snapshot().clockSynced && b.snapshot().connected),
      20_000,
      'pulseiras conectadas',
    );
    ana = await apiAs(playwright, 'ana@elderwatch.app');
    admin = await apiAs(playwright, 'equipe@elderwatch.app');
  });

  test.afterAll(async () => {
    await Promise.all([maria?.stop(), jose?.stop(), helena?.stop()]);
    await anaCtx?.close();
    await ana?.dispose();
    await admin?.dispose();
  });

  test('a) Ana entra e vê a visão geral calma, com dados reais das pulseiras', async ({ browser }) => {
    ({ context: anaCtx, page } = await loginPage(browser, 'ana@elderwatch.app'));
    await expect(page.getByRole('heading', { name: 'Boa tarde, Ana' })).toBeVisible();
    await expect(
      page.getByText('Ninguém precisa de ajuda agora. A última queda foi há 12 dias, com a Helena.'),
    ).toBeVisible();
    await expect(page.getByText('Pulseiras sincronizadas há poucos segundos')).toBeVisible();
    for (const name of ['Maria Aparecida', 'José Carlos', 'Helena Ferreira']) {
      await expect(page.getByRole('main').getByText(name, { exact: true })).toBeVisible();
    }
    const ov = await overview(ana);
    expect(ov.activeAlerts).toEqual([]);
    expect(ov.people.map((p) => p.device?.online)).toEqual([true, true, true]);
  });

  test('b) queda da Maria com a janela real de 15 s chega ao painel em menos de 10 s', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Boa tarde, Ana' })).toBeVisible();
    const opened = maria.waitFor('alert-window', undefined, 5_000);
    const registered = maria.waitFor<{ alertId: string | null }>('alert-registered', undefined, 45_000);
    expect(maria.triggerFall({ impactG: 3.8, freeFallMs: 180, orientationDeg: 72 })).toBe(true);
    await opened;
    const windowStart = Date.now();
    const { alertId } = await registered;
    expect(Date.now() - windowStart, 'a janela de cancelamento dura 15 s').toBeGreaterThanOrEqual(14_500);
    expect(alertId).toBeTruthy();
    mariaAlertId = alertId!;

    await expect(page.getByRole('heading', { name: 'Maria Aparecida pode ter caído' })).toBeVisible({
      timeout: 10_000,
    });

    const d = await waitAlert(
      ana,
      mariaAlertId,
      (x) => x.latency.serverToPanelMs !== null && x.firstSeen !== null,
    );
    expect(d.trigger).toBe('fall');
    expect(d.impactG).toBe(3.8);
    expect(d.latency.deviceToServerMs).not.toBeNull();
    expect(Math.abs(d.latency.deviceToServerMs!)).toBeLessThan(10_000);
    expect(d.latency.serverToPanelMs!).toBeLessThan(10_000);
    expect(d.firstSeen?.by.name).toBe('Ana Souza');
    expect(d.timeline.map((e) => e.type)).toEqual(expect.arrayContaining(['detected', 'sent', 'opened']));
    // Pedro agendado (60 s sem resposta); o cenário não tem mais contato só por SMS (D24)
    expect(d.nextEscalation?.name).toBe('Pedro Souza');
    expect(d.notifications.some((n) => n.channel === 'sms')).toBe(false);
  });

  test('c) "Estou a caminho" cancela o escalonamento e o encerramento volta tudo ao normal', async () => {
    await page.getByRole('button', { name: 'Estou a caminho' }).click();
    await expect(page).toHaveURL(new RegExp(`/alertas/${mariaAlertId}$`));
    const d = await waitAlert(
      ana,
      mariaAlertId,
      (x) => x.ack !== null && x.notifications.some((n) => n.escalation),
    );
    expect(d.ack?.by.name).toBe('Ana Souza');
    expect(d.nextEscalation).toBeNull();
    const escalations = d.notifications.filter((n) => n.escalation);
    expect(escalations.map((n) => [n.name, n.status])).toEqual([['Pedro Souza', 'cancelled']]);

    await page.getByRole('radio', { name: 'Recebeu ajuda' }).check();
    await page
      .getByPlaceholder('O que aconteceu? Ex.: escorregou no banheiro.')
      .fill('Escorregou na cozinha; sem ferimentos.');
    const followUpEnded = maria.waitFor('follow-up-ended', undefined, 30_000);
    await page.getByRole('button', { name: 'Encerrar alerta' }).click();
    await expect(page).toHaveURL(/\/pessoas\/[0-9a-f-]+$/);
    await expect(page.getByText('Tudo bem agora')).toBeVisible();

    const closed = await alertDetail(ana, mariaAlertId);
    expect(closed.status).toBe('closed');
    expect(closed.closed).toMatchObject({
      outcome: 'helped',
      note: 'Escorregou na cozinha; sem ferimentos.',
    });

    // a pulseira sai do acompanhamento na próxima telemetria
    await maria.sendTelemetryNow();
    await followUpEnded;

    await page.goto('/historico');
    const row = page
      .getByRole('row')
      .filter({ hasText: 'Maria Aparecida' })
      .filter({ hasText: 'Queda' })
      .filter({ hasText: 'Recebeu ajuda' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Ana Souza');
  });

  test('d) SOS do José cancelado na pulseira: só registro, ninguém é chamado', async () => {
    await page.goto('/');
    const before = (await overview(ana)).today.filter(
      (i) => i.kind === 'alert_cancelled' && i.elder.shortName === 'José',
    ).length;
    const opened = jose.waitFor('alert-window', undefined, 10_000);
    expect(jose.holdSos()).toBe('holding');
    await opened;
    const cancelled = jose.waitFor('alert-cancelled', undefined, 5_000);
    expect(jose.tap()).toBe('cancelled');
    await cancelled;
    await expect
      .poll(
        async () =>
          (await overview(ana)).today.filter(
            (i) => i.kind === 'alert_cancelled' && i.elder.shortName === 'José',
          ).length,
        { timeout: 15_000 },
      )
      .toBe(before + 1);
    expect((await overview(ana)).activeAlerts).toEqual([]);

    await expect(page.getByText(/José apertou o botão SOS e cancelou em \d+ segundos?\./)).toHaveCount(
      before + 1,
    );
    await expect(page.getByRole('heading', { name: 'Boa tarde, Ana' })).toBeVisible();

    await page.goto('/historico');
    const rows = page
      .getByRole('row')
      .filter({ hasText: 'José Carlos' })
      .filter({ hasText: 'Botão SOS' })
      .filter({ hasText: 'Cancelado na pulseira em' });
    await expect(rows).toHaveCount(2); // o do seed (10:02) e o de agora
  });

  test('e) sem Wi-Fi o alerta espera na fila e chega uma única vez quando a rede volta', async () => {
    await page.goto('/');
    maria.setNetwork(false);
    const queued = maria.waitFor('alert-queued', undefined, 30_000);
    expect(maria.triggerFall()).toBe(true);
    await queued;
    expect(maria.snapshot().queueSize).toBeGreaterThan(0);
    expect((await overview(ana)).activeAlerts.filter((a) => a.elder.shortName === 'Maria')).toHaveLength(0);

    const registered = maria.waitFor<{ eventId: string; alertId: string | null; status: string }>(
      'alert-registered',
      undefined,
      30_000,
    );
    maria.setNetwork(true);
    const reg = await registered;
    expect(reg.status).toBe('created');
    await expect
      .poll(
        async () => (await overview(ana)).activeAlerts.filter((a) => a.elder.shortName === 'Maria').length,
      )
      .toBe(1);
    await expect(page.getByRole('heading', { name: 'Maria Aparecida pode ter caído' })).toBeVisible();

    // reenvio do mesmo evento (resposta perdida): o servidor reconhece e não duplica (UC01 6a)
    const now = Date.now();
    const resend = await fetch(`${DEVICE_API}/api/device/v1/events`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${demoToken('EW-0001')}`,
        'content-type': 'application/json',
        'x-firmware-version': '1.0.3',
      },
      body: JSON.stringify({
        events: [
          {
            id: reg.eventId,
            type: 'alert',
            trigger: 'fall',
            triggeredAt: now - 20_000,
            windowEndedAt: now - 5_000,
            fw: '1.0.3',
          },
        ],
      }),
    });
    const body = (await resend.json()) as { results: Array<{ status: string; alertId?: string }> };
    expect(body.results[0]).toMatchObject({ status: 'duplicate', alertId: reg.alertId });
    expect((await overview(ana)).activeAlerts.filter((a) => a.elder.shortName === 'Maria')).toHaveLength(1);

    const close = await ana.post(`/api/alerts/${reg.alertId}/close`, { data: { outcome: 'false_alarm' } });
    expect(close.status()).toBe(200);
  });

  test('f) bateria do José em 18%: aviso no resumo do dia e pessoa em roxo', async () => {
    await page.goto('/');
    jose.setBattery(18);
    await expect
      .poll(
        async () =>
          (await overview(ana)).today.some((i) => i.kind === 'battery_low' && i.elder.shortName === 'José'),
        { timeout: 15_000 },
      )
      .toBe(true);
    await expect(page.getByText('A pulseira do José está com 18% de bateria.')).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: /pessoas/i }).getByText('Bateria em 18%'),
    ).toBeVisible();
    const p = (await overview(ana)).people.find((x) => x.elder.shortName === 'José')!;
    expect(p.state).toBe('attention');
    expect(p.attention).toMatchObject({ kind: 'battery_low', batteryPct: 18 });
  });

  test('g) sem ninguém agir, o contato com atraso é chamado (escalonamento)', async () => {
    const helenaId = (await overview(ana)).people.find((x) => x.elder.shortName === 'Helena')!.elder.id;
    const created = await admin.post(`/api/elders/${helenaId}/contacts`, {
      data: {
        name: 'Vizinha Célia',
        phone: '(34) 99999-0001',
        relationship: 'vizinha',
        userId: null,
        channels: ['sms'],
        delaySeconds: 5,
        triggerFilter: 'all',
        scheduleStart: null,
        scheduleEnd: null,
        active: true,
      },
    });
    expect(created.status()).toBe(201);

    const registered = helena.waitFor<{ alertId: string | null }>('alert-registered', undefined, 20_000);
    expect(helena.triggerFall()).toBe(true);
    const { alertId } = await registered;
    const d = await waitAlert(
      admin,
      alertId!,
      (x) => x.timeline.some((e) => e.type === 'escalated' && e.contact?.name === 'Vizinha Célia'),
      30_000,
    );
    const sms = d.notifications.find((n) => n.name === 'Vizinha Célia')!;
    expect(sms).toMatchObject({ channel: 'sms', escalation: true });
    expect(['sent', 'delivered']).toContain(sms.status);
    expect(
      (await admin.post(`/api/alerts/${alertId}/close`, { data: { outcome: 'false_alarm' } })).status(),
    ).toBe(200);
  });

  test('h) atualização remota pelo painel: confirmada; depois, download corrompido descartado', async ({
    browser,
  }, testInfo) => {
    const devices = (await (await admin.get('/api/devices')).json()) as Array<{ id: string; serial: string }>;
    const mariaDevice = devices.find((x) => x.serial === 'EW-0001')!;
    const { context, page: adminPage } = await loginPage(browser, 'equipe@elderwatch.app');
    try {
      // envio pela tela de versões de firmware
      await adminPage.goto('/pulseiras/firmware');
      const file = testInfo.outputPath('firmware-1.0.4.bin');
      fs.writeFileSync(file, firmwareImage('1.0.4'));
      await adminPage.locator('input[type="file"]').setInputFiles(file);
      await expect(adminPage.getByRole('textbox', { name: 'Versão' })).toHaveValue('1.0.4');
      await adminPage.getByRole('button', { name: 'Enviar', exact: true }).click();
      const row = adminPage.getByRole('row').filter({ hasText: '1.0.4' });
      await expect(row).toContainText('Rascunho');
      await row.getByRole('button', { name: 'Publicar' }).click();
      await adminPage.getByRole('dialog').getByRole('button', { name: 'Publicar' }).click();
      await expect(row).toContainText('Publicada');

      // a pulseira recebe a oferta na telemetria, baixa, confere e confirma
      const ok = maria.waitFor<{ status: string }>('ota', (e) => e.status === 'succeeded', 90_000);
      await maria.sendTelemetryNow();
      await ok;
      await until(() => maria.snapshot().fw === '1.0.4', 15_000, 'versão 1.0.4 na pulseira');
      await adminPage.goto(`/pulseiras/${mariaDevice.id}`);
      await expect(adminPage.getByText('versão 1.0.4', { exact: false }).first()).toBeVisible();
      await expect(adminPage.getByText('Confirmada', { exact: true }).first()).toBeVisible();

      // teste de aceite: download corrompido de propósito → a pulseira descarta e fica na 1.0.4
      const up = await admin.post('/api/firmware', {
        multipart: {
          version: '1.0.5',
          notes: 'Teste de imagem corrompida',
          file: {
            name: 'firmware-1.0.5.bin',
            mimeType: 'application/octet-stream',
            buffer: firmwareImage('1.0.5'),
          },
        },
      });
      expect(up.status()).toBe(201);
      await adminPage.reload();
      await adminPage.locator('#ew-ota-release').selectOption({ label: '1.0.5 (rascunho)' });
      await adminPage.getByText('Corromper o download (teste)', { exact: true }).click();
      await expect(adminPage.getByRole('checkbox', { name: /Corromper o download/ })).toBeChecked();
      await adminPage.getByRole('button', { name: 'Enviar atualização' }).click();
      const failed = maria.waitFor<{ status: string; error: string | null }>(
        'ota',
        (e) => e.status === 'failed',
        90_000,
      );
      await maria.sendTelemetryNow();
      expect((await failed).error).toBe('sha256_mismatch');
      expect(maria.snapshot().fw).toBe('1.0.4');
      await expect(adminPage.getByText('Descartada', { exact: true }).first()).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('i) RN08: Pedro não acessa uma pessoa à qual não está vinculado', async ({ browser, playwright }) => {
    const anaId = ((await (await ana.get('/api/me')).json()) as { user: { id: string } }).user.id;
    const created = await admin.post('/api/elders', {
      data: {
        name: 'Antônio Ribeiro',
        shortName: 'Antônio',
        pronoun: 'ele',
        birthDate: '1950-05-10',
        caregiverIds: [anaId],
        phone: null,
        livingSituation: 'mora sozinho',
        addressLine: null,
        district: null,
        city: null,
        accessNotes: null,
        accessNotesShort: null,
        homeWifiSsid: null,
        hrNormalMin: 60,
        hrNormalMax: 100,
        spo2NormalMin: 95,
      },
    });
    expect(created.status()).toBe(201);
    const elderId = ((await created.json()) as { elder: { id: string } }).elder.id;

    const pedro = await apiAs(playwright, 'pedro@elderwatch.app');
    try {
      expect((await pedro.get(`/api/elders/${elderId}`)).status()).toBe(404);
      expect((await pedro.get(`/api/elders/${elderId}/readings?days=1`)).status()).toBe(404);
      expect((await pedro.get(`/api/elders/${elderId}/contacts`)).status()).toBe(404);
      const people = (await (await pedro.get('/api/people')).json()) as {
        people: Array<{ elder: { id: string } }>;
      };
      expect(people.people.map((p) => p.elder.id)).not.toContain(elderId);
      expect((await ana.get(`/api/elders/${elderId}`)).status()).toBe(200);
    } finally {
      await pedro.dispose();
    }

    const { context, page: pedroPage } = await loginPage(browser, 'pedro@elderwatch.app');
    try {
      await pedroPage.goto(`/pessoas/${elderId}`);
      await expect(pedroPage.getByText('Pessoa não encontrada.')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
