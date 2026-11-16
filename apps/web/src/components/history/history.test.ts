import { describe, expect, it } from 'vitest';
import type { AlertSummary } from '@elderwatch/shared';
import { endedText, outcomeLine, responderText, responseBarPct } from './alertText';
import { cellGroups, dayWindow } from './DayGrid';
import { dayGridTitle, historySummary } from './summary';

const ana = { id: '7a1c3e52-3f4b-4c6e-9a1d-2b5f8e9c0a11', name: 'Ana Souza', initials: 'AS' };
const pedro = { id: '8b2d4f63-4a5c-4d7f-8b2e-3c6a9f0d1b22', name: 'Pedro Souza', initials: 'PS' };

function alert(over: Partial<AlertSummary>): AlertSummary {
  return {
    id: 'a1e1c2d3-b4a5-4c6d-8e7f-90a1b2c3d4e1',
    elder: { id: '1f0e2d3c-4b5a-4968-8776-655443322111', name: 'Maria Aparecida', shortName: 'Maria', initials: 'MA', pronoun: 'ela' },
    deviceId: null,
    trigger: 'fall',
    status: 'closed',
    testMode: false,
    triggeredAt: '2026-09-27T17:32:05.000Z',
    sentAt: '2026-09-27T17:32:20.000Z',
    receivedAt: '2026-09-27T17:32:21.000Z',
    cancelledAt: null,
    cancelAfterMs: null,
    impactG: 3.8,
    firstSeen: { by: ana, at: '2026-09-27T17:32:40.000Z' },
    ack: null,
    closed: { by: ana, at: '2026-09-27T17:51:00.000Z', outcome: 'helped', note: null },
    responseMs: 20_000,
    ...over,
  };
}

describe('textos do alerta', () => {
  it('monta a linha de desfecho como no slide 7', () => {
    expect(outcomeLine(alert({}))).toBe('Recebeu ajuda (Ana, 20 s)');
    expect(outcomeLine(alert({ status: 'cancelled', closed: null, firstSeen: null, responseMs: null, cancelAfterMs: 9000 }))).toBe(
      'Cancelado na pulseira em 9 s',
    );
    expect(outcomeLine(alert({ trigger: 'sos', firstSeen: { by: pedro, at: '' }, responseMs: 94_000 }))).toBe(
      'Recebeu ajuda (Pedro, 1 min 34 s)',
    );
  });

  it('descreve alertas ainda abertos', () => {
    expect(outcomeLine(alert({ status: 'open', closed: null, ack: { by: ana, at: '' } }))).toBe('Em aberto (Ana está a caminho)');
    expect(outcomeLine(alert({ status: 'open', closed: null, firstSeen: null, responseMs: null }))).toBe('Em aberto');
    expect(endedText(alert({ status: 'open', closed: null }))).toBe('Em aberto');
  });

  it('preenche as colunas do histórico', () => {
    expect(endedText(alert({ closed: { by: ana, at: '', outcome: 'false_alarm', note: null } }))).toBe('Alarme falso');
    expect(endedText(alert({ status: 'cancelled', cancelAfterMs: 4000 }))).toBe('Cancelado na pulseira em 4 s');
    expect(responderText(alert({}))).toBe('Ana Souza');
    expect(responderText(alert({ status: 'cancelled' }))).toBe('Ninguém foi avisado');
  });

  it('escala a barra de tempo de resposta (cheia em 2 min)', () => {
    expect(responseBarPct(20_000)).toBeCloseTo(16.67, 1);
    expect(responseBarPct(94_000)).toBeCloseTo(78.33, 1);
    expect(responseBarPct(300_000)).toBe(100);
    expect(responseBarPct(-5)).toBe(0);
  });
});

describe('resumo do histórico', () => {
  const base = { period: '2026-09' };
  it('reproduz a frase do slide 8', () => {
    expect(historySummary({ ...base, summary: { total: 7, cancelled: 3, responded: 4, medianResponseMs: 38_000 } })).toBe(
      'Setembro teve 7 alertas. Em 3, a própria pessoa cancelou na pulseira. Os outros 4 foram respondidos em 38 s, na mediana.',
    );
  });

  it('trata mês sem alertas, um alerta e todos cancelados', () => {
    expect(historySummary({ ...base, summary: { total: 0, cancelled: 0, responded: 0, medianResponseMs: null } })).toBe(
      'Setembro não teve alertas.',
    );
    expect(historySummary({ ...base, summary: { total: 1, cancelled: 0, responded: 1, medianResponseMs: 20_000 } })).toBe(
      'Setembro teve 1 alerta. Ele foi respondido em 20 s.',
    );
    expect(historySummary({ ...base, summary: { total: 1, cancelled: 1, responded: 0, medianResponseMs: null } })).toBe(
      'Setembro teve 1 alerta. A própria pessoa cancelou na pulseira.',
    );
    expect(historySummary({ ...base, summary: { total: 3, cancelled: 3, responded: 0, medianResponseMs: null } })).toBe(
      'Setembro teve 3 alertas. Em todos, a própria pessoa cancelou na pulseira.',
    );
  });

  it('trata quem ainda não respondeu e o período de 7 dias', () => {
    expect(historySummary({ ...base, summary: { total: 4, cancelled: 0, responded: 4, medianResponseMs: 30_000 } })).toBe(
      'Setembro teve 4 alertas. Todos foram respondidos em 30 s, na mediana.',
    );
    expect(historySummary({ ...base, summary: { total: 2, cancelled: 1, responded: 1, medianResponseMs: 41_000 } })).toBe(
      'Setembro teve 2 alertas. Em 1, a própria pessoa cancelou na pulseira. O outro foi respondido em 41 s.',
    );
    expect(historySummary({ ...base, summary: { total: 3, cancelled: 0, responded: 1, medianResponseMs: 50_000 } })).toBe(
      'Setembro teve 3 alertas. Dos 3 que chegaram a alguém, 1 foi respondido em 50 s.',
    );
    expect(historySummary({ ...base, summary: { total: 2, cancelled: 0, responded: 0, medianResponseMs: null } })).toBe(
      'Setembro teve 2 alertas. Ninguém abriu os 2 que chegaram.',
    );
    expect(historySummary({ period: 'last7', summary: { total: 2, cancelled: 1, responded: 1, medianResponseMs: 20_000 } })).toBe(
      'Nos últimos 7 dias, houve 2 alertas. Em 1, a própria pessoa cancelou na pulseira. O outro foi respondido em 20 s.',
    );
    expect(historySummary({ period: 'last7', summary: { total: 0, cancelled: 0, responded: 0, medianResponseMs: null } })).toBe(
      'Nenhum alerta nos últimos 7 dias.',
    );
  });

  it('dá título ao gráfico dia a dia', () => {
    expect(dayGridTitle('2026-09')).toBe('Setembro, dia a dia');
    expect(dayGridTitle('last7')).toBe('Últimos 7 dias, dia a dia');
  });
});

describe('dia a dia', () => {
  it('dia com alertas que chegaram e cancelados mostra as duas bolinhas, cada uma com os seus', () => {
    const groups = cellGroups([
      alert({ id: 'x1', status: 'closed' }),
      alert({ id: 'x2', status: 'cancelled' }),
      alert({ id: 'x3', status: 'cancelled' }),
    ]);
    expect(groups.map((g) => [g.reached, g.alerts.map((a) => a.id)])).toEqual([
      [true, ['x1']],
      [false, ['x2', 'x3']],
    ]);
  });

  it('dia só com cancelados mostra só o anel', () => {
    expect(cellGroups([alert({ id: 'x2', status: 'cancelled' })]).map((g) => g.reached)).toEqual([false]);
  });
});

describe('dia a dia no celular (no máximo 7 dias)', () => {
  it('termina hoje e não navega para o futuro', () => {
    expect(dayWindow(30, 14, 14, 7)).toEqual({ start: 8, end: 14, canPrev: true, canNext: false });
    expect(dayWindow(30, 14, 21, 7)).toEqual({ start: 8, end: 14, canPrev: true, canNext: false });
    expect(dayWindow(30, 14, 7, 7)).toEqual({ start: 1, end: 7, canPrev: true, canNext: true });
    expect(dayWindow(30, 14, 0, 7)).toEqual({ start: 0, end: 6, canPrev: false, canNext: true });
  });

  it('mês passado termina no último dia; sem limite, o mês inteiro', () => {
    expect(dayWindow(30, 29, 29, 7)).toEqual({ start: 23, end: 29, canPrev: true, canNext: false });
    expect(dayWindow(30, 29, 29, 30)).toEqual({ start: 0, end: 29, canPrev: false, canNext: false });
    expect(dayWindow(7, 6, 6, 7)).toEqual({ start: 0, end: 6, canPrev: false, canNext: false });
  });

  it('no começo do mês mostra a primeira semana, mesmo com dias no futuro', () => {
    expect(dayWindow(30, 2, 2, 7)).toEqual({ start: 0, end: 6, canPrev: false, canNext: false });
  });
});
