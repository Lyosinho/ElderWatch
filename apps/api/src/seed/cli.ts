/**
 * Cria dados de demonstração em um banco vazio.
 *
 *   pnpm --filter @elderwatch/api seed --demo
 *   pnpm --filter @elderwatch/api seed --scenario slides --at 14:33:02
 *
 * Usa DATABASE_URL (padrão: pglite:./data/pglite). Não apaga nada: recusa bancos com dados.
 * Para ver o roteiro em memória, prefira subir o servidor com SEED=slides e DATABASE_URL=pglite:memory.
 */
import { loadConfig } from '../config.js';
import { createContext } from '../create-context.js';
import { isDatabaseEmpty, resolveSlidesAt, runSeed } from './index.js';

const args = process.argv.slice(2);
const has = (f: string) => args.includes(f);
const value = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

const kind: 'demo' | 'slides' = has('--demo') ? 'demo' : value('--scenario') === 'slides' ? 'slides' : 'demo';
const config = loadConfig({ ...process.env, JOBS: 'false' });
if (config.DATABASE_URL === 'pglite:memory') {
  console.warn('Aviso: DATABASE_URL=pglite:memory é apagado ao final deste comando. Use o servidor com SEED=… para demonstrações em memória.');
}
const { ctx, handle } = await createContext(config, {
  log: { info: (o, m) => console.log(m ?? '', o), warn: (o, m) => console.warn(m ?? '', o), error: (o, m) => console.error(m ?? '', o), debug: () => undefined },
});
if (!(await isDatabaseEmpty(ctx.db))) {
  console.error('O banco já tem dados. Use um banco vazio (por exemplo, outra pasta em DATABASE_URL=pglite:./data/outra).');
  await handle.close();
  process.exit(1);
}
const at = kind === 'slides' ? resolveSlidesAt(value('--at') ?? config.SEED_AT ?? config.DEMO_CLOCK) : new Date();
const t0 = Date.now();
const summary = await runSeed(ctx, kind, at);
await handle.close();

console.log(`\nDados de demonstração criados (${kind}, corte em ${summary.cutoff}) em ${((Date.now() - t0) / 1000).toFixed(1)} s.\n`);
console.log('Contas (senha igual para todas):');
for (const l of summary.logins) console.log(`  ${l.email.padEnd(24)} ${l.password}  (${l.role === 'admin' ? 'administrador' : 'cuidador'})`);
console.log('\nPulseiras de demonstração (token para o simulador):');
for (const d of summary.devices) console.log(`  ${d.serial}  ${d.elder.padEnd(16)} ${d.token}`);
console.log('\nAtenção: estes tokens são fixos e públicos — servem só para demonstração. Pulseiras reais recebem um token aleatório no cadastro.');
