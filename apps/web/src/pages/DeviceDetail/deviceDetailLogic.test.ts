import { describe, expect, it } from 'vitest';
import { DEFAULT_DEVICE_CONFIG, type DeviceConfig, type OtaJob } from '@elderwatch/shared';
import { estimateBatteryEmptyAt } from './batteryEstimate';
import {
  changedFromDefault,
  configToForm,
  formatConfigNumber,
  formToConfigPatch,
  parseConfigNumber,
} from './calibrationForm';
import { isOtaRunning, otaErrorText, otaResultBadge, otaView } from './otaSteps';

const CONFIG: DeviceConfig = { ...DEFAULT_DEVICE_CONFIG, version: 4, fall: { ...DEFAULT_DEVICE_CONFIG.fall } };

function job(over: Partial<OtaJob>): OtaJob {
  return {
    id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77',
    deviceId: 'd1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01',
    release: { id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d78', version: '1.0.4' },
    fromVersion: '1.0.3',
    status: 'pending',
    error: null,
    faultInjection: null,
    requestedBy: null,
    createdAt: '2026-09-27T17:00:00.000Z',
    updatedAt: '2026-09-27T17:00:00.000Z',
    finishedAt: null,
    ...over,
  };
}

describe('trilha da atualização remota', () => {
  it('pendente: pedida e aguardando a pulseira', () => {
    const v = otaView(job({ status: 'pending' }));
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(v.title).toBe('Aguardando a pulseira');
    expect(v.finished).toBe(false);
  });

  it('baixando, instalando e reiniciando avançam a trilha', () => {
    expect(otaView(job({ status: 'downloading' })).steps.map((s) => s.state)).toEqual(['done', 'done', 'current', 'todo', 'todo']);
    expect(otaView(job({ status: 'installing' })).steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(otaView(job({ status: 'rebooting' })).steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'current']);
  });

  it('confirmada: todas as etapas concluídas', () => {
    const v = otaView(job({ status: 'succeeded' }));
    expect(v.steps.every((s) => s.state === 'done')).toBe(true);
    expect(v.title).toBe('Atualizada para a versão 1.0.4');
    expect(v.tone).toBe('success');
  });

  it('download corrompido: falha na etapa Baixando, em linguagem simples', () => {
    const v = otaView(job({ status: 'failed', error: 'sha256_mismatch', faultInjection: 'corrupt_download' }));
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'failed', 'todo', 'todo']);
    expect(v.title).toBe('Arquivo descartado (teste com download corrompido)');
    expect(v.detail).toBe('O arquivo chegou corrompido e foi descartado. A pulseira continua na versão 1.0.3.');
    expect(otaResultBadge({ status: 'failed', error: 'sha256_mismatch' })).toEqual({ label: 'Descartada', tone: 'purple' });
  });

  it('reversão: falha na confirmação e volta para a versão anterior', () => {
    const v = otaView(job({ status: 'rolled_back', error: 'self_test_failed', release: { id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d79', version: '1.0.90' } }));
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'failed']);
    expect(v.detail).toBe('A versão nova não confirmou a inicialização e a pulseira voltou para a 1.0.3.');
    expect(otaResultBadge({ status: 'rolled_back', error: 'self_test_failed' })).toEqual({ label: 'Revertida', tone: 'purple' });
  });

  it('adiada por bateria ou alerta', () => {
    expect(otaView(job({ status: 'postponed', error: 'low_battery' })).detail).toContain('bateria está abaixo de 40%');
    expect(otaErrorText('alert_pending', job({}))).toBe('Adiada: há um alerta aberto. A atualização espera o alerta ser encerrado.');
    expect(isOtaRunning(job({ status: 'postponed' }))).toBe(true);
    expect(isOtaRunning(job({ status: 'failed' }))).toBe(false);
  });

  it('erro de escrita falha na etapa Instalada', () => {
    expect(otaView(job({ status: 'failed', error: 'write_failed' })).steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'done',
      'failed',
      'todo',
    ]);
  });
});

describe('formulário de calibração', () => {
  it('converte números com vírgula decimal', () => {
    expect(formatConfigNumber(2.5, 2)).toBe('2,5');
    expect(formatConfigNumber(0.15, 2)).toBe('0,15');
    expect(formatConfigNumber(1000, 0)).toBe('1000');
    expect(parseConfigNumber(' 2,5 ')).toBe(2.5);
    expect(parseConfigNumber('2.75')).toBe(2.75);
    expect(parseConfigNumber('abc')).toBeNull();
  });

  it('formulário sem mudanças não gera PATCH', () => {
    expect(formToConfigPatch(configToForm(CONFIG), CONFIG)).toEqual({ ok: true, patch: null });
  });

  it('só os campos alterados vão no PATCH', () => {
    const form = { ...configToForm(CONFIG), 'fall.impactG': '3', telemetryS: '30' };
    expect(formToConfigPatch(form, CONFIG)).toEqual({ ok: true, patch: { telemetryS: 30, fall: { impactG: 3 } } });
  });

  it('valida faixas do contrato com mensagens em português', () => {
    const form = { ...configToForm(CONFIG), 'fall.impactG': '0,5', cancelWindowS: '90' };
    const r = formToConfigPatch(form, CONFIG);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors['fall.impactG']).toBe('Use pelo menos 1,2 g.');
      expect(r.errors.cancelWindowS).toBe('Use no máximo 60 s.');
    }
  });

  it('rejeita texto e decimais em campos inteiros', () => {
    const form = { ...configToForm(CONFIG), sosHoldMs: '1,5', telemetryS: 'x' };
    const r = formToConfigPatch(form, CONFIG);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.sosHoldMs).toBe('Use um número inteiro.');
      expect(r.errors.telemetryS).toBe('Informe um número.');
    }
  });

  it('lista os limiares fora do padrão', () => {
    expect(changedFromDefault(CONFIG)).toEqual([]);
    expect(changedFromDefault({ ...CONFIG, fall: { ...CONFIG.fall, impactG: 3 }, telemetryS: 30 })).toEqual(['fall.impactG', 'telemetryS']);
  });
});

describe('estimativa da bateria', () => {
  const NOW = Date.parse('2026-09-27T19:05:00Z');
  const H = 3_600_000;

  it('extrapola a descarga das últimas horas até 0%', () => {
    // 2,25%/h, 61% agora → ~27,1 h
    const history = Array.from({ length: 37 }, (_, i): [number, number] => [NOW - (36 - i) * 600_000, 61 + ((36 - i) * 600_000 * 2.25) / H]);
    const empty = estimateBatteryEmptyAt(history, NOW)!;
    expect(Math.round((empty - NOW) / H)).toBe(27);
  });

  it('ignora o trecho antes do carregador', () => {
    const history: Array<[number, number]> = [
      [NOW - 5 * H, 30],
      [NOW - 4.5 * H, 28],
      [NOW - 4 * H, 90], // carregou
      [NOW - 3 * H, 86],
      [NOW - 2 * H, 82],
      [NOW - 1 * H, 78],
      [NOW, 74],
    ];
    expect(Math.round((estimateBatteryEmptyAt(history, NOW)! - NOW) / H)).toBe(19);
  });

  it('sem dados suficientes ou carregando: sem estimativa', () => {
    expect(estimateBatteryEmptyAt([[NOW, 50]], NOW)).toBeNull();
    expect(
      estimateBatteryEmptyAt(
        [
          [NOW - 2 * H, 40],
          [NOW - H, 60],
          [NOW, 80],
        ],
        NOW,
      ),
    ).toBeNull();
  });
});
