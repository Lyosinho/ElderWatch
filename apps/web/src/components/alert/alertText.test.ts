import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AlertDetail } from '@elderwatch/shared';
import {
  compactHeroText,
  heroText,
  horizontalEntries,
  hrMetric,
  impactMetric,
  keepNumbersTogether,
  mobileText,
  notifiedRows,
  notifiedSentence,
  ringProgress,
  settledText,
  settledTitle,
  sinceSentMs,
  spo2Metric,
  stillMetric,
  verticalEntries,
  windowLabel,
} from './alertText';
import { articleFor, joinPt, shortName, withArticle } from './people';

const FIX = path.resolve(__dirname, '..', '..', '..', 'e2e', 'fixtures');
const ANA = '7a1c3e52-3f4b-4c6e-9a1d-2b5f8e9c0a11';

function detailFrom(file: string): { d: AlertDetail; now: number } {
  const fx = JSON.parse(fs.readFileSync(path.join(FIX, file), 'utf8')) as { time: string; routes: Record<string, unknown> };
  const key = Object.keys(fx.routes).find((k) => /^GET \/api\/alerts\/[0-9a-f-]{36}$/.test(k))!;
  return { d: fx.routes[key] as AlertDetail, now: Date.parse(fx.time) };
}

describe('nomes de contatos', () => {
  it('infere artigos pelo título ou pelo primeiro nome', () => {
    expect(withArticle('Pedro Souza')).toBe('o Pedro');
    expect(withArticle('Dra. Lúcia Mendes')).toBe('a Dra. Lúcia');
    expect(withArticle('Ana Souza')).toBe('a Ana');
    expect(articleFor('Beatriz Lima')).toBe('a');
    expect(articleFor('Seu João')).toBe('o');
    expect(shortName('Dra. Lúcia Mendes')).toBe('Dra. Lúcia');
    expect(joinPt(['o Pedro', 'a Ana', 'a Dra. Lúcia'])).toBe('o Pedro, a Ana e a Dra. Lúcia');
  });
});

describe('slide 5 — visão geral às 14:33:02', () => {
  const { d, now } = detailFrom('slide-05-alert-overview.json');
  const ctx = { now, meId: ANA };

  it('texto do herói (quem recebe o alerta já sabe que ela não cancelou)', () => {
    expect(heroText(d, ctx)).toBe(
      'A pulseira sentiu um impacto forte às 14:32:05 e ela não se mexeu desde então. Se ninguém responder até 14:33:20, avisamos o Pedro.',
    );
  });

  it('anel: há 0:42 e 70% do caminho até avisar o Pedro', () => {
    expect(sinceSentMs(d, now)).toBe(42_000);
    expect(ringProgress(d, now)).toBeCloseTo(0.7, 5);
  });

  it('métricas de "Maria agora"', () => {
    expect(hrMetric(d)).toEqual({ parts: [{ value: '118', unit: 'bpm' }], sub: 'Antes da queda, 75', highlight: true });
    expect(spo2Metric(d)).toEqual({ parts: [{ value: '95', unit: '%' }], sub: 'Normal para ela', highlight: false });
    expect(stillMetric(d, ctx, 'takeover')).toEqual({ parts: [{ value: '57', unit: 's' }], sub: 'Desde a queda', highlight: false });
  });

  it('leitura de antes da queda não aparece como "agora" (pulseira fora do pulso)', () => {
    const at = new Date(Date.parse(d.triggeredAt) - 12 * 60_000).toISOString();
    const old = { ...d, measurements: { ...d.measurements, latestHr: { bpm: 60, at }, latestSpo2: { pct: 99, at } } };
    expect(hrMetric(old)).toEqual({ parts: [{ value: '—', unit: 'bpm' }], sub: 'Antes da queda, 75', highlight: false });
    expect(spo2Metric(old)).toEqual({ parts: [{ value: '—', unit: '%' }], sub: 'Sem leitura desde a queda', highlight: false });
  });

  it('linha do tempo horizontal', () => {
    expect(horizontalEntries(d, ctx).map((e) => [e.dot, e.title])).toEqual([
      ['orange', 'Queda, impacto de 3,8 g'],
      ['dark', 'Alerta enviado'],
      ['dark', 'Você abriu o alerta'],
      ['dashed', 'Sem resposta, avisamos o Pedro'],
    ]);
    expect(windowLabel(d)).toBe('15 s para ela cancelar');
  });

  it('quem foi avisado', () => {
    expect(notifiedRows(d, ctx).map((r) => [r.label, r.status, r.icon])).toEqual([
      ['Você, no painel e no celular', 'abriu às 14:32:40', 'check'],
      ['Pedro Souza, se ninguém responder', 'às 14:33:20', 'clock'],
    ]);
  });

  it('texto da tela de socorro no celular', () => {
    expect(mobileText(d, ctx)).toBe('Impacto forte às 14:32:05 e nenhum movimento desde então.');
  });
});

describe('slide 6 — detalhe às 14:34:10', () => {
  const { d, now } = detailFrom('slide-06-alert-detail.json');
  const ctx = { now, meId: ANA };

  it('herói compacto igual ao slide', () => {
    expect(compactHeroText(d, ctx)).toBe(
      'Alerta aberto há 2 min 05 s. Você avisou às 14:33:05 que está a caminho, então o Pedro não foi chamado.',
    );
  });

  it('métricas de "O que a pulseira mediu"', () => {
    expect(impactMetric(d)).toEqual({ parts: [{ value: '3,8', unit: 'g' }], sub: 'Limite de queda: 2,5 g', highlight: false });
    expect(stillMetric(d, ctx, 'detail')).toEqual({
      parts: [{ value: '2', unit: 'min' }, { value: '05', unit: 's' }],
      sub: 'Desde 14:32:05',
      highlight: false,
    });
    expect(hrMetric(d).parts[0]!.value).toBe('116');
  });

  it('linha do tempo vertical', () => {
    expect(verticalEntries(d, ctx).map((e) => [e.title, e.desc ?? null])).toEqual([
      ['Queda detectada', 'Impacto de 3,8 g.'],
      ['Alerta enviado', 'Avisamos você.'],
      ['Você abriu o alerta', null],
      ['Você está a caminho', null],
      ['Agora', 'A Maria continua sem se mexer.'],
    ]);
    // o SMS está fora do painel por enquanto (D24): o aviso por SMS da fixture não aparece
    expect(notifiedSentence(d, ctx)).toBe('Avisamos você.');
  });

  it('o anel fica completo depois do "Estou a caminho"', () => {
    expect(ringProgress(d, now)).toBe(1);
  });
});

describe('estados derivados', () => {
  it('SOS do José com pronome masculino', () => {
    const { d, now } = detailFrom('alert-detail-sos.json');
    const ctx = { now, meId: ANA };
    expect(heroText(d, ctx)).toBe(
      'Ele apertou o botão SOS às 19:47:30. Se ninguém responder até 19:48:45, avisamos o Pedro.',
    );
    expect(hrMetric(d).sub).toBe('Antes do pedido, 70');
    expect(verticalEntries(d, ctx)[0]!.title).toBe('Botão SOS acionado');
    expect(verticalEntries(d, ctx)[0]!.desc).toBeUndefined();
  });

  it('pessoa que voltou a se mexer', () => {
    const { d, now } = detailFrom('alert-detail-moved.json');
    const ctx = { now, meId: ANA };
    // "Sem se mexer" vira "Mexeu-se às 14:48" (TELAS.md): sem contador parado na tela
    expect(stillMetric(d, ctx, 'detail')).toEqual({ parts: [{ value: '—' }], sub: 'Mexeu-se às 14:48', highlight: false });
    expect(verticalEntries(d, ctx).at(-1)!.desc).toBe('A Maria se mexeu às 14:48.');
    expect(heroText(d, ctx)).toContain('ela voltou a se mexer às 14:48');
  });

  it('pessoa que parou de novo depois de se mexer', () => {
    const { d, now } = detailFrom('alert-detail-moved.json');
    const again: AlertDetail = { ...d, measurements: { ...d.measurements, stillSince: '2026-09-27T17:48:30.000Z' } };
    const ctx = { now, meId: ANA };
    expect(stillMetric(again, ctx, 'detail')).toEqual({ parts: [{ value: '30', unit: 's' }], sub: 'Desde 14:48:30', highlight: false });
    expect(verticalEntries(again, ctx).at(-1)!.desc).toBe('A Maria está sem se mexer desde 14:48.');
    // no mesmo minuto, os segundos evitam "às 14:48, mas está parada desde 14:48"
    expect(heroText(again, ctx)).toContain('ela voltou a se mexer às 14:48:00, mas está parada desde 14:48:30.');
    expect(mobileText(again, ctx)).toContain('Ela voltou a se mexer às 14:48:00, mas está parada desde 14:48:30.');
  });

  it('alerta encerrado: o "sem se mexer" para de contar no encerramento', () => {
    const { d, now } = detailFrom('alert-detail-moved.json');
    const closed: AlertDetail = {
      ...d,
      measurements: { ...d.measurements, stillSince: '2026-09-27T17:48:30.000Z' },
      closed: { by: null, at: '2026-09-27T17:48:40.000Z', outcome: 'false_alarm', note: null },
    };
    expect(stillMetric(closed, { now: now + 3_600_000, meId: ANA }, 'detail').parts).toEqual([{ value: '10', unit: 's' }]);
  });

  it('ninguém respondeu: o aviso ao Pedro já saiu', () => {
    const { d, now } = detailFrom('alert-overview-escalated.json');
    const ctx = { now, meId: ANA };
    expect(heroText(d, ctx)).toContain('Ninguém respondeu a tempo, então avisamos o Pedro.');
    expect(ringProgress(d, now)).toBe(1);
    const rows = notifiedRows(d, ctx);
    expect(rows.at(-1)).toMatchObject({ label: 'Pedro Souza, no celular', status: 'enviado às 14:33:20' });
  });

  it('alerta encerrado e cancelamento na pulseira', () => {
    const closed = detailFrom('alert-detail-closed.json');
    const ctx = { now: closed.now, meId: ANA };
    expect(settledTitle(closed.d, ctx)).toBe('Maria Aparecida caiu às 14:32');
    expect(settledText(closed.d, ctx)).toBe('Encerrado por você às 14:51: recebeu ajuda.');
    const cancelled = detailFrom('alert-detail-cancelled.json');
    expect(settledTitle(cancelled.d, ctx)).toBe('José Carlos apertou o botão SOS às 10:02');
    expect(settledText(cancelled.d, ctx)).toBe('Ele cancelou na pulseira em 4 segundos. Ninguém foi chamado.');
  });

  it('depois do "Estou a caminho", o aviso cancelado aparece como "não foi chamado"', () => {
    const { d, now } = detailFrom('alert-overview-after-ack.json');
    const rows = notifiedRows(d, { now, meId: ANA });
    expect(rows.at(-1)).toMatchObject({ label: 'Pedro Souza, no celular', status: 'não foi chamado', icon: 'dash' });
  });
});

describe('quebra de linha nos endereços', () => {
  it('mantém o número junto da palavra anterior (slide 6 quebra "casa 418" inteiro)', () => {
    expect(keepNumbersTogether('Chave reserva com a vizinha, Dona Célia, casa 418')).toBe('Chave reserva com a vizinha, Dona Célia, casa\u00a0418');
    expect(keepNumbersTogether('Rua Olegário Maciel, 412, Centro')).toBe('Rua Olegário Maciel,\u00a0412, Centro');
    expect(keepNumbersTogether('Sem números aqui')).toBe('Sem números aqui');
  });
});
