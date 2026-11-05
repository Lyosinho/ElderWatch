/**
 * Tarefas periódicas: escalonamento das notificações (1 s), pulseiras sem sinal (30 s) e
 * retenção (a cada 6 h). Cada tarefa evita sobreposição e registra falhas sem derrubar o processo.
 * Nos testes, as mesmas funções são chamadas diretamente com o relógio controlado.
 */
import type { AppContext } from '../context.js';
import { dispatchDueNotifications } from '../notifications/dispatcher.js';
import { offlineTick } from '../modules/devices/notices.js';
import { retentionTick } from '../modules/privacy/retention.js';

export interface Scheduler {
  stop(): void;
}

function every(ctx: AppContext, name: string, ms: number, fn: () => Promise<unknown>, runNow = false): NodeJS.Timeout {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (err) {
      ctx.log.error({ err, job: name }, `Falha na tarefa ${name}`);
    } finally {
      running = false;
    }
  };
  if (runNow) void run();
  const t = setInterval(run, ms);
  t.unref();
  return t;
}

export function startScheduler(ctx: AppContext): Scheduler {
  const timers = [
    every(ctx, 'escalonamento', 1000, () => dispatchDueNotifications(ctx)),
    every(ctx, 'sem-sinal', 30_000, () => offlineTick(ctx)),
    every(ctx, 'retencao', 6 * 3600_000, () => retentionTick(ctx), true),
  ];
  return { stop: () => timers.forEach(clearInterval) };
}
