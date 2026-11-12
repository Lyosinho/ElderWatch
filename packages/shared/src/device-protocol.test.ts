import { describe, expect, it } from 'vitest';
import {
  DEVICE_TOKEN_RE,
  deviceConfigSchema,
  deviceEventSchema,
  eventsRequestSchema,
  telemetryRequestSchema,
  telemetryResponseSchema,
} from './device-protocol.js';
import { DEFAULT_DEVICE_CONFIG } from './domain.js';
import { alertPushText, alertSmsText, batteryLowPushText } from './messages.js';
import { contactInputSchema } from './api.js';

describe('protocolo da pulseira (exemplos do PROTOCOLO.md)', () => {
  it('aceita a telemetria de exemplo', () => {
    const t = telemetryRequestSchema.parse({
      fw: '1.0.3',
      boot: 17,
      uptime: 3605,
      ts: 1790530200000,
      battery: { pct: 64, mv: 3871, charging: false },
      wifi: { ssid: 'Souza_Casa', rssi: -58 },
      onWrist: true,
      motion: { still: true, stillMs: 57000 },
      queue: 0,
      heap: 154320,
      cfg: 3,
      readings: [{ ts: 1790530180000, hr: 74, spo2: 97, q: 0.92, mode: 'routine' }],
    });
    expect(t.readings[0]?.hr).toBe(74);
  });

  it('rejeita frequência cardíaca fora da faixa fisiológica', () => {
    const r = telemetryRequestSchema.safeParse({
      fw: '1.0.3', boot: 1, uptime: 1, ts: 1, battery: { pct: 50, mv: 3800, charging: null },
      wifi: { ssid: 'x', rssi: -60 }, onWrist: true, queue: 0, cfg: 1,
      readings: [{ ts: 1, hr: 300, spo2: 97 }],
    });
    expect(r.success).toBe(false);
  });

  it('valida eventos de alerta, cancelamento, boot e OTA', () => {
    const alert = deviceEventSchema.parse({
      id: '5d1c9a7e0b3f4e2a8c6d1f0e9b7a3c21', type: 'alert', trigger: 'fall',
      triggeredAt: 1790530325000, windowEndedAt: 1790530340000, fw: '1.0.3', battery: 63, hr: 75, spo2: 97,
      fall: { impactG: 3.8, freeFallMs: 180, stillS: 13.5, orientationDeg: 72, thresholdG: 2.5 },
    });
    expect(alert.type).toBe('alert');
    expect(deviceEventSchema.parse({
      id: '0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f', type: 'alert_cancelled', trigger: 'sos',
      triggeredAt: 1790507520000, cancelledAt: 1790507524000, fw: '1.0.3',
    }).type).toBe('alert_cancelled');
    expect(deviceEventSchema.safeParse({ id: 'curto', type: 'boot', at: 1, fw: '1.0.3', reset: 'poweron' }).success).toBe(false);
    expect(deviceEventSchema.parse({
      id: '0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f', type: 'ota', at: 1, jobId: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77',
      status: 'failed', version: '1.0.4', error: 'sha256_mismatch',
    }).type).toBe('ota');
  });

  it('aceita lotes com itens heterogêneos para validação individual', () => {
    expect(eventsRequestSchema.parse({ events: [{ qualquer: 1 }] }).events).toHaveLength(1);
    expect(eventsRequestSchema.safeParse({ events: [] }).success).toBe(false);
  });

  it('a configuração padrão é válida e cabe na resposta da telemetria', () => {
    expect(deviceConfigSchema.parse(DEFAULT_DEVICE_CONFIG).fall.impactG).toBe(2.5);
    expect(
      telemetryResponseSchema.parse({ serverTime: 1, cfg: DEFAULT_DEVICE_CONFIG, followUp: null, ota: null }).cfg?.cancelWindowS,
    ).toBe(15);
  });

  it('reconhece o formato do token', () => {
    expect(DEVICE_TOKEN_RE.test(`ewd.EW-0001.${'a'.repeat(43)}`)).toBe(true);
    expect(DEVICE_TOKEN_RE.test(`ewd.ew-0001.${'a'.repeat(43)}`)).toBe(false);
  });
});

describe('textos de notificação', () => {
  const maria = {
    name: 'Maria Aparecida', shortName: 'Maria', pronoun: 'ela' as const, trigger: 'fall' as const,
    triggeredAt: '2026-09-27T17:32:05Z', addressLine: 'Rua Olegário Maciel, 412',
    accessNotesShort: 'Chave com a Dona Célia, casa 418',
  };
  it('push do alerta: hora e o que fazer (quem recebe já sabe que ela não cancelou)', () => {
    expect(alertPushText(maria)).toEqual({
      title: 'Maria Aparecida pode ter caído',
      body: 'Queda às 14:32:05. Toque para ver e ligar.',
    });
  });
  it('SMS autocontido', () => {
    expect(alertSmsText(maria)).toBe(
      'ElderWatch: Maria Aparecida pode ter caído às 14:32:05 e não cancelou na pulseira. Em casa: Rua Olegário Maciel, 412. Chave com a Dona Célia, casa 418.',
    );
  });
  it('push de bateria igual ao slide 9', () => {
    expect(batteryLowPushText({ shortName: 'Helena', pronoun: 'ela' }, 18, '2026-09-27T16:50:00Z')).toEqual({
      title: 'Bateria da Helena em 18%',
      body: 'Coloque a pulseira no carregador antes de ela dormir.',
    });
  });
});

describe('regras do contato', () => {
  const base = {
    name: 'Dra. Lúcia Mendes', phone: '(34) 99999-0000', relationship: 'médica', userId: null,
    channels: ['sms'] as const, delaySeconds: 0, triggerFilter: 'falls_only' as const,
    scheduleStart: null, scheduleEnd: null, active: true,
  };
  it('aceita contato só por SMS', () => {
    expect(contactInputSchema.safeParse({ ...base, channels: ['sms'] }).success).toBe(true);
  });
  it('exige telefone para SMS e conta para painel/celular', () => {
    expect(contactInputSchema.safeParse({ ...base, channels: ['sms'], phone: null }).success).toBe(false);
    expect(contactInputSchema.safeParse({ ...base, channels: ['push'] }).success).toBe(false);
  });
});
