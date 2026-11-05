import { defineConfig, devices } from '@playwright/test';

/** Porta própria para os testes visuais/E2E (não colide com o `vite` de desenvolvimento). */
const PORT = Number(process.env.PW_PORT ?? 5180);

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts$/,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
  },
  projects: [
    {
      // Fidelidade visual: densidade 2× NATIVA (não emulada), igual ao Chrome em tela de alta
      // densidade. A emulação do Playwright arredonda caixas para pixels CSS inteiros e desloca
      // bordas em meio pixel em relação às telas de referência.
      name: 'pixel',
      testMatch: /pixel\.spec\.ts$/,
      grepInvert: /@celular/,
      use: {
        browserName: 'chromium',
        viewport: null,
        launchOptions: { args: ['--force-device-scale-factor=2', '--window-size=1440,900', '--hide-scrollbars'] },
        serviceWorkers: 'block',
      },
    },
    {
      // Tela do celular do slide 9: 390 × 844 px CSS com densidade 1,6923 (o telefone da
      // apresentação), também nativa. Só os fixtures marcados com @celular no título do teste.
      name: 'pixel-mobile',
      testMatch: /pixel\.spec\.ts$/,
      grep: /@celular/,
      use: {
        browserName: 'chromium',
        viewport: null,
        launchOptions: { args: ['--force-device-scale-factor=1.6923', '--window-size=390,844', '--hide-scrollbars'] },
        serviceWorkers: 'block',
      },
    },
    {
      name: 'chromium',
      testIgnore: /pixel\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
    },
  ],
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
