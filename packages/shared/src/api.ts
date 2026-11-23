/**
 * Contrato da API do painel (`/api/...`). O backend valida entradas e serializa respostas
 * com estes esquemas; o painel usa os tipos inferidos.
 *
 * Convenções:
 * - Horários isolados são strings ISO 8601 em UTC (`2026-09-27T17:32:05.000Z`).
 * - Séries de gráfico são tuplas `[epochMs, valor]`, em ordem crescente de tempo.
 * - Textos de interface são montados no painel (ver `format.ts`); a API devolve fatos.
 */
import { z } from 'zod';
import {
  ALERT_EVENT_TYPES,
  ALERT_OUTCOMES,
  ALERT_STATUSES,
  ALERT_TRIGGERS,
  ATTENTION_KINDS,
  CALL_TARGETS,
  CHANNELS,
  DEVICE_STATUSES,
  NOTICE_TYPES,
  NOTIFICATION_STATUSES,
  OTA_FAULT_INJECTIONS,
  OTA_JOB_STATUSES,
  PERSON_STATES,
  PRONOUNS,
  RELEASE_STATUSES,
  ROLES,
  TRIGGER_FILTERS,
} from './domain.js';
import { deviceConfigSchema, DEVICE_SERIAL_RE, ppgDiagSchema, SEMVER_RE } from './device-protocol.js';

export const isoDate = z.iso.datetime({ offset: true });
export const uuid = z.uuid();
export const seriesPoint = z.tuple([z.number(), z.number()]);
export const series = z.array(seriesPoint);
export type SeriesPoint = z.infer<typeof seriesPoint>;

/** Horário do dia "HH:MM" (24 h). */
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/**
 * Do Brasil (com +55 ou sem "+"): DDD e número, 10 ou 11 dígitos. De outro país: 8 a 15 dígitos (E.164).
 * A pontuação não conta: "(34) 9999" tem só 6 dígitos e não recebe SMS.
 */
function plausiblePhone(value: string): boolean {
  const t = value.trim();
  const digits = t.replace(/[^0-9]/g, '');
  if (t.startsWith('+') && !t.startsWith('+55')) return digits.length >= 8 && digits.length <= 15;
  const national = nationalDigits(t, digits);
  return national.length === 10 || national.length === 11;
}

/** Dígitos depois do código do país (+55, ou 55 na frente de um número completo). */
function nationalDigits(t: string, digits: string): string {
  if (t.startsWith('+55')) return digits.slice(2);
  if (digits.startsWith('55') && digits.length >= 12) return digits.slice(2);
  return digits;
}

/** Telefone brasileiro ou internacional, com ou sem formatação (normalizado no backend para E.164). */
export const phone = z.string().trim().regex(/^\+?[\d\s().-]{8,20}$/, 'Telefone inválido').refine(plausiblePhone, 'Telefone inválido');

export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// ---------------------------------------------------------------------------
// Referências
// ---------------------------------------------------------------------------

export const userRefSchema = z.object({
  id: uuid,
  name: z.string(),
  initials: z.string(),
});
export type UserRef = z.infer<typeof userRefSchema>;

export const elderRefSchema = z.object({
  id: uuid,
  name: z.string(),
  /** Primeiro nome usado nos textos ("Maria", "José"). */
  shortName: z.string(),
  initials: z.string(),
  pronoun: z.enum(PRONOUNS),
});
export type ElderRef = z.infer<typeof elderRefSchema>;

// ---------------------------------------------------------------------------
// Sessão
// ---------------------------------------------------------------------------

export const loginRequestSchema = z.object({
  email: z.email().max(200),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const meSchema = z.object({
  user: z.object({
    id: uuid,
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
    role: z.enum(ROLES),
    initials: z.string(),
  }),
  timezone: z.string(),
  serverTime: isoDate,
  /** Chave pública VAPID para assinar o push neste navegador (null se o push não estiver configurado). */
  pushPublicKey: z.string().nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phone.nullable(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export const passwordChangeSchema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(8, 'Use pelo menos 8 caracteres').max(200),
});
export type PasswordChange = z.infer<typeof passwordChangeSchema>;

// ---------------------------------------------------------------------------
// Pulseira (estado resumido)
// ---------------------------------------------------------------------------

export const deviceStateSchema = z.object({
  id: uuid,
  serial: z.string(),
  status: z.enum(DEVICE_STATUSES),
  testMode: z.boolean(),
  batteryPct: z.number().int().nullable(),
  charging: z.boolean().nullable(),
  onWrist: z.boolean().nullable(),
  lastSeenAt: isoDate.nullable(),
  /** Falso quando a última telemetria é mais antiga que o limite de "sem sinal". */
  online: z.boolean(),
  wifiSsid: z.string().nullable(),
  rssi: z.number().int().nullable(),
  fwVersion: z.string().nullable(),
  fwUpdatedAt: isoDate.nullable(),
});
export type DeviceState = z.infer<typeof deviceStateSchema>;

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export const alertSummarySchema = z.object({
  id: uuid,
  elder: elderRefSchema,
  deviceId: uuid.nullable(),
  trigger: z.enum(ALERT_TRIGGERS),
  status: z.enum(ALERT_STATUSES),
  testMode: z.boolean(),
  /** Momento da detecção da queda ou do toque no SOS (relógio da pulseira). */
  triggeredAt: isoDate,
  /** Fim da janela de cancelamento = envio do alerta (null quando cancelado na pulseira). */
  sentAt: isoDate.nullable(),
  receivedAt: isoDate,
  cancelledAt: isoDate.nullable(),
  /** Quanto tempo o idoso levou para cancelar ("Cancelado na pulseira em 4 s"). */
  cancelAfterMs: z.number().int().nullable(),
  impactG: z.number().nullable(),
  /** Primeira abertura por quem recebeu — define "Quem respondeu" e o tempo de resposta (D04). */
  firstSeen: z.object({ by: userRefSchema, at: isoDate }).nullable(),
  /** "Estou a caminho". */
  ack: z.object({ by: userRefSchema, at: isoDate }).nullable(),
  closed: z
    .object({
      by: userRefSchema.nullable(),
      at: isoDate,
      outcome: z.enum(ALERT_OUTCOMES),
      note: z.string().nullable(),
    })
    .nullable(),
  /** firstSeen.at − receivedAt (registro no servidor), em ms — não conta o tempo em que a pulseira ficou sem rede (D04). */
  responseMs: z.number().int().nullable(),
});
export type AlertSummary = z.infer<typeof alertSummarySchema>;

export const alertTimelineEventSchema = z.object({
  id: z.string(),
  type: z.enum(ALERT_EVENT_TYPES),
  at: isoDate,
  user: userRefSchema.nullable(),
  contact: z.object({ id: uuid, name: z.string() }).nullable(),
  /** Dados extras por tipo: `channel`, `target` (ligação), `outcome`, `note`, `impactG`, `cancelledContacts`… */
  data: z.record(z.string(), z.unknown()),
});
export type AlertTimelineEvent = z.infer<typeof alertTimelineEventSchema>;

export const alertNotificationSchema = z.object({
  id: uuid,
  contactId: uuid.nullable(),
  userId: uuid.nullable(),
  name: z.string(),
  /** Verdadeiro quando o destinatário é o usuário que está consultando ("Você"). */
  isMe: z.boolean(),
  channel: z.enum(CHANNELS),
  status: z.enum(NOTIFICATION_STATUSES),
  escalation: z.boolean(),
  scheduledAt: isoDate,
  sentAt: isoDate.nullable(),
  deliveredAt: isoDate.nullable(),
  openedAt: isoDate.nullable(),
});
export type AlertNotification = z.infer<typeof alertNotificationSchema>;

export const elderCareInfoSchema = z.object({
  phone: z.string().nullable(),
  livingSituation: z.string().nullable(),
  addressLine: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  accessNotes: z.string().nullable(),
  accessNotesShort: z.string().nullable(),
  homeWifiSsid: z.string().nullable(),
  hrNormalMin: z.number().int(),
  hrNormalMax: z.number().int(),
  spo2NormalMin: z.number().int(),
});
export type ElderCareInfo = z.infer<typeof elderCareInfoSchema>;

export const alertDetailSchema = alertSummarySchema.extend({
  elder: elderRefSchema.extend(elderCareInfoSchema.shape),
  device: deviceStateSchema.nullable(),
  measurements: z.object({
    impactG: z.number().nullable(),
    impactThresholdG: z.number().nullable(),
    freeFallMs: z.number().int().nullable(),
    orientationDeg: z.number().nullable(),
    /** Última leitura antes do gatilho ("Antes da queda, 75"). */
    hrBefore: z.number().int().nullable(),
    latestHr: z.object({ bpm: z.number().int(), at: isoDate }).nullable(),
    latestSpo2: z.object({ pct: z.number().int(), at: isoDate }).nullable(),
    /** Início da imobilidade informada pela pulseira ("Sem se mexer"). */
    stillSince: isoDate.nullable(),
    /** Quando a pessoa voltou a se mexer (null se continua parada). */
    movedAt: isoDate.nullable(),
  }),
  /** Leituras de 7 min antes do gatilho até agora. */
  readings: z.array(z.object({ t: z.number(), hr: z.number().nullable(), spo2: z.number().nullable() })),
  timeline: z.array(alertTimelineEventSchema),
  notifications: z.array(alertNotificationSchema),
  /** Próximo aviso agendado ("Se ninguém responder até 14:33:20, avisamos o Pedro"). */
  nextEscalation: z.object({ contactId: uuid.nullable(), name: z.string(), at: isoDate }).nullable(),
  latency: z.object({
    /** Recebimento no servidor − fim da janela (RNF01). */
    deviceToServerMs: z.number().int().nullable(),
    /** Primeira exibição em um painel − recebimento. */
    serverToPanelMs: z.number().int().nullable(),
  }),
});
export type AlertDetail = z.infer<typeof alertDetailSchema>;

export const alertCallSchema = z.object({ target: z.enum(CALL_TARGETS) });
export type AlertCall = z.infer<typeof alertCallSchema>;

export const alertCloseSchema = z.object({
  outcome: z.enum(ALERT_OUTCOMES),
  note: z.string().trim().max(500).optional(),
});
export type AlertClose = z.infer<typeof alertCloseSchema>;

export const historyQuerySchema = z.object({
  /** `YYYY-MM` ou `last7` (últimos sete dias, RF13). */
  period: z.union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal('last7')]).optional(),
  elderId: uuid.optional(),
  trigger: z.enum(ALERT_TRIGGERS).optional(),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export const historyResponseSchema = z.object({
  serverTime: isoDate,
  period: z.string(),
  range: z.object({ from: isoDate, to: isoDate }),
  /** Pessoas mostradas nas linhas do gráfico "dia a dia" (as acessíveis ao usuário). */
  people: z.array(elderRefSchema),
  rows: z.array(alertSummarySchema),
  summary: z.object({
    total: z.number().int(),
    cancelled: z.number().int(),
    responded: z.number().int(),
    medianResponseMs: z.number().int().nullable(),
  }),
});
export type HistoryResponse = z.infer<typeof historyResponseSchema>;

// ---------------------------------------------------------------------------
// Pessoas e visão geral
// ---------------------------------------------------------------------------

export const personSummarySchema = z.object({
  elder: elderRefSchema.extend({
    age: z.number().int(),
    livingSituation: z.string().nullable(),
  }),
  state: z.enum(PERSON_STATES),
  attention: z
    .object({
      kind: z.enum(ATTENTION_KINDS),
      since: isoDate.nullable(),
      batteryPct: z.number().int().nullable(),
    })
    .nullable(),
  /** Alerta aberto mais recente (o painel inteiro muda quando existe). */
  activeAlert: alertSummarySchema.nullable(),
  lastHr: z.object({ bpm: z.number().int(), at: isoDate }).nullable(),
  lastSpo2: z.object({ pct: z.number().int(), at: isoDate }).nullable(),
  device: deviceStateSchema.nullable(),
});
export type PersonSummary = z.infer<typeof personSummarySchema>;

export const peopleResponseSchema = z.object({
  serverTime: isoDate,
  people: z.array(personSummarySchema),
});
export type PeopleResponse = z.infer<typeof peopleResponseSchema>;

// "voltou a se conectar" não entra no feed: o "sem sinal" encerrado já diz quanto tempo ficou fora
export const feedKindSchema = z.enum([...NOTICE_TYPES, 'alert', 'alert_cancelled']).exclude(['device_online']);
export const FEED_KINDS = feedKindSchema.options;
export type FeedKind = z.infer<typeof feedKindSchema>;

export const feedItemSchema = z.object({
  id: z.string(),
  at: isoDate,
  elder: elderRefSchema,
  kind: feedKindSchema,
  /** Fim de um aviso com duração (ex.: pulseira de volta ao pulso). */
  endedAt: isoDate.nullable(),
  alert: alertSummarySchema.nullable(),
  /** `batteryPct`, `version`, `fromVersion`, `durationMs`… */
  data: z.record(z.string(), z.unknown()),
});
export type FeedItem = z.infer<typeof feedItemSchema>;

export const recipientSchema = z.object({
  /** `user:<id>` ou `phone:<e164>` — agrupa o mesmo contato entre várias pessoas. */
  key: z.string(),
  name: z.string(),
  isMe: z.boolean(),
  userId: uuid.nullable(),
  phone: z.string().nullable(),
  relationship: z.string().nullable(),
  channels: z.array(z.enum(CHANNELS)),
  delaySeconds: z.number().int(),
  triggerFilter: z.enum(TRIGGER_FILTERS),
  scheduleStart: timeOfDay.nullable(),
  scheduleEnd: timeOfDay.nullable(),
  active: z.boolean(),
  contactIds: z.array(uuid),
  elderIds: z.array(uuid),
  /** Ligado à conta de um administrador e visto por um cuidador: só a administração altera (D26). */
  readOnly: z.boolean().optional(),
});
export type Recipient = z.infer<typeof recipientSchema>;

export const overviewPersonSchema = personSummarySchema.extend({
  /** Batimentos das últimas 6 horas (média a cada 10 min). */
  hr6h: series,
});
export type OverviewPerson = z.infer<typeof overviewPersonSchema>;

/** Card "Hoje": os mais recentes primeiro; "ver todos" pede o dia inteiro. */
export const TODAY_PAGE_SIZE = 8;
export const TODAY_MAX = 500;

export const overviewQuerySchema = z.object({
  todayLimit: z.coerce.number().int().min(1).max(TODAY_MAX).default(TODAY_PAGE_SIZE),
});
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;

export const overviewResponseSchema = z.object({
  serverTime: isoDate,
  people: z.array(overviewPersonSchema),
  activeAlerts: z.array(alertSummarySchema),
  /** Os `todayLimit` registros mais recentes de hoje. */
  today: z.array(feedItemSchema),
  todayTotal: z.number().int(),
  recipients: z.array(recipientSchema),
  lastFall: z.object({ elder: elderRefSchema, at: isoDate }).nullable(),
  /** Telemetria mais recente entre as pulseiras ("Pulseiras sincronizadas há poucos segundos"). */
  lastSyncAt: isoDate.nullable(),
});
export type OverviewResponse = z.infer<typeof overviewResponseSchema>;

export const elderFullSchema = elderRefSchema.extend({
  ...elderCareInfoSchema.shape,
  birthDate: z.iso.date(),
  age: z.number().int(),
  consentAt: isoDate.nullable(),
  consentBy: z.string().nullable(),
  caregiverIds: z.array(uuid),
});
export type ElderFull = z.infer<typeof elderFullSchema>;

export const elderDetailSchema = z.object({
  serverTime: isoDate,
  person: personSummarySchema,
  elder: elderFullSchema,
  hr24h: series,
  spo2_24h: series,
  /** Quedas nas últimas 24 h (marcadores no gráfico). */
  falls: z.array(z.object({ alertId: uuid, at: isoDate })),
  device: deviceStateSchema
    .extend({
      /** Estimativa de quando a bateria acaba ("Dura até amanhã, por volta das 19h"). */
      batteryEmptyAt: isoDate.nullable(),
      atHome: z.boolean().nullable(),
    })
    .nullable(),
  recentAlerts: z.array(alertSummarySchema),
  canEdit: z.boolean(),
});
export type ElderDetail = z.infer<typeof elderDetailSchema>;

export const READING_PERIODS = [1, 7, 30, 90] as const;
export type ReadingPeriod = (typeof READING_PERIODS)[number];
export const readingsQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d): d is ReadingPeriod => (READING_PERIODS as readonly number[]).includes(d), 'Período inválido')
    .default(1),
});
export const readingsResponseSchema = z.object({
  serverTime: isoDate,
  from: isoDate,
  to: isoDate,
  bucketMinutes: z.number().int(),
  hr: series,
  spo2: series,
  /** Quedas (não canceladas) no período, para os marcadores dos gráficos. */
  falls: z.array(z.object({ alertId: uuid, at: isoDate })).default([]),
  stats: z.object({
    hrAvg: z.number().nullable(),
    hrMin: z.number().nullable(),
    hrMax: z.number().nullable(),
    spo2Avg: z.number().nullable(),
    spo2Min: z.number().nullable(),
    count: z.number().int(),
  }),
});
export type ReadingsResponse = z.infer<typeof readingsResponseSchema>;

export const elderCareUpdateSchema = z.object({
  phone: phone.nullable(),
  livingSituation: z.string().trim().max(80).nullable(),
  addressLine: z.string().trim().max(120).nullable(),
  district: z.string().trim().max(80).nullable(),
  city: z.string().trim().max(80).nullable(),
  accessNotes: z.string().trim().max(200).nullable(),
  accessNotesShort: z.string().trim().max(60).nullable(),
  homeWifiSsid: z.string().trim().max(32).nullable(),
  hrNormalMin: z.number().int().min(30).max(120),
  hrNormalMax: z.number().int().min(60).max(200),
  spo2NormalMin: z.number().int().min(80).max(100),
});
export type ElderCareUpdate = z.infer<typeof elderCareUpdateSchema>;

export const elderAdminInputSchema = elderCareUpdateSchema.extend({
  name: z.string().trim().min(2).max(80),
  shortName: z.string().trim().min(1).max(30),
  pronoun: z.enum(PRONOUNS),
  birthDate: z.iso.date(),
  caregiverIds: z.array(uuid),
});
export type ElderAdminInput = z.infer<typeof elderAdminInputSchema>;

export const consentInputSchema = z.object({
  givenBy: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(300).optional(),
});
export type ConsentInput = z.infer<typeof consentInputSchema>;

// ---------------------------------------------------------------------------
// Contatos de emergência (RF16)
// ---------------------------------------------------------------------------

export const contactSchema = z.object({
  id: uuid,
  elderId: uuid,
  userId: uuid.nullable(),
  isMe: z.boolean(),
  name: z.string(),
  phone: z.string().nullable(),
  relationship: z.string().nullable(),
  channels: z.array(z.enum(CHANNELS)),
  delaySeconds: z.number().int(),
  triggerFilter: z.enum(TRIGGER_FILTERS),
  scheduleStart: timeOfDay.nullable(),
  scheduleEnd: timeOfDay.nullable(),
  active: z.boolean(),
  position: z.number().int(),
  /** Ligado à conta de um administrador e visto por um cuidador: só a administração altera (D26). */
  readOnly: z.boolean().optional(),
});
export type Contact = z.infer<typeof contactSchema>;

export const contactInputSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    phone: phone.nullable(),
    relationship: z.string().trim().max(40).nullable(),
    userId: uuid.nullable(),
    channels: z.array(z.enum(CHANNELS)).min(1, 'Escolha pelo menos um canal'),
    delaySeconds: z.number().int().min(0).max(3600),
    triggerFilter: z.enum(TRIGGER_FILTERS),
    scheduleStart: timeOfDay.nullable(),
    scheduleEnd: timeOfDay.nullable(),
    active: z.boolean(),
  })
  .refine((c) => !c.channels.includes('sms') || !!c.phone, {
    message: 'Informe o telefone para avisar por SMS',
    path: ['phone'],
  })
  .refine((c) => (!c.channels.includes('panel') && !c.channels.includes('push')) || !!c.userId, {
    message: 'Painel e celular exigem uma conta de acesso',
    path: ['channels'],
  })
  .refine((c) => (c.scheduleStart === null) === (c.scheduleEnd === null), {
    message: 'Informe o início e o fim do horário',
    path: ['scheduleEnd'],
  });
export type ContactInput = z.infer<typeof contactInputSchema>;

/** "Adicionar" na visão geral: o mesmo contato para várias pessoas. */
export const recipientInputSchema = z.object({
  contact: contactInputSchema,
  elderIds: z.array(uuid).min(1, 'Escolha pelo menos uma pessoa'),
});
export type RecipientInput = z.infer<typeof recipientInputSchema>;

// ---------------------------------------------------------------------------
// Pulseiras, firmware e OTA (RF09, RF17, RF18, RF20)
// ---------------------------------------------------------------------------

export const otaJobSchema = z.object({
  id: uuid,
  deviceId: uuid,
  release: z.object({ id: uuid, version: z.string() }),
  fromVersion: z.string().nullable(),
  status: z.enum(OTA_JOB_STATUSES),
  error: z.string().nullable(),
  faultInjection: z.enum(OTA_FAULT_INJECTIONS).nullable(),
  requestedBy: userRefSchema.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
  finishedAt: isoDate.nullable(),
});
export type OtaJob = z.infer<typeof otaJobSchema>;

export const deviceSummarySchema = deviceStateSchema.extend({
  label: z.string().nullable(),
  elder: elderRefSchema.nullable(),
  tokenHint: z.string(),
  activatedAt: isoDate.nullable(),
  createdAt: isoDate,
  activeOtaJob: otaJobSchema.nullable(),
});
export type DeviceSummary = z.infer<typeof deviceSummarySchema>;

export const deviceDetailSchema = deviceSummarySchema.extend({
  config: deviceConfigSchema,
  /** Último diagnóstico do sensor óptico (memória do servidor, para calibrar no pulso). */
  ppgDiag: ppgDiagSchema.extend({ at: isoDate }).nullable().optional(),
  otaJobs: z.array(otaJobSchema),
  batteryHistory: series,
  boots: z.array(z.object({ at: isoDate, reason: z.string(), fw: z.string() })),
  stats: z.object({
    alerts30d: z.number().int(),
    falls30d: z.number().int(),
    sos30d: z.number().int(),
    cancelled30d: z.number().int(),
    falseAlarms30d: z.number().int(),
    medianLatencyMs: z.number().int().nullable(),
    p95LatencyMs: z.number().int().nullable(),
  }),
  /** Últimas detecções de queda com as medidas, para calibração (UC03 4a). */
  detections: z.array(
    z.object({
      alertId: uuid,
      at: isoDate,
      status: z.enum(ALERT_STATUSES),
      outcome: z.enum(ALERT_OUTCOMES).nullable(),
      impactG: z.number().nullable(),
      freeFallMs: z.number().int().nullable(),
      orientationDeg: z.number().nullable(),
      testMode: z.boolean(),
    }),
  ),
  /** Usado para exibir o comando de provisionamento. */
  apiBaseUrl: z.string(),
});
export type DeviceDetail = z.infer<typeof deviceDetailSchema>;

export const deviceCreateSchema = z.object({
  serial: z.string().trim().toUpperCase().regex(DEVICE_SERIAL_RE, 'Use letras maiúsculas, números e hífen'),
  label: z.string().trim().max(60).nullable(),
});
export type DeviceCreate = z.infer<typeof deviceCreateSchema>;

export const deviceTokenResponseSchema = z.object({
  device: deviceSummarySchema,
  /** Mostrado uma única vez. */
  token: z.string(),
});
export type DeviceTokenResponse = z.infer<typeof deviceTokenResponseSchema>;

export const deviceUpdateSchema = z.object({
  label: z.string().trim().max(60).nullable().optional(),
  elderId: uuid.nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  testMode: z.boolean().optional(),
  config: deviceConfigSchema.omit({ version: true }).partial().extend({
    fall: deviceConfigSchema.shape.fall.partial().optional(),
  }).optional(),
});
export type DeviceUpdate = z.infer<typeof deviceUpdateSchema>;

export const otaRequestSchema = z.object({
  releaseId: uuid,
  faultInjection: z.enum(OTA_FAULT_INJECTIONS).nullable().default(null),
});
export type OtaRequest = z.infer<typeof otaRequestSchema>;

export const firmwareReleaseSchema = z.object({
  id: uuid,
  version: z.string().regex(SEMVER_RE),
  notes: z.string().nullable(),
  sha256: z.string(),
  sizeBytes: z.number().int(),
  status: z.enum(RELEASE_STATUSES),
  uploadedBy: userRefSchema.nullable(),
  createdAt: isoDate,
  publishedAt: isoDate.nullable(),
  stats: z.object({
    devicesOnVersion: z.number().int(),
    inProgress: z.number().int(),
    succeeded: z.number().int(),
    failed: z.number().int(),
    rolledBack: z.number().int(),
  }),
});
export type FirmwareRelease = z.infer<typeof firmwareReleaseSchema>;

// ---------------------------------------------------------------------------
// Usuários (administração)
// ---------------------------------------------------------------------------

export const userSummarySchema = z.object({
  id: uuid,
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: z.enum(ROLES),
  active: z.boolean(),
  elderIds: z.array(uuid),
  lastLoginAt: isoDate.nullable(),
  createdAt: isoDate,
});
export type UserSummary = z.infer<typeof userSummarySchema>;

export const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(200),
  phone: phone.nullable(),
  role: z.enum(ROLES),
  password: z.string().min(8, 'Use pelo menos 8 caracteres').max(200),
  elderIds: z.array(uuid),
});
export type UserCreate = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = userCreateSchema
  .omit({ password: true })
  .partial()
  .extend({
    active: z.boolean().optional(),
    password: z.string().min(8).max(200).optional(),
  });
export type UserUpdate = z.infer<typeof userUpdateSchema>;

// ---------------------------------------------------------------------------
// Web Push
// ---------------------------------------------------------------------------

export const pushSubscriptionInputSchema = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  userAgent: z.string().max(300).optional(),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;

/** Conteúdo entregue ao service worker. */
export const pushPayloadSchema = z.object({
  kind: z.enum(['alert', 'notice', 'test']),
  title: z.string(),
  body: z.string(),
  url: z.string(),
  tag: z.string(),
  critical: z.boolean(),
  alertId: uuid.optional(),
  sentAt: z.number().int(),
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;

// ---------------------------------------------------------------------------
// Tempo real (SSE em /api/stream)
// ---------------------------------------------------------------------------

export const streamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), serverTime: z.number() }),
  z.object({
    type: z.literal('alert'),
    alertId: uuid,
    elderId: uuid,
    change: z.enum(['created', 'updated', 'closed']),
  }),
  z.object({ type: z.literal('person'), elderId: uuid }),
  z.object({ type: z.literal('feed'), elderId: uuid }),
  z.object({ type: z.literal('device'), deviceId: uuid, elderId: uuid.nullable() }),
  z.object({ type: z.literal('contacts'), elderId: uuid }),
  z.object({ type: z.literal('firmware') }),
]);
export type StreamEvent = z.infer<typeof streamEventSchema>;

// ---------------------------------------------------------------------------
// Saúde do sistema (administrador, GET /api/admin/system)
// ---------------------------------------------------------------------------

/** Tempos medidos na tela "Saúde do sistema". */
export enum LatencyMetric {
  /** Fim da janela de cancelamento na pulseira → servidor recebeu o alerta (30 dias). */
  DeviceToServer = 'device_to_server',
  /** Servidor recebeu → primeiro push ou SMS enviado (30 dias). */
  ServerToNotice = 'server_to_notice',
  /** Fim da janela na pulseira → alarme tocou no app do cuidador (30 dias). */
  FallToPhone = 'fall_to_phone',
  /** Requisições HTTP das pulseiras (últimos 15 min). */
  ApiDevice = 'api_device',
  /** Requisições HTTP do painel (últimos 15 min). */
  ApiPanel = 'api_panel',
}

/** Tarefas periódicas do servidor. */
export enum SystemJob {
  Escalation = 'escalonamento',
  Offline = 'sem-sinal',
  Retention = 'retencao',
}

export const latencyStatsSchema = z.object({
  n: z.number().int(),
  p50Ms: z.number().int().nullable(),
  p95Ms: z.number().int().nullable(),
  p99Ms: z.number().int().nullable(),
});
export type LatencyStats = z.infer<typeof latencyStatsSchema>;

export const systemHealthSchema = z.object({
  at: isoDate,
  instance: z.object({
    name: z.string(),
    startedAt: isoDate,
    version: z.string(),
    /** Commit em produção, quando o deploy informa. */
    revision: z.string().nullable(),
    node: z.string(),
    rssMb: z.number().int(),
    /** Esta instância roda as tarefas periódicas (eleição pelo banco). */
    leader: z.boolean(),
    /** Conexões de tempo real (SSE) abertas nesta instância. */
    streams: z.number().int(),
  }),
  database: z.object({
    ok: z.boolean(),
    pingMs: z.number().nullable(),
    version: z.string().nullable(),
    sizeMb: z.number().nullable(),
  }),
  queue: z.object({
    /** Avisos vencidos esperando o despachante. */
    due: z.number().int(),
    oldestDueS: z.number().int().nullable(),
    /** Escalonamentos agendados para depois. */
    upcoming: z.number().int(),
    last24h: z.object({
      sent: z.number().int(),
      delivered: z.number().int(),
      opened: z.number().int(),
      failed: z.number().int(),
      skipped: z.number().int(),
      cancelled: z.number().int(),
    }),
  }),
  latency: z.record(z.enum(LatencyMetric), latencyStatsSchema),
  http: z.object({ requests15m: z.number().int(), errors15m: z.number().int() }),
  devices: z.object({
    active: z.number().int(),
    online: z.number().int(),
    /** Eventos reenviados pela pulseira e descartados pela chave de idempotência, desde que a instância subiu. */
    duplicatesIgnored: z.number().int(),
  }),
  /** Backup diário do banco e teste semanal de restauração (scripts da VM; null = sem informação). */
  backup: z.object({
    lastAt: isoDate.nullable(),
    sizeMb: z.number().nullable(),
    /** Cópia enviada para fora da VM (Object Storage da Oracle). */
    offsite: z.boolean().nullable(),
    restoreTestAt: isoDate.nullable(),
    restoreOk: z.boolean().nullable(),
  }),
  jobs: z.array(
    z.object({
      name: z.enum(SystemJob),
      everyS: z.number(),
      runs: z.number().int(),
      lastRunAt: isoDate.nullable(),
      lastMs: z.number().int().nullable(),
      lastError: z.string().nullable(),
    }),
  ),
});
export type SystemHealth = z.infer<typeof systemHealthSchema>;
