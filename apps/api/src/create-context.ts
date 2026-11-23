/**
 * Cria o contexto de execução a partir da configuração (servidor e CLIs).
 */
import type { Config } from './config.js';
import { createClock, type Clock } from './clock.js';
import { defaultIdFactory, silentLogger, type AppContext, type Logger } from './context.js';
import { openDatabase, type DbHandle } from './db/client.js';
import { EventBus } from './realtime/bus.js';
import { createWebPushSender } from './notifications/push.js';
import { createConsoleSmsSender, createTwilioSmsSender } from './notifications/sms.js';
import { SystemMetrics } from './system/metrics.js';

export async function createContext(config: Config, opts: { log?: Logger; clock?: Clock } = {}): Promise<{ ctx: AppContext; handle: DbHandle }> {
  const handle = await openDatabase(config.DATABASE_URL);
  await handle.migrate();
  const log = opts.log ?? silentLogger;
  const ctx: AppContext = {
    config,
    db: handle.db,
    clock: opts.clock ?? createClock({ demoClock: config.DEMO_CLOCK, mode: config.DEMO_CLOCK_MODE }),
    bus: new EventBus(),
    log,
    push: createWebPushSender({ publicKey: config.VAPID_PUBLIC_KEY, privateKey: config.VAPID_PRIVATE_KEY, subject: config.VAPID_SUBJECT }),
    sms:
      config.SMS_PROVIDER === 'twilio'
        ? createTwilioSmsSender({ accountSid: config.TWILIO_ACCOUNT_SID!, authToken: config.TWILIO_AUTH_TOKEN!, from: config.TWILIO_FROM! })
        : createConsoleSmsSender({
            info: (o, m) => ctx.log.info(o, m),
            warn: (o, m) => ctx.log.warn(o, m),
            error: (o, m) => ctx.log.error(o, m),
            debug: (o, m) => ctx.log.debug(o, m),
          }, { simulateDelivery: config.NODE_ENV !== 'production' }),
    metrics: new SystemMetrics(),
    newId: defaultIdFactory,
  };
  return { ctx, handle };
}
