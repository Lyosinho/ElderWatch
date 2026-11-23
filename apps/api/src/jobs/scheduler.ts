/**
 * Tarefas periódicas: escalonamento das notificações (1 s), pulseiras sem sinal (30 s) e
 * retenção (a cada 6 h). Cada tarefa evita sobreposição e registra falhas sem derrubar o processo.
 * Com várias instâncias, o escalonamento roda em todas (cada aviso é reservado por um UPDATE
 * condicional) e as tarefas de manutenção só no líder (realtime/cluster.ts).
 * Nos testes, as mesmas funções são chamadas diretamente com o relógio controlado.
 */
import { performance } from 'node:perf_hooks';
import { SystemJob } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { dispatchDueNotifications } from '../notifications/dispatcher.js';
import { offlineTick } from '../modules/devices/notices.js';
import { retentionTick } from '../modules/privacy/retention.js';

export interface Scheduler {
  stop(): void;
}

interface JobOptions {
  runNow?: boolean;
  /** Só a instância líder roda (com uma instância só, ela é sempre a líder). */
  leaderOnly?: boolean;
}

function every(ctx: AppContext, name: SystemJob, ms: number, fn: () => Promise<unknown>, opts: JobOptions = {}): NodeJS.Timeout {
  ctx.metrics.registerJob(name, ms);
  let running = false;
  const run = async () => {
    if (running || (opts.leaderOnly && !ctx.metrics.isLeader())) return;
    running = true;
    const startedAt = new Date();
    const t0 = performance.now();
    let error: unknown = null;
    try {
      await fn();
    } catch (err) {
      error = err;
      ctx.log.error({ err, job: name }, `Falha na tarefa ${name}`);
    } finally {
      running = false;
      ctx.metrics.recordJob(name, startedAt, performance.now() - t0, error);
    }
  };
  if (opts.runNow) void run();
  const t = setInterval(run, ms);
  t.unref();
  return t;
}

export function startScheduler(ctx: AppContext): Scheduler {
  const timers = [
    every(ctx, SystemJob.Escalation, 1000, () => dispatchDueNotifications(ctx)),
    every(ctx, SystemJob.Offline, 30_000, () => offlineTick(ctx), { leaderOnly: true }),
    every(ctx, SystemJob.Retention, 6 * 3600_000, () => retentionTick(ctx), { runNow: true, leaderOnly: true }),
  ];
  return { stop: () => timers.forEach(clearInterval) };
}
