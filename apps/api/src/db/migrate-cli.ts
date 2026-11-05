/**
 * Aplica as migrações pendentes: pnpm --filter @elderwatch/api db:migrate
 * (o servidor também migra sozinho ao subir).
 */
import { loadConfig } from '../config.js';
import { openDatabase } from './client.js';

const config = loadConfig();
const handle = await openDatabase(config.DATABASE_URL);
await handle.migrate();
await handle.close();
console.log('Migrações aplicadas.');
