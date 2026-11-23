/**
 * Leitura e validação das variáveis de ambiente (docs/ARQUITETURA.md, "Configuração").
 */
import { z } from 'zod';
import { DEFAULTS } from '@elderwatch/shared';

/** Strings vazias contam como "não definido" (comum em arquivos .env). */
const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());
const bool = (def: boolean) =>
  z.preprocess((v) => {
    if (v === undefined || v === '') return def;
    if (typeof v === 'boolean') return v;
    return ['1', 'true', 'yes', 'sim', 'on'].includes(String(v).toLowerCase());
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().default('pglite:./data/pglite'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** URL pública da API vista pelas pulseiras e pelo Twilio (padrão: APP_URL). */
  API_PUBLIC_URL: optionalString,
  APP_TIMEZONE: z.string().default(DEFAULTS.timezone),
  VAPID_PUBLIC_KEY: optionalString,
  VAPID_PRIVATE_KEY: optionalString,
  VAPID_SUBJECT: z.string().default('mailto:equipe@elderwatch.app'),
  SMS_PROVIDER: z.enum(['console', 'twilio']).default('console'),
  TWILIO_ACCOUNT_SID: optionalString,
  TWILIO_AUTH_TOKEN: optionalString,
  TWILIO_FROM: optionalString,
  /** Cria dados na primeira subida se o banco estiver vazio. */
  SEED: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['demo', 'slides']).optional()),
  /** Horário do roteiro dos slides (ISO ou HH:MM:SS de 27/09/2026); padrão: DEMO_CLOCK. */
  SEED_AT: optionalString,
  DEMO_CLOCK: optionalString,
  DEMO_CLOCK_MODE: z.enum(['frozen', 'flowing']).default('flowing'),
  WEB_DIST: optionalString,
  /**
   * Atrás de um proxy (Caddy, Nginx): `true` confia no X-Forwarded-For de qualquer origem; o mais
   * seguro é a lista de endereços do proxy, como "127.0.0.1" para um Nginx na mesma máquina.
   */
  TRUST_PROXY: z.preprocess((v) => {
    if (typeof v !== 'string') return v ?? false;
    const s = v.trim().toLowerCase();
    if (['', '0', 'false', 'no', 'nao', 'off'].includes(s)) return false;
    if (['1', 'true', 'yes', 'sim', 'on'].includes(s)) return true;
    return v.trim();
  }, z.union([z.boolean(), z.string()])),
  /** Cookie `Secure`; padrão: ligado em produção. */
  COOKIE_SECURE: z.preprocess((v) => (v === '' || v === undefined ? undefined : v), bool(false).optional()),
  /** Tarefas periódicas (escalonamento, sem sinal, retenção). Desligadas nos testes. */
  JOBS: bool(true),
  /** Cria o primeiro administrador se ainda não existir nenhum (instalação nova em produção). */
  ADMIN_EMAIL: optionalString,
  ADMIN_PASSWORD: optionalString,
  ADMIN_NAME: z.string().default('Equipe ElderWatch'),
  /** Nome desta instância na tela "Saúde do sistema" (padrão: nome da máquina). */
  INSTANCE_NAME: optionalString,
  /** Commit em produção, gravado pelo deploy. */
  APP_REVISION: optionalString,
  /** Pasta onde os scripts da VM gravam backup-status.json e restore-status.json. */
  BACKUP_STATUS_DIR: optionalString,
  /** Bateria mínima (%) para oferecer uma atualização à pulseira (RNF09); 0 desliga a regra. */
  OTA_MIN_BATTERY_PCT: z.coerce.number().int().min(0).max(100).default(DEFAULTS.otaMinBatteryPct),
});

export type Env = z.infer<typeof envSchema>;

export interface Config extends Env {
  apiPublicUrl: string;
  cookieSecure: boolean;
  pushEnabled: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  const e = parsed.data;
  if (e.SMS_PROVIDER === 'twilio' && (!e.TWILIO_ACCOUNT_SID || !e.TWILIO_AUTH_TOKEN || !e.TWILIO_FROM)) {
    throw new Error('Configuração inválida: SMS_PROVIDER=twilio exige TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN e TWILIO_FROM');
  }
  if ((e.VAPID_PUBLIC_KEY && !e.VAPID_PRIVATE_KEY) || (!e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY)) {
    throw new Error('Configuração inválida: defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY juntas');
  }
  if (e.ADMIN_EMAIL && (!e.ADMIN_PASSWORD || e.ADMIN_PASSWORD.length < 8)) {
    throw new Error('Configuração inválida: ADMIN_PASSWORD precisa ter pelo menos 8 caracteres');
  }
  return {
    ...e,
    // em desenvolvimento, um banco vazio já nasce com a demonstração (contas e pulseiras de exemplo)
    SEED: e.SEED ?? (e.NODE_ENV === 'development' ? 'demo' : undefined),
    apiPublicUrl: (e.API_PUBLIC_URL ?? e.APP_URL).replace(/\/+$/, ''),
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    pushEnabled: Boolean(e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY),
  };
}
