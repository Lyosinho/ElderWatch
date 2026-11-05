import { describe, expect, it } from 'vitest';
import { formatTime } from '@elderwatch/shared';
import { dayTicks, gridValues, hourTicks, periodAxis, steppedDomain } from './chartTicks';

const NOW = Date.parse('2026-09-27T19:05:00Z'); // 16:05 em Brasília
const FIRST = Date.parse('2026-09-26T19:09:44Z'); // primeira leitura da janela

describe('marcas do eixo do tempo', () => {
  it('a cada 4 h alinhado às 02:00, como no gráfico de 24 h do slide 7', () => {
    expect(hourTicks(FIRST, NOW, 4).map((t) => formatTime(t))).toEqual(['18:00', '22:00', '02:00', '06:00', '10:00', '14:00']);
  });

  it('a cada 8 h no gráfico de oxigenação', () => {
    expect(hourTicks(FIRST, NOW, 8).map((t) => formatTime(t))).toEqual(['18:00', '02:00', '10:00']);
  });

  it('meias-noites para períodos longos, contadas a partir da mais recente', () => {
    const from = NOW - 7 * 86_400_000;
    const ticks = dayTicks(from, NOW, 1);
    expect(ticks).toHaveLength(7);
    expect(ticks.every((t) => formatTime(t) === '00:00')).toBe(true);
    expect(dayTicks(NOW - 30 * 86_400_000, NOW, 5).length).toBe(6);
  });

  it('escolhe o formato pelo período', () => {
    expect(periodAxis(NOW - 86_400_000, NOW).format(NOW)).toBe('16:05');
    expect(periodAxis(NOW - 7 * 86_400_000, NOW).format(NOW)).toBe('27/09');
  });
});

describe('domínio do eixo Y', () => {
  it('inclui a faixa normal e arredonda em degraus', () => {
    expect(steppedDomain([61, 118], [60, 100], 20)).toEqual([60, 120]);
    expect(steppedDomain([62, 120.4], [60, 100], 20)).toEqual([60, 120]);
    expect(steppedDomain([55, 131], [60, 100], 20)).toEqual([40, 140]);
    expect(steppedDomain([94.6, 97.4], [95, 100], 4, 100)).toEqual([92, 100]);
    expect(steppedDomain([98, 99], [95, 100], 4, 100)).toEqual([92, 100]);
  });

  it('lista as linhas de grade', () => {
    expect(gridValues([60, 120], 20)).toEqual([60, 80, 100, 120]);
    expect(gridValues([92, 100], 4)).toEqual([92, 96, 100]);
  });
});
