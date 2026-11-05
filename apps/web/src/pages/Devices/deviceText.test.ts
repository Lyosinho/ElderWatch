import { describe, expect, it } from 'vitest';
import type { DeviceSummary, ElderRef } from '@elderwatch/shared';
import {
  batteryLabel,
  countSentence,
  devicesSubtitle,
  deviceStatusBadge,
  lastSignal,
  compareVersions,
} from './deviceText';

const NOW = Date.parse('2026-09-27T17:30:00Z'); // 14:30 em Brasília

const maria: ElderRef = { id: '1f0e2d3c-4b5a-4968-8776-655443322111', name: 'Maria Aparecida', shortName: 'Maria', initials: 'MA', pronoun: 'ela' };
const jose: ElderRef = { id: '2a1b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c22', name: 'José Carlos', shortName: 'José', initials: 'JC', pronoun: 'ele' };
const helena: ElderRef = { id: '3b2c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d33', name: 'Helena Ferreira', shortName: 'Helena', initials: 'HF', pronoun: 'ela' };

let seq = 0;
function device(over: Partial<DeviceSummary>): DeviceSummary {
  seq += 1;
  return {
    id: `d0000000-0000-4000-8000-00000000000${seq}`,
    serial: `EW-000${seq}`,
    status: 'active',
    testMode: false,
    batteryPct: 64,
    charging: false,
    onWrist: true,
    lastSeenAt: new Date(NOW - 12_000).toISOString(),
    online: true,
    wifiSsid: 'Souza_Casa',
    rssi: -58,
    fwVersion: '1.0.3',
    fwUpdatedAt: null,
    label: null,
    elder: maria,
    tokenHint: 'a1b2',
    activatedAt: null,
    createdAt: new Date(NOW - 86_400_000).toISOString(),
    activeOtaJob: null,
    ...over,
  };
}

describe('subtítulo da tela Pulseiras', () => {
  it('sem pulseiras', () => {
    expect(devicesSubtitle([], NOW, true)).toBe('Nenhuma pulseira cadastrada ainda.');
    expect(devicesSubtitle([], NOW, false)).toBe('Nenhuma pulseira vinculada às pessoas que você acompanha.');
  });

  it('tudo bem: contagem e versão', () => {
    const list = [device({ elder: maria }), device({ elder: jose }), device({ elder: helena, batteryPct: 70 })];
    expect(devicesSubtitle(list, NOW, true)).toBe('3 pulseiras ativas, todas na versão 1.0.3.');
  });

  it('prioriza o que exige atenção (TELAS.md)', () => {
    const list = [device({ elder: maria }), device({ elder: jose, batteryPct: 82 }), device({ elder: helena, batteryPct: 14 })];
    expect(devicesSubtitle(list, NOW, true)).toBe(
      'A pulseira da Helena precisa carregar. 3 pulseiras ativas, todas na versão 1.0.3.',
    );
  });

  it('pulseira sem sinal vem antes da bateria', () => {
    const list = [
      device({ elder: helena, batteryPct: 14 }),
      device({ elder: jose, online: false, lastSeenAt: new Date(NOW - 12 * 60_000).toISOString() }),
    ];
    expect(devicesSubtitle(list, NOW, true)).toBe(
      'A pulseira do José está sem sinal há 12 min. A pulseira da Helena precisa carregar.',
    );
  });

  it('muitas pulseiras com atenção', () => {
    const list = [
      device({ elder: helena, batteryPct: 14 }),
      device({ elder: jose, onWrist: false }),
      device({ elder: maria, online: false, lastSeenAt: new Date(NOW - 6 * 60_000).toISOString() }),
    ];
    expect(devicesSubtitle(list, NOW, true)).toBe('3 pulseiras precisam de atenção. A pulseira da Maria está sem sinal há 6 min.');
  });

  it('conta versões diferentes, sem vínculo e inativas', () => {
    const list = [
      device({ elder: maria, fwVersion: '1.0.4' }),
      device({ elder: jose, fwVersion: '1.0.3' }),
      device({ elder: null, status: 'unassigned', fwVersion: null, lastSeenAt: null }),
      device({ elder: helena, status: 'inactive' }),
    ];
    expect(countSentence(list)).toBe('2 pulseiras ativas, nas versões 1.0.3 e 1.0.4. 1 sem vínculo e 1 inativa.');
  });

  it('atualização em andamento aparece no resumo', () => {
    const list = [
      device({
        elder: maria,
        activeOtaJob: {
          id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77',
          deviceId: 'd0000000-0000-4000-8000-000000000001',
          release: { id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d78', version: '1.0.4' },
          fromVersion: '1.0.3',
          status: 'downloading',
          error: null,
          faultInjection: null,
          requestedBy: null,
          createdAt: new Date(NOW).toISOString(),
          updatedAt: new Date(NOW).toISOString(),
          finishedAt: null,
        },
      }),
    ];
    expect(devicesSubtitle(list, NOW, true)).toBe(
      'A pulseira da Maria está atualizando para a versão 1.0.4. 1 pulseira ativa, na versão 1.0.3.',
    );
  });
});

describe('situação, bateria e sinal', () => {
  it('selo de situação', () => {
    expect(deviceStatusBadge(device({}))).toEqual({ label: 'Ativa', tone: 'green' });
    expect(deviceStatusBadge(device({ testMode: true }))).toEqual({ label: 'Teste', tone: 'purple' });
    expect(deviceStatusBadge(device({ status: 'inactive' }))).toEqual({ label: 'Inativa', tone: 'neutral' });
    expect(deviceStatusBadge(device({ status: 'unassigned', elder: null }))).toEqual({ label: 'Sem vínculo', tone: 'neutral' });
  });

  it('rótulo da bateria como no card "Agora"', () => {
    expect(batteryLabel({ batteryPct: 64, charging: false })).toBe('Bateria');
    expect(batteryLabel({ batteryPct: 14, charging: false })).toBe('Carregar hoje');
    expect(batteryLabel({ batteryPct: 14, charging: true })).toBe('Carregando');
    expect(batteryLabel({ batteryPct: null, charging: null })).toBe('Sem leitura');
  });

  it('último sinal', () => {
    expect(lastSignal({ lastSeenAt: new Date(NOW - 12_000).toISOString(), online: true }, NOW)).toEqual({ text: 'há 12 s', attention: false });
    expect(lastSignal({ lastSeenAt: new Date(NOW - 12 * 60_000).toISOString(), online: false }, NOW)).toEqual({
      text: 'Sem sinal há 12 min',
      attention: true,
    });
    expect(lastSignal({ lastSeenAt: null, online: false }, NOW).text).toBe('Nunca se conectou');
  });

  it('ordena versões numericamente', () => {
    expect(['1.0.10', '1.0.9', '1.0.3'].sort(compareVersions)).toEqual(['1.0.3', '1.0.9', '1.0.10']);
  });
});
