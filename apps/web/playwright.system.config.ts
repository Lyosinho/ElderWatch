/**
 * Testes de SISTEMA: backend real (Fastify + PGlite em memória), painel real (Vite) e pulseiras
 * virtuais (@elderwatch/simulator) falando o protocolo de verdade. Nada é simulado com fixtures.
 *
 * O banco nasce com o roteiro dos slides às 14:30 de 27/09/2026 e o relógio do servidor anda a
 * partir daí (DEMO_CLOCK_MODE=flowing). As pulseiras virtuais acertam a hora pelo `serverTime`
 * (sem SNTP), então a história continua coerente com os dados de demonstração.
 *
 * Rode: pnpm e2e:system   (ou pnpm --filter @elderwatch/web e2e:system)
 */
import { defineConfig } from '@playwright/test';

export const API_PORT = 3200;
export const WEB_PORT = 5190;

export default defineConfig({
  testDir: './e2e-system',
  testMatch: /.*\.spec\.ts$/,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node --import tsx src/server.ts',
      cwd: '../api',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        HOST: '127.0.0.1',
        LOG_LEVEL: 'warn',
        DATABASE_URL: 'pglite:memory',
        SEED: 'slides',
        DEMO_CLOCK: '2026-09-27T14:30:00-03:00',
        DEMO_CLOCK_MODE: 'flowing',
        JOBS: 'true',
        SMS_PROVIDER: 'console',
        APP_URL: `http://localhost:${WEB_PORT}`,
      },
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ELDERWATCH_API_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
