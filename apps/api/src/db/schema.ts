/**
 * Esquema do banco (PostgreSQL / PGlite). Ver docs/ARQUITETURA.md, "Banco de dados".
 * Todas as datas são timestamptz (UTC). Os valores de enum são os mesmos de @elderwatch/shared
 * (a correspondência é verificada em tempo de compilação em ./enums.ts).
 *
 * Este arquivo não importa nada do monorepo para que o drizzle-kit consiga carregá-lo sozinho.
 */
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const id = () => uuid('id').primaryKey().default(sql`gen_random_uuid()`);

/** bytea: Buffer no node-postgres, Uint8Array no PGlite — sempre devolvido como Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value) {
    return value;
  },
  fromDriver(value) {
    return Buffer.isBuffer(value) ? value : Buffer.from(value);
  },
});

export const ROLE_VALUES = ['admin', 'caregiver'] as const;
export const PRONOUN_VALUES = ['ela', 'ele'] as const;
export const CHANNEL_VALUES = ['panel', 'push', 'sms'] as const;
export const TRIGGER_FILTER_VALUES = ['all', 'falls_only', 'sos_only'] as const;
export const DEVICE_STATUS_VALUES = ['unassigned', 'active', 'inactive'] as const;
export const ALERT_TRIGGER_VALUES = ['fall', 'sos'] as const;
export const ALERT_STATUS_VALUES = ['cancelled', 'open', 'closed'] as const;
export const ALERT_OUTCOME_VALUES = ['ok', 'helped', 'false_alarm'] as const;
export const NOTIFICATION_STATUS_VALUES = [
  'scheduled',
  'sent',
  'delivered',
  'opened',
  'failed',
  'skipped',
  'cancelled',
] as const;
export const NOTICE_TYPE_VALUES = [
  'battery_low',
  'off_wrist',
  'device_offline',
  'device_online',
  'firmware_updated',
  'firmware_rollback',
] as const;
export const RELEASE_STATUS_VALUES = ['draft', 'published', 'retired'] as const;
export const OTA_STATUS_VALUES = [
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
export const ALERT_EVENT_TYPE_VALUES = [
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

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

// ---------------------------------------------------------------------------
// Pessoas e acesso
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ROLE_VALUES }).notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
    lastLoginAt: tstz('last_login_at'),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    check('users_role_ck', sql`${t.role} in (${inList(ROLE_VALUES)})`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 (hex) do token guardado no cookie. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: tstz('created_at').notNull(),
    expiresAt: tstz('expires_at').notNull(),
    lastSeenAt: tstz('last_seen_at').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const elders = pgTable(
  'elders',
  {
    id: id(),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    pronoun: text('pronoun', { enum: PRONOUN_VALUES }).notNull(),
    birthDate: date('birth_date', { mode: 'string' }).notNull(),
    livingSituation: text('living_situation'),
    phone: text('phone'),
    addressLine: text('address_line'),
    district: text('district'),
    city: text('city'),
    accessNotes: text('access_notes'),
    accessNotesShort: text('access_notes_short'),
    homeWifiSsid: text('home_wifi_ssid'),
    hrNormalMin: smallint('hr_normal_min').notNull().default(60),
    hrNormalMax: smallint('hr_normal_max').notNull().default(100),
    spo2NormalMin: smallint('spo2_normal_min').notNull().default(95),
    consentAt: tstz('consent_at'),
    consentBy: text('consent_by'),
    consentNotes: text('consent_notes'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [check('elders_pronoun_ck', sql`${t.pronoun} in (${inList(PRONOUN_VALUES)})`)],
);

export const elderCaregivers = pgTable(
  'elder_caregivers',
  {
    elderId: uuid('elder_id')
      .notNull()
      .references(() => elders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.elderId, t.userId] }), index('elder_caregivers_user_idx').on(t.userId)],
);

export const contacts = pgTable(
  'contacts',
  {
    id: id(),
    elderId: uuid('elder_id')
      .notNull()
      .references(() => elders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    phone: text('phone'),
    relationship: text('relationship'),
    channels: text('channels').array().notNull().$type<Array<(typeof CHANNEL_VALUES)[number]>>(),
    delaySeconds: integer('delay_seconds').notNull().default(0),
    triggerFilter: text('trigger_filter', { enum: TRIGGER_FILTER_VALUES }).notNull().default('all'),
    /** "HH:MM" (24 h) ou nulo para 24 horas. */
    scheduleStart: text('schedule_start'),
    scheduleEnd: text('schedule_end'),
    active: boolean('active').notNull().default(true),
    position: integer('position').notNull().default(0),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('contacts_elder_idx').on(t.elderId),
    index('contacts_user_idx').on(t.userId),
    check('contacts_trigger_filter_ck', sql`${t.triggerFilter} in (${inList(TRIGGER_FILTER_VALUES)})`),
    check('contacts_delay_ck', sql`${t.delaySeconds} >= 0`),
  ],
);

// ---------------------------------------------------------------------------
// Pulseiras e telemetria
// ---------------------------------------------------------------------------

export const devices = pgTable(
  'devices',
  {
    id: id(),
    serial: text('serial').notNull(),
    label: text('label'),
    elderId: uuid('elder_id').references(() => elders.id, { onDelete: 'set null' }),
    status: text('status', { enum: DEVICE_STATUS_VALUES }).notNull().default('unassigned'),
    tokenHash: text('token_hash').notNull(),
    tokenHint: text('token_hint').notNull(),
    testMode: boolean('test_mode').notNull().default(false),
    /** Ajustes desta pulseira sobre DEFAULT_DEVICE_CONFIG (parcial). */
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    configVersion: integer('config_version').notNull().default(1),
    fwVersion: text('fw_version'),
    fwUpdatedAt: tstz('fw_updated_at'),
    batteryPct: smallint('battery_pct'),
    batteryMv: integer('battery_mv'),
    charging: boolean('charging'),
    onWrist: boolean('on_wrist'),
    onWristChangedAt: tstz('on_wrist_changed_at'),
    wifiSsid: text('wifi_ssid'),
    rssi: smallint('rssi'),
    lastSeenAt: tstz('last_seen_at'),
    lastBootAt: tstz('last_boot_at'),
    lastResetReason: text('last_reset_reason'),
    bootCount: integer('boot_count'),
    /** Quando o aviso "sem sinal" foi emitido (nulo enquanto a pulseira está conectada). */
    offlineNotifiedAt: tstz('offline_notified_at'),
    /** Quando o aviso de bateria baixa foi emitido nesta descarga (rearma ao carregar). */
    batteryLowNotifiedAt: tstz('battery_low_notified_at'),
    activatedAt: tstz('activated_at'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('devices_serial_uq').on(t.serial),
    uniqueIndex('devices_elder_uq').on(t.elderId),
    check('devices_status_ck', sql`${t.status} in (${inList(DEVICE_STATUS_VALUES)})`),
  ],
);

export const deviceHeartbeats = pgTable(
  'device_heartbeats',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    receivedAt: tstz('received_at').notNull(),
    deviceTs: tstz('device_ts'),
    batteryPct: smallint('battery_pct'),
    batteryMv: integer('battery_mv'),
    charging: boolean('charging'),
    onWrist: boolean('on_wrist'),
    rssi: smallint('rssi'),
    uptimeS: integer('uptime_s'),
    freeHeap: integer('free_heap'),
    queueLen: integer('queue_len'),
  },
  (t) => [index('device_heartbeats_device_time_idx').on(t.deviceId, t.receivedAt)],
);

/** Todos os eventos recebidos da pulseira (idempotência e histórico de boots/OTA). */
export const deviceEvents = pgTable(
  'device_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    at: tstz('at').notNull(),
    receivedAt: tstz('received_at').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    uniqueIndex('device_events_device_event_uq').on(t.deviceId, t.eventId),
    index('device_events_device_type_idx').on(t.deviceId, t.type, t.at),
  ],
);

/** Leituras de batimentos e oxigenação (dado de saúde; retenção de 90 dias — RN07). */
export const readings = pgTable(
  'readings',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    elderId: uuid('elder_id')
      .notNull()
      .references(() => elders.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    measuredAt: tstz('measured_at').notNull(),
    hr: smallint('hr'),
    spo2: smallint('spo2'),
    quality: real('quality'),
    mode: text('mode', { enum: ['routine', 'alert'] as const }).notNull().default('routine'),
  },
  (t) => [
    index('readings_elder_time_idx').on(t.elderId, t.measuredAt),
    uniqueIndex('readings_device_time_uq').on(t.deviceId, t.measuredAt),
  ],
);

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export const alerts = pgTable(
  'alerts',
  {
    id: id(),
    elderId: uuid('elder_id')
      .notNull()
      .references(() => elders.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    deviceEventId: text('device_event_id').notNull(),
    trigger: text('trigger', { enum: ALERT_TRIGGER_VALUES }).notNull(),
    status: text('status', { enum: ALERT_STATUS_VALUES }).notNull(),
    testMode: boolean('test_mode').notNull().default(false),
    triggeredAt: tstz('triggered_at').notNull(),
    windowEndedAt: tstz('window_ended_at'),
    cancelledAt: tstz('cancelled_at'),
    cancelAfterMs: integer('cancel_after_ms'),
    receivedAt: tstz('received_at').notNull(),
    displayedAt: tstz('displayed_at'),
    impactG: real('impact_g'),
    freeFallMs: integer('free_fall_ms'),
    stillS: real('still_s'),
    orientationChangeDeg: real('orientation_change_deg'),
    impactThresholdG: real('impact_threshold_g'),
    hrAtTrigger: smallint('hr_at_trigger'),
    spo2AtTrigger: smallint('spo2_at_trigger'),
    batteryPct: smallint('battery_pct'),
    fwVersion: text('fw_version'),
    firstSeenAt: tstz('first_seen_at'),
    firstSeenBy: uuid('first_seen_by').references(() => users.id, { onDelete: 'set null' }),
    ackAt: tstz('ack_at'),
    ackBy: uuid('ack_by').references(() => users.id, { onDelete: 'set null' }),
    closedAt: tstz('closed_at'),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),
    outcome: text('outcome', { enum: ALERT_OUTCOME_VALUES }),
    outcomeNote: text('outcome_note'),
    stillSince: tstz('still_since'),
    movedAt: tstz('moved_at'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('alerts_device_event_uq').on(t.deviceId, t.deviceEventId),
    index('alerts_elder_time_idx').on(t.elderId, t.triggeredAt),
    index('alerts_open_idx').on(t.status).where(sql`${t.status} = 'open'`),
    check('alerts_trigger_ck', sql`${t.trigger} in (${inList(ALERT_TRIGGER_VALUES)})`),
    check('alerts_status_ck', sql`${t.status} in (${inList(ALERT_STATUS_VALUES)})`),
  ],
);

export const alertEvents = pgTable(
  'alert_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    alertId: uuid('alert_id')
      .notNull()
      .references(() => alerts.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ALERT_EVENT_TYPE_VALUES }).notNull(),
    at: tstz('at').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index('alert_events_alert_idx').on(t.alertId, t.at)],
);

export const alertNotifications = pgTable(
  'alert_notifications',
  {
    id: id(),
    alertId: uuid('alert_id')
      .notNull()
      .references(() => alerts.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Nome do destinatário no momento do alerta. */
    contactName: text('contact_name').notNull(),
    channel: text('channel', { enum: CHANNEL_VALUES }).notNull(),
    status: text('status', { enum: NOTIFICATION_STATUS_VALUES }).notNull(),
    escalation: boolean('escalation').notNull().default(false),
    scheduledAt: tstz('scheduled_at').notNull(),
    sentAt: tstz('sent_at'),
    deliveredAt: tstz('delivered_at'),
    openedAt: tstz('opened_at'),
    error: text('error'),
    providerRef: text('provider_ref'),
  },
  (t) => [
    index('alert_notifications_alert_idx').on(t.alertId),
    index('alert_notifications_due_idx')
      .on(t.status, t.scheduledAt)
      .where(sql`${t.status} = 'scheduled'`),
    index('alert_notifications_provider_idx').on(t.providerRef),
  ],
);

// ---------------------------------------------------------------------------
// Avisos, push, firmware, auditoria
// ---------------------------------------------------------------------------

export const notices = pgTable(
  'notices',
  {
    id: id(),
    elderId: uuid('elder_id')
      .notNull()
      .references(() => elders.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    type: text('type', { enum: NOTICE_TYPE_VALUES }).notNull(),
    at: tstz('at').notNull(),
    endedAt: tstz('ended_at'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index('notices_elder_time_idx').on(t.elderId, t.at)],
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    lastSuccessAt: tstz('last_success_at'),
    failureCount: integer('failure_count').notNull().default(0),
  },
  (t) => [uniqueIndex('push_subscriptions_endpoint_uq').on(t.endpoint), index('push_subscriptions_user_idx').on(t.userId)],
);

export const firmwareReleases = pgTable(
  'firmware_releases',
  {
    id: id(),
    version: text('version').notNull(),
    notes: text('notes'),
    sha256: text('sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    status: text('status', { enum: RELEASE_STATUS_VALUES }).notNull().default('draft'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: tstz('created_at').notNull().defaultNow(),
    publishedAt: tstz('published_at'),
    retiredAt: tstz('retired_at'),
  },
  (t) => [uniqueIndex('firmware_releases_version_uq').on(t.version)],
);

export const firmwareBinaries = pgTable('firmware_binaries', {
  releaseId: uuid('release_id')
    .primaryKey()
    .references(() => firmwareReleases.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const otaJobs = pgTable(
  'ota_jobs',
  {
    id: id(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => firmwareReleases.id, { onDelete: 'restrict' }),
    fromVersion: text('from_version'),
    status: text('status', { enum: OTA_STATUS_VALUES }).notNull(),
    faultInjection: text('fault_injection', { enum: ['corrupt_download'] as const }),
    error: text('error'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
    offeredAt: tstz('offered_at'),
    startedAt: tstz('started_at'),
    finishedAt: tstz('finished_at'),
  },
  (t) => [
    index('ota_jobs_device_idx').on(t.deviceId, t.createdAt),
    uniqueIndex('ota_jobs_one_active_uq')
      .on(t.deviceId)
      .where(sql`${t.status} in ('pending', 'offered', 'downloading', 'installing', 'rebooting', 'postponed')`),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: tstz('at').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity'),
    entityId: text('entity_id'),
    ip: text('ip'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index('audit_logs_at_idx').on(t.at)],
);

export type UserRow = typeof users.$inferSelect;
export type ElderRow = typeof elders.$inferSelect;
export type ContactRow = typeof contacts.$inferSelect;
export type DeviceRow = typeof devices.$inferSelect;
export type AlertRow = typeof alerts.$inferSelect;
export type AlertEventRow = typeof alertEvents.$inferSelect;
export type AlertNotificationRow = typeof alertNotifications.$inferSelect;
export type NoticeRow = typeof notices.$inferSelect;
export type ReadingRow = typeof readings.$inferSelect;
export type FirmwareReleaseRow = typeof firmwareReleases.$inferSelect;
export type OtaJobRow = typeof otaJobs.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
