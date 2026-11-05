import { defineConfig } from 'tsup';

// O pacote compartilhado é TypeScript puro dentro do monorepo: ele é embutido no bundle.
// As demais dependências ficam externas (pdfkit, por exemplo, lê arquivos do próprio pacote).
export default defineConfig({
  entry: {
    server: 'src/server.ts',
    'seed-cli': 'src/seed/cli.ts',
    'migrate-cli': 'src/db/migrate-cli.ts',
    'vapid-cli': 'src/notifications/vapid-cli.ts',
  },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: true,
  noExternal: ['@elderwatch/shared'],
});
