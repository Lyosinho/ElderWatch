/**
 * Dependências compartilhadas pelos serviços. Os serviços recebem o contexto explicitamente,
 * o que permite trocar relógio, banco, push e SMS nos testes e no roteiro dos slides.
 */
import { randomUUID } from 'node:crypto';
import type { Clock } from './clock.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import type { EventBus } from './realtime/bus.js';
import type { PushSender } from './notifications/push.js';
import type { SmsSender } from './notifications/sms.js';
import type { SystemMetrics } from './system/metrics.js';

export interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
  debug(obj: unknown, msg?: string): void;
}

export interface AppContext {
  config: Config;
  db: Db;
  clock: Clock;
  bus: EventBus;
  log: Logger;
  push: PushSender;
  sms: SmsSender;
  /** Medidas desta instância (tela "Saúde do sistema"). */
  metrics: SystemMetrics;
  /** Gera identificadores (determinístico no roteiro dos slides). */
  newId: () => string;
}

export const defaultIdFactory = (): string => randomUUID();

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
};
