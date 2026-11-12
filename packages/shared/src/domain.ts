/**
 * Vocabulário do domínio do ElderWatch, compartilhado entre backend, painel e simulador.
 * Os valores são os mesmos gravados no banco e trafegados na API.
 */

export const ROLES = ['admin', 'caregiver'] as const;
export type Role = (typeof ROLES)[number];

/** Gatilho do alerta: queda detectada pelo acelerômetro ou botão SOS (RF01, RF02). */
export const ALERT_TRIGGERS = ['fall', 'sos'] as const;
export type AlertTrigger = (typeof ALERT_TRIGGERS)[number];

/**
 * Situação do alerta no servidor.
 * - `cancelled`: o idoso cancelou na pulseira dentro da janela (registro, sem notificação — D02).
 * - `open`: alerta enviado e ainda não encerrado.
 * - `closed`: encerrado por quem cuida com um desfecho (RF15).
 */
export const ALERT_STATUSES = ['cancelled', 'open', 'closed'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/** Desfecho informado ao encerrar ("Está bem", "Recebeu ajuda", "Alarme falso"). */
export const ALERT_OUTCOMES = ['ok', 'helped', 'false_alarm'] as const;
export type AlertOutcome = (typeof ALERT_OUTCOMES)[number];

/** Canais de aviso: painel (tempo real), celular (Web Push) e SMS. */
export const CHANNELS = ['panel', 'push', 'sms'] as const;
export type Channel = (typeof CHANNELS)[number];

export const NOTIFICATION_STATUSES = [
  'scheduled',
  'sent',
  'delivered',
  'opened',
  'failed',
  'skipped',
  'cancelled',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** Filtro de gatilho de um contato ("só quedas"). */
export const TRIGGER_FILTERS = ['all', 'falls_only', 'sos_only'] as const;
export type TriggerFilter = (typeof TRIGGER_FILTERS)[number];

export const DEVICE_STATUSES = ['unassigned', 'active', 'inactive'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const NOTICE_TYPES = [
  'battery_low',
  'off_wrist',
  'device_offline',
  'device_online',
  'firmware_updated',
  'firmware_rollback',
] as const;
export type NoticeType = (typeof NOTICE_TYPES)[number];

export const RELEASE_STATUSES = ['draft', 'published', 'retired'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export const OTA_JOB_STATUSES = [
  'pending',
  'offered',
  'downloading',
  'installing',
  'rebooting',
  'succeeded',
  'failed',
  'rolled_back',
  'cancelled',
  'postponed',
] as const;
export type OtaJobStatus = (typeof OTA_JOB_STATUSES)[number];
export const OTA_ACTIVE_STATUSES: readonly OtaJobStatus[] = [
  'pending',
  'offered',
  'downloading',
  'installing',
  'rebooting',
  'postponed',
];

export const OTA_FAULT_INJECTIONS = ['corrupt_download'] as const;
export type OtaFaultInjection = (typeof OTA_FAULT_INJECTIONS)[number];

/** Pronome usado nos textos ("ela não cancelou", "ele cancelou"). */
export const PRONOUNS = ['ela', 'ele'] as const;
export type Pronoun = (typeof PRONOUNS)[number];

/** Estado resumido de uma pessoa acompanhada (cor do anel na barra lateral). */
export const PERSON_STATES = ['alert', 'attention', 'ok', 'inactive'] as const;
export type PersonState = (typeof PERSON_STATES)[number];

/** Motivo de atenção com a pulseira (cor roxa). */
export const ATTENTION_KINDS = ['battery_low', 'off_wrist', 'offline', 'no_device'] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

/** Tipos de evento na linha do tempo de um alerta. */
export const ALERT_EVENT_TYPES = [
  'detected',
  'sent',
  'notified',
  'delivered',
  'displayed',
  'opened',
  'called',
  'on_the_way',
  'escalated',
  'moved',
  'closed',
] as const;
export type AlertEventType = (typeof ALERT_EVENT_TYPES)[number];

export const CALL_TARGETS = ['elder', 'samu'] as const;
export type CallTarget = (typeof CALL_TARGETS)[number];

/** Limiares e prazos padrão (ver docs/DECISOES.md, D20). */
export const DEFAULTS = {
  cancelWindowS: 15,
  impactThresholdG: 2.5,
  batteryLowPct: 20,
  batteryLowRearmPct: 30,
  otaMinBatteryPct: 40,
  offlineAfterS: 300,
  routineReadingEveryS: 600,
  alertReadingEveryS: 20,
  telemetryEveryS: 60,
  readingsRetentionDays: 90,
  heartbeatsRetentionDays: 30,
  /** Alertas encerrados e avisos que já terminaram (LGPD, art. 15). */
  historyRetentionDays: 365,
  /** Registro de auditoria: logins, acessos a dados de saúde, exportações e exclusões. */
  auditRetentionDays: 365,
  hrNormalMin: 60,
  hrNormalMax: 100,
  spo2NormalMin: 95,
  timezone: 'America/Sao_Paulo',
  samuPhone: '192',
} as const;

/** Configuração padrão enviada à pulseira (PROTOCOLO.md, seção 1). */
export const DEFAULT_DEVICE_CONFIG = {
  version: 1,
  telemetryS: 60,
  readingEveryS: 600,
  readingWindowS: 30,
  alertReadingS: 20,
  cancelWindowS: 15,
  sosHoldMs: 1000,
  offlineVibrateMin: 10,
  fall: {
    freeFallG: 0.5,
    freeFallMinMs: 60,
    impactG: 2.5,
    impactWindowMs: 1000,
    settleMs: 1500,
    stillCheckMs: 4000,
    stillMaxDevG: 0.15,
    noFreeFallImpactG: 3.5,
    minOrientationDeg: 0,
  },
} as const;
