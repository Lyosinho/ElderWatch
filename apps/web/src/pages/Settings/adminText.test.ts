/** Textos e regras de exibição das telas de administração, login e ajustes. */
import { describe, expect, it } from 'vitest';
import type { AlertSummary, DeviceDetail, OtaJob } from '@elderwatch/shared';
import { ApiError } from '../../api/client';
import { otaShortText } from '../Devices/DevicesPage';
import { deviceSubtitle } from '../DeviceDetail/DeviceDetailPage';
import { otaBlockReason } from '../DeviceDetail/OtaCard';
import { releaseResultText } from '../Firmware/FirmwarePage';
import { loginErrorMessage, safeNext } from '../Login/LoginPage';
import { pushStatusView } from './sections/NotificationsSection';
import { visibleSections } from './SettingsPage';

const NOW = Date.parse('2026-09-27T19:05:00Z');

const job = (status: OtaJob['status']): OtaJob => ({
  id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77',
  deviceId: 'd1a2b3c4-d5e6-4f70-8a1b-2c3d4e5f6a01',
  release: { id: '0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d78', version: '1.0.4' },
  fromVersion: '1.0.3',
  status,
  error: null,
  faultInjection: null,
  requestedBy: null,
  createdAt: '2026-09-27T18:00:00.000Z',
  updatedAt: '2026-09-27T18:00:00.000Z',
  finishedAt: null,
});

describe('atualização remota: quando o envio fica bloqueado', () => {
  const device = { batteryPct: 64, fwVersion: '1.0.3', activeOtaJob: null };
  const release = { version: '1.0.4' };
  const alert = { id: 'x', status: 'open' } as unknown as AlertSummary;

  it('alerta aberto bloqueia (RN06)', () => {
    expect(otaBlockReason(device, alert, release, false)).toMatch(/^Há um alerta aberto desta pulseira/);
  });
  it('bateria abaixo de 40% bloqueia (RNF09)', () => {
    expect(otaBlockReason({ ...device, batteryPct: 35 }, null, release, false)).toMatch(/^A bateria está em 35%/);
  });
  it('atualização em andamento bloqueia', () => {
    expect(otaBlockReason({ ...device, activeOtaJob: job('downloading') }, null, release, false)).toBe(
      'Já existe uma atualização em andamento para esta pulseira.',
    );
  });
  it('mesma versão só com o teste de download corrompido', () => {
    expect(otaBlockReason(device, null, { version: '1.0.3' }, false)).toBe('A pulseira já está na versão 1.0.3.');
    expect(otaBlockReason(device, null, { version: '1.0.3' }, true)).toBeNull();
  });
  it('sem versões enviadas', () => {
    expect(otaBlockReason(device, null, null, false)).toBe('Nenhuma versão disponível. Envie uma em Versões de firmware.');
  });
  it('liberado quando tudo está certo', () => {
    expect(otaBlockReason(device, null, release, false)).toBeNull();
  });
});

describe('textos curtos', () => {
  it('versão em atualização na lista de pulseiras', () => {
    expect(otaShortText(job('pending'))).toBe('Vai para 1.0.4');
    expect(otaShortText(job('downloading'))).toBe('Baixando 1.0.4');
    expect(otaShortText(job('postponed'))).toBe('Adiada (1.0.4)');
  });

  it('resultado de uma versão de firmware', () => {
    expect(releaseResultText({ devicesOnVersion: 3, inProgress: 0, succeeded: 3, failed: 0, rolledBack: 1 })).toBe('3 atualizadas · 1 revertida');
    expect(releaseResultText({ devicesOnVersion: 0, inProgress: 1, succeeded: 0, failed: 1, rolledBack: 0 })).toBe('1 falhou · 1 em andamento');
    expect(releaseResultText({ devicesOnVersion: 0, inProgress: 0, succeeded: 0, failed: 0, rolledBack: 0 })).toBe('Ainda não instalada');
  });

  it('subtítulo do detalhe da pulseira', () => {
    const d = {
      serial: 'EW-0001',
      label: null,
      elder: { id: 'e', name: 'Maria Aparecida', shortName: 'Maria', initials: 'MA', pronoun: 'ela' },
      fwVersion: '1.0.3',
      lastSeenAt: new Date(NOW - 9_000).toISOString(),
      online: true,
    } as unknown as DeviceDetail;
    expect(deviceSubtitle(d, NOW)).toBe('Da Maria Aparecida · versão 1.0.3 · última comunicação há 9 s');
    expect(deviceSubtitle({ ...d, elder: { ...d.elder!, name: 'José Carlos', pronoun: 'ele' }, online: false, lastSeenAt: new Date(NOW - 12 * 60_000).toISOString() }, NOW)).toBe(
      'Do José Carlos · versão 1.0.3 · sem sinal há 12 min',
    );
    expect(deviceSubtitle({ ...d, elder: null, lastSeenAt: null, fwVersion: null, label: 'Reserva' }, NOW)).toBe(
      'EW-0001 · Sem vínculo · versão desconhecida · nunca se conectou',
    );
  });
});

describe('login', () => {
  it('só volta para endereços internos', () => {
    expect(safeNext('/pulseiras')).toBe('/pulseiras');
    expect(safeNext('//exemplo.com')).toBe('/');
    expect(safeNext('https://exemplo.com')).toBe('/');
    expect(safeNext('/entrar?next=/x')).toBe('/');
    expect(safeNext(null)).toBe('/');
    // barra invertida = outro domínio para o navegador ("/\\x.com" vira "//x.com")
    expect(safeNext('/\\exemplo.com/x')).toBe('/');
    expect(safeNext('/alertas/1\n')).toBe('/');
    expect(safeNext('/historico?periodo=2026-09')).toBe('/historico?periodo=2026-09');
  });

  it('mensagens de erro em linguagem simples', () => {
    expect(loginErrorMessage(new ApiError(401, 'invalid_credentials', 'E-mail ou senha incorretos.'))).toBe('E-mail ou senha incorretos.');
    expect(loginErrorMessage(new ApiError(0, 'network_error', 'x'))).toBe('Não foi possível falar com o servidor. Verifique a conexão e tente de novo.');
    expect(loginErrorMessage(new ApiError(502, 'http_502', 'Bad Gateway'))).toBe('O servidor está com problemas agora. Tente de novo em instantes.');
  });
});

describe('ajustes', () => {
  it('a seção de usuários é só da administração', () => {
    expect(visibleSections(false).map((s) => s.id)).toEqual(['perfil', 'notificacoes', 'pessoas', 'contatos', 'privacidade', 'sobre']);
    expect(visibleSections(true).map((s) => s.id)).toContain('usuarios');
  });

  it('situação das notificações neste aparelho', () => {
    expect(pushStatusView('on')).toMatchObject({ label: 'Ativadas', tone: 'green' });
    expect(pushStatusView('denied').label).toBe('Bloqueadas no navegador');
    // o passo a passo do iPhone fica na caixa abaixo do status
    expect(pushStatusView('needs-install').text).toBe('');
    expect(pushStatusView('server-off').text).toContain('continuam no painel');
    expect(pushStatusView('android-app')).toMatchObject({ label: 'Pelo app', tone: 'green' });
  });
});
