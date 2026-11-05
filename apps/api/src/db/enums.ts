/**
 * Garante, em tempo de compilação, que os valores aceitos pelo banco são os mesmos do contrato
 * compartilhado. Se alguém mudar um lado sem o outro, o `tsc` falha aqui.
 */
import type {
  AlertEventType,
  AlertOutcome,
  AlertStatus,
  AlertTrigger,
  Channel,
  DeviceStatus,
  NoticeType,
  NotificationStatus,
  OtaJobStatus,
  Pronoun,
  ReleaseStatus,
  Role,
  TriggerFilter,
} from '@elderwatch/shared';
import type {
  ALERT_EVENT_TYPE_VALUES,
  ALERT_OUTCOME_VALUES,
  ALERT_STATUS_VALUES,
  ALERT_TRIGGER_VALUES,
  CHANNEL_VALUES,
  DEVICE_STATUS_VALUES,
  NOTICE_TYPE_VALUES,
  NOTIFICATION_STATUS_VALUES,
  OTA_STATUS_VALUES,
  PRONOUN_VALUES,
  RELEASE_STATUS_VALUES,
  ROLE_VALUES,
  TRIGGER_FILTER_VALUES,
} from './schema.js';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type EnumChecks = [
  Assert<Same<(typeof ROLE_VALUES)[number], Role>>,
  Assert<Same<(typeof PRONOUN_VALUES)[number], Pronoun>>,
  Assert<Same<(typeof CHANNEL_VALUES)[number], Channel>>,
  Assert<Same<(typeof TRIGGER_FILTER_VALUES)[number], TriggerFilter>>,
  Assert<Same<(typeof DEVICE_STATUS_VALUES)[number], DeviceStatus>>,
  Assert<Same<(typeof ALERT_TRIGGER_VALUES)[number], AlertTrigger>>,
  Assert<Same<(typeof ALERT_STATUS_VALUES)[number], AlertStatus>>,
  Assert<Same<(typeof ALERT_OUTCOME_VALUES)[number], AlertOutcome>>,
  Assert<Same<(typeof NOTIFICATION_STATUS_VALUES)[number], NotificationStatus>>,
  Assert<Same<(typeof NOTICE_TYPE_VALUES)[number], NoticeType>>,
  Assert<Same<(typeof RELEASE_STATUS_VALUES)[number], ReleaseStatus>>,
  Assert<Same<(typeof OTA_STATUS_VALUES)[number], OtaJobStatus>>,
  Assert<Same<(typeof ALERT_EVENT_TYPE_VALUES)[number], AlertEventType>>,
];
