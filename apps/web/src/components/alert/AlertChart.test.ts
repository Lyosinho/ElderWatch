import { describe, expect, it } from 'vitest';
import { chartWindow, timeAxis } from './AlertChart';

const TZ = 'America/Sao_Paulo';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (hm: string) => Date.parse(`2026-09-27T${hm}:00-03:00`);
const label = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const labels = (start: number, end: number, width?: number) => {
  const axis = timeAxis(start, end, width, TZ);
  return axis.ticks.map(axis.format);
};

describe('marcas do eixo do tempo', () => {
  it('nos slides, a cada 2 min a partir do início (14:25, 14:27, …)', () => {
    expect(timeAxis(at('14:25'), Date.parse('2026-09-27T14:33:02-03:00')).ticks.map(label)).toEqual(['14:25', '14:27', '14:29', '14:31', '14:33']);
  });

  it('em janelas longas, passos maiores alinhados ao relógio', () => {
    expect(timeAxis(at('14:25'), at('14:49')).ticks.map(label)).toEqual(['14:25', '14:30', '14:35', '14:40', '14:45']);
    expect(timeAxis(at('14:25'), at('16:05')).ticks.map(label)).toEqual(['14:30', '15:00', '15:30', '16:00']);
  });

  it('em tela estreita, menos marcas: a cada 5 min em vez de 2', () => {
    expect(labels(at('14:25'), at('14:35'), 210)).toEqual(['14:25', '14:30', '14:35']);
  });

  it('janela de horas: horas cheias, e a meia-noite mostra a data', () => {
    expect(labels(at('14:25'), at('14:25') + 18 * HOUR, 522)).toEqual(['15:00', '18:00', '21:00', '28/09', '03:00', '06:00']);
  });

  it('janela de dias: uma marca por dia, com a data', () => {
    expect(labels(at('14:25'), at('14:25') + 4 * DAY, 522)).toEqual(['28/09', '29/09', '30/09', '01/10']);
  });

  it('de minutos a 90 dias, até 7 marcas e a pelo menos 52 px umas das outras', () => {
    for (const width of [210, 522]) {
      for (const span of [10 * MIN, 2 * HOUR, 7 * HOUR, 30 * HOUR, 4 * DAY, 20 * DAY, 90 * DAY]) {
        const { ticks } = timeAxis(at('14:25'), at('14:25') + span, width, TZ);
        expect(ticks.length).toBeGreaterThan(0);
        expect(ticks.length).toBeLessThanOrEqual(7);
        for (let i = 1; i < ticks.length; i++) {
          expect(((ticks[i]! - ticks[i - 1]!) / span) * width).toBeGreaterThanOrEqual(52);
        }
      }
    }
  });
});

describe('janela do gráfico', () => {
  const queda = Date.parse('2026-09-27T14:32:05-03:00');

  it('alerta acontecendo: de 7 min antes da queda até agora', () => {
    expect(chartWindow(queda, queda + 3 * MIN, queda + 2.5 * MIN)).toEqual([at('14:25'), queda + 3 * MIN]);
  });

  it('pulseira parou de medir: termina 10 min depois da última leitura', () => {
    expect(chartWindow(queda, queda + 3 * DAY, queda + 40_000)).toEqual([at('14:25'), queda + 40_000 + 10 * MIN]);
  });

  it('sem nenhuma leitura: termina 10 min depois da queda', () => {
    expect(chartWindow(queda, queda + 3 * DAY, null)).toEqual([at('14:25'), queda + 10 * MIN]);
    expect(chartWindow(queda, queda + 30_000, null)).toEqual([at('14:25'), queda + 30_000]);
  });
});
