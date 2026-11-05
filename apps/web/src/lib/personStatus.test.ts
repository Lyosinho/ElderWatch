import { describe, expect, it } from 'vitest';
import type { AlertSummary, PersonSummary } from '@elderwatch/shared';
import { personHref, personStatus } from './personStatus';

const NOW = Date.parse('2026-09-27T17:33:02.000Z'); // 14:33:02
const ANA = { id: '7a1c3e52-3f4b-4c6e-9a1d-2b5f8e9c0a11', name: 'Ana Souza', initials: 'AS' };
const PEDRO = { id: '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22', name: 'Pedro Souza', initials: 'PS' };

const elder = {
  id: '1f0e2d3c-4b5a-4968-8776-655443322111',
  name: 'Maria Aparecida',
  shortName: 'Maria',
  initials: 'MA',
  pronoun: 'ela' as const,
  age: 78,
  livingSituation: 'mora sozinha',
};

function person(over: Partial<PersonSummary>): PersonSummary {
  return {
    elder,
    state: 'ok',
    attention: null,
    activeAlert: null,
    lastHr: { bpm: 74, at: '2026-09-27T17:25:00.000Z' },
    lastSpo2: null,
    device: null,
    ...over,
  };
}

function alert(over: Partial<AlertSummary>): AlertSummary {
  return {
    id: '4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10',
    elder: { id: elder.id, name: elder.name, shortName: 'Maria', initials: 'MA', pronoun: 'ela' },
    deviceId: null,
    trigger: 'fall',
    status: 'open',
    testMode: false,
    triggeredAt: '2026-09-27T17:32:05.000Z',
    sentAt: '2026-09-27T17:32:20.000Z',
    receivedAt: '2026-09-27T17:32:20.400Z',
    cancelledAt: null,
    cancelAfterMs: null,
    impactG: 3.8,
    firstSeen: null,
    ack: null,
    closed: null,
    responseMs: null,
    ...over,
  };
}

const ctx = { now: NOW, meId: ANA.id };

describe('estado da pessoa na barra lateral', () => {
  it('mostra os batimentos quando está tudo bem', () => {
    expect(personStatus(person({}), ctx)).toEqual({ tone: 'ok', text: 'Tudo bem, 74 bpm' });
    expect(personStatus(person({ lastHr: null }), ctx).text).toBe('Tudo bem');
  });

  it('conta o tempo desde o envio do alerta (slide 5: "há 0:42")', () => {
    const p = person({ state: 'alert', activeAlert: alert({}) });
    expect(personStatus(p, ctx)).toEqual({ tone: 'alert', text: 'Pode ter caído, há 0:42' });
    expect(personHref(p)).toBe('/alertas/4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10');
  });

  it('diferencia SOS e quem está a caminho', () => {
    expect(personStatus(person({ state: 'alert', activeAlert: alert({ trigger: 'sos' }) }), ctx).text).toBe(
      'Pediu ajuda, há 0:42',
    );
    expect(
      personStatus(person({ state: 'alert', activeAlert: alert({ ack: { by: ANA, at: '2026-09-27T17:33:05.000Z' } }) }), ctx).text,
    ).toBe('Você está a caminho');
    expect(
      personStatus(person({ state: 'alert', activeAlert: alert({ ack: { by: PEDRO, at: '2026-09-27T17:33:05.000Z' } }) }), ctx)
        .text,
    ).toBe('Pedro está a caminho');
  });

  it('usa roxo para atenção com a pulseira', () => {
    expect(
      personStatus(person({ state: 'attention', attention: { kind: 'battery_low', since: null, batteryPct: 14 } }), ctx),
    ).toEqual({ tone: 'attention', text: 'Bateria em 14%' });
    expect(
      personStatus(
        person({ state: 'attention', attention: { kind: 'off_wrist', since: '2026-09-27T17:08:02.000Z', batteryPct: null } }),
        ctx,
      ).text,
    ).toBe('Fora do pulso há 25 min');
    expect(
      personStatus(
        person({ state: 'attention', attention: { kind: 'offline', since: '2026-09-27T17:21:02.000Z', batteryPct: null } }),
        ctx,
      ).text,
    ).toBe('Sem sinal há 12 min');
    expect(personStatus(person({ state: 'attention', attention: { kind: 'no_device', since: null, batteryPct: null } }), ctx).text).toBe(
      'Sem pulseira',
    );
  });

  it('leva à página da pessoa sem alerta', () => {
    expect(personHref(person({}))).toBe(`/pessoas/${elder.id}`);
  });
});
