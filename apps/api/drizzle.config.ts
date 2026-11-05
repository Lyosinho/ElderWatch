import { defineConfig } from 'drizzle-kit';

// Gera as migrações SQL a partir do esquema (não precisa de banco): pnpm db:generate
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
