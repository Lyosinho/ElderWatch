import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Os testes de integração sobem servidores HTTP próprios em portas efêmeras.
    pool: 'forks',
  },
});
