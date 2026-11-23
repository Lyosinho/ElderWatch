/**
 * Ponto de entrada do backend: lê a configuração, migra o banco, cria dados de demonstração
 * (opcional), sobe o HTTP e as tarefas periódicas.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { loadConfig } from './config.js';
import { createContext } from './create-context.js';
import { buildApp } from './app.js';
import { startScheduler } from './jobs/scheduler.js';
import { PgCluster } from './realtime/cluster.js';
import { isDatabaseEmpty, resolveSlidesAt, runSeed } from './seed/index.js';
import { users } from './db/schema.js';
import { hashPassword } from './lib/crypto.js';

const config = loadConfig();
const { ctx, handle } = await createContext(config);

const app = await buildApp(ctx, {
  useAppLogger: true,
  logger:
    config.NODE_ENV === 'production'
      ? { level: config.LOG_LEVEL }
      : {
          level: config.LOG_LEVEL,
          transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' } },
        },
});

const empty = await isDatabaseEmpty(ctx.db);
if (config.SEED && empty) {
  const at = config.SEED === 'slides' ? resolveSlidesAt(config.SEED_AT ?? config.DEMO_CLOCK) : ctx.clock.now();
  ctx.log.info({ seed: config.SEED, at: at.toISOString() }, 'Criando dados de demonstração…');
  const summary = await runSeed(ctx, config.SEED, at);
  ctx.log.info(
    {
      contas: summary.logins.map((l) => `${l.email} / ${l.password}`),
      pulseiras: summary.devices.map((d) => `${d.serial} (${d.elder}): ${d.token}`),
    },
    'Dados de demonstração prontos (tokens fixos, só para demonstração)',
  );
}

// Primeiro administrador de uma instalação nova (produção)
if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) {
  const email = config.ADMIN_EMAIL.trim().toLowerCase();
  const admins = await ctx.db.select({ id: users.id }).from(users).where(eq(users.role, 'admin')).limit(1);
  if (admins.length === 0) {
    const now = ctx.clock.now();
    await ctx.db.insert(users).values({
      id: randomUUID(),
      name: config.ADMIN_NAME,
      email,
      passwordHash: await hashPassword(config.ADMIN_PASSWORD),
      role: 'admin',
      createdAt: now,
      updatedAt: now,
    });
    ctx.log.info({ email }, 'Administrador inicial criado');
  }
} else if (empty && !config.SEED) {
  ctx.log.warn(
    'Banco vazio e sem contas. Defina ADMIN_EMAIL e ADMIN_PASSWORD para criar o primeiro administrador, ou SEED=demo para dados de demonstração.',
  );
}

// várias instâncias no mesmo PostgreSQL: tempo real repassado por NOTIFY e um líder para as tarefas
const cluster = handle.kind === 'postgres' ? new PgCluster({ url: config.DATABASE_URL, bus: ctx.bus, log: ctx.log }) : null;
if (cluster) {
  await cluster.start();
  ctx.metrics.isLeader = () => cluster.isLeader();
}

const scheduler = config.JOBS ? startScheduler(ctx) : null;

await app.listen({ port: config.PORT, host: config.HOST });
ctx.log.info(
  {
    db: handle.kind,
    clock: config.DEMO_CLOCK ? `${config.DEMO_CLOCK} (${config.DEMO_CLOCK_MODE})` : 'real',
    push: ctx.push.enabled,
    sms: ctx.sms.name,
    painel: config.WEB_DIST ?? 'servido pelo Vite (desenvolvimento)',
  },
  'ElderWatch API no ar',
);

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  ctx.log.info({ signal }, 'Encerrando…');
  scheduler?.stop();
  // soltar a liderança logo deixa outra instância assumir sem esperar o banco perceber a queda
  await cluster?.stop();
  await app.close().catch(() => undefined);
  await handle.close().catch(() => undefined);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
