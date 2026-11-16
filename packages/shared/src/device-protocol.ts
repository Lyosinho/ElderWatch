/**
 * Protocolo pulseira ↔ servidor, versão 1 (docs/PROTOCOLO.md).
 * Usado pelo backend (validação), pelo simulador (geração) e espelhado no firmware.
 */
import { z } from 'zod';
import { ALERT_TRIGGERS } from './domain.js';

export const DEVICE_API_PREFIX = '/api/device/v1';

/** Token: `ewd.<serial>.<segredo base64url de 43 caracteres>`. */
export const DEVICE_TOKEN_RE = /^ewd\.([A-Z0-9-]{3,32})\.([A-Za-z0-9_-]{43})$/;
export const DEVICE_SERIAL_RE = /^[A-Z0-9-]{3,32}$/;
export const EVENT_ID_RE = /^[0-9a-f]{32}$/;
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const epochMs = z.number().int().nonnegative();
const semver = z.string().regex(SEMVER_RE);

// ---------------------------------------------------------------------------
// Telemetria
// ---------------------------------------------------------------------------

export const readingSchema = z.object({
  ts: epochMs.min(1),
  hr: z.number().int().min(30).max(220).nullable(),
  spo2: z.number().int().min(70).max(100).nullable(),
  q: z.number().min(0).max(1).optional(),
  mode: z.enum(['routine', 'alert']).default('routine'),
});
export type DeviceReading = z.infer<typeof readingSchema>;

/** Nível do infravermelho, fração saturada, perfusão, periodicidade, nota e batimento calculado (mesmo descartado). */
export const ppgDiagSchema = z.object({
  dc: z.number().int().nonnegative(),
  perf: z.number().min(0).max(1),
  corr: z.number().min(-1).max(1),
  q: z.number().min(0).max(1),
  sat: z.number().min(0).max(1),
  hr: z.number().int().min(0).max(300),
  /** Amplitude dos LEDs no trecho (0,2 mA por passo). */
  led: z.number().int().min(0).max(255).optional(),
});
export type PpgDiag = z.infer<typeof ppgDiagSchema>;

/** Trecho bruto do sensor óptico (pulseira de bancada), para calibrar o estimador com sinal real. */
export const ppgRawRequestSchema = z.object({
  /** Início do trecho, pelo relógio da pulseira (0 sem hora sincronizada). */
  ts: epochMs,
  fs: z.number().positive().max(1000),
  led: z.number().int().min(0).max(255),
  /** Transbordamentos da fila do sensor no trecho (amostras perdidas). */
  gaps: z.number().int().nonnegative(),
  ir: z.array(z.number().int().min(0).max(262143)).max(640),
  red: z.array(z.number().int().min(0).max(262143)).max(640),
  /** Acelerômetro do mesmo intervalo (mg, 50 amostras/s); accelT0 = atraso da 1ª amostra (ms). */
  accelT0: z.number().int().optional(),
  ax: z.array(z.number().int().min(-32768).max(32767)).max(640).optional(),
  ay: z.array(z.number().int().min(-32768).max(32767)).max(640).optional(),
  az: z.array(z.number().int().min(-32768).max(32767)).max(640).optional(),
});
export type PpgRawRequest = z.infer<typeof ppgRawRequestSchema>;

export const telemetryRequestSchema = z.object({
  fw: semver,
  boot: z.number().int().nonnegative(),
  uptime: z.number().int().nonnegative(),
  ts: epochMs,
  battery: z.object({
    pct: z.number().int().min(0).max(100),
    mv: z.number().int().min(0).max(5000),
    charging: z.boolean().nullable(),
  }),
  wifi: z.object({
    ssid: z.string().max(32),
    rssi: z.number().int().min(-127).max(0),
  }),
  onWrist: z.boolean().nullable(),
  motion: z
    .object({
      still: z.boolean(),
      stillMs: z.number().int().nonnegative(),
    })
    .optional(),
  queue: z.number().int().nonnegative(),
  heap: z.number().int().nonnegative().optional(),
  cfg: z.number().int().nonnegative(),
  readings: z.array(readingSchema).max(30).default([]),
  /** Diagnóstico do sensor óptico no último trecho analisado; inválido é descartado sem recusar a telemetria. */
  ppg: ppgDiagSchema.optional().catch(undefined),
});
export type TelemetryRequest = z.infer<typeof telemetryRequestSchema>;

export const fallConfigSchema = z.object({
  freeFallG: z.number().min(0.1).max(1),
  freeFallMinMs: z.number().int().min(0).max(1000),
  impactG: z.number().min(1.2).max(16),
  impactWindowMs: z.number().int().min(100).max(3000),
  settleMs: z.number().int().min(0).max(5000),
  stillCheckMs: z.number().int().min(500).max(30000),
  stillMaxDevG: z.number().min(0.01).max(1),
  noFreeFallImpactG: z.number().min(1.2).max(16),
  minOrientationDeg: z.number().min(0).max(180),
});
export type FallConfig = z.infer<typeof fallConfigSchema>;

export const deviceConfigSchema = z.object({
  version: z.number().int().positive(),
  telemetryS: z.number().int().min(10).max(3600),
  readingEveryS: z.number().int().min(60).max(7200),
  readingWindowS: z.number().int().min(10).max(120),
  alertReadingS: z.number().int().min(5).max(120),
  cancelWindowS: z.number().int().min(5).max(60),
  sosHoldMs: z.number().int().min(0).max(5000),
  offlineVibrateMin: z.number().int().min(0).max(120),
  fall: fallConfigSchema,
});
export type DeviceConfig = z.infer<typeof deviceConfigSchema>;

export const otaOfferSchema = z.object({
  jobId: z.uuid(),
  version: semver,
  url: z.string(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type OtaOffer = z.infer<typeof otaOfferSchema>;

export const telemetryResponseSchema = z.object({
  serverTime: epochMs,
  cfg: deviceConfigSchema.optional(),
  followUp: z.object({ alertId: z.uuid() }).nullable(),
  ota: otaOfferSchema.nullable(),
});
export type TelemetryResponse = z.infer<typeof telemetryResponseSchema>;

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

export const fallFeaturesSchema = z.object({
  impactG: z.number().min(0).max(32),
  freeFallMs: z.number().int().min(0).max(5000),
  stillS: z.number().min(0).max(600),
  orientationDeg: z.number().min(0).max(180),
  thresholdG: z.number().min(0).max(32),
});
export type FallFeatures = z.infer<typeof fallFeaturesSchema>;

const eventBase = { id: z.string().regex(EVENT_ID_RE) };

export const alertEventSchema = z.object({
  ...eventBase,
  type: z.literal('alert'),
  trigger: z.enum(ALERT_TRIGGERS),
  triggeredAt: epochMs,
  windowEndedAt: epochMs,
  fw: semver,
  battery: z.number().int().min(0).max(100).nullable().optional(),
  hr: z.number().int().min(30).max(220).nullable().optional(),
  spo2: z.number().int().min(70).max(100).nullable().optional(),
  fall: fallFeaturesSchema.optional(),
});

export const alertCancelledEventSchema = z.object({
  ...eventBase,
  type: z.literal('alert_cancelled'),
  trigger: z.enum(ALERT_TRIGGERS),
  triggeredAt: epochMs,
  cancelledAt: epochMs,
  fw: semver,
  fall: fallFeaturesSchema.optional(),
});

export const RESET_REASONS = ['poweron', 'software', 'panic', 'watchdog', 'brownout', 'deepsleep', 'other'] as const;

export const bootEventSchema = z.object({
  ...eventBase,
  type: z.literal('boot'),
  at: epochMs,
  fw: semver,
  reset: z.enum(RESET_REASONS),
  partition: z.string().max(16).optional(),
});

export const OTA_EVENT_STATUSES = ['downloading', 'installed', 'succeeded', 'failed', 'rolled_back', 'postponed'] as const;
export const OTA_ERRORS = [
  'download_failed',
  'sha256_mismatch',
  'image_invalid',
  'write_failed',
  'low_battery',
  'alert_pending',
  'self_test_failed',
] as const;

export const otaEventSchema = z.object({
  ...eventBase,
  type: z.literal('ota'),
  at: epochMs,
  jobId: z.uuid(),
  status: z.enum(OTA_EVENT_STATUSES),
  version: semver,
  error: z.enum(OTA_ERRORS).optional(),
});

export const deviceEventSchema = z.discriminatedUnion('type', [
  alertEventSchema,
  alertCancelledEventSchema,
  bootEventSchema,
  otaEventSchema,
]);
export type DeviceEvent = z.infer<typeof deviceEventSchema>;
export type AlertDeviceEvent = z.infer<typeof alertEventSchema>;
export type AlertCancelledDeviceEvent = z.infer<typeof alertCancelledEventSchema>;
export type BootDeviceEvent = z.infer<typeof bootEventSchema>;
export type OtaDeviceEvent = z.infer<typeof otaEventSchema>;

/**
 * O lote é aceito como lista de objetos quaisquer: cada evento é validado separadamente para
 * que um item malformado não trave a fila da pulseira (status `invalid`).
 */
export const eventsRequestSchema = z.object({
  events: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
});

export const EVENT_RESULT_STATUSES = ['created', 'duplicate', 'ignored', 'invalid'] as const;
export const eventResultSchema = z.object({
  id: z.string(),
  status: z.enum(EVENT_RESULT_STATUSES),
  alertId: z.uuid().optional(),
  reason: z.string().optional(),
});
export type EventResult = z.infer<typeof eventResultSchema>;

export const eventsResponseSchema = z.object({
  serverTime: epochMs,
  results: z.array(eventResultSchema),
});
export type EventsResponse = z.infer<typeof eventsResponseSchema>;

export const deviceErrorSchema = z.object({
  error: z.enum(['bad_request', 'invalid_token', 'device_disabled', 'rate_limited', 'not_found']),
});
