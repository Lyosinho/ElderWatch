import { describe, expect, it } from 'vitest';
import { markerLabelSides } from './TimeSeriesChart';

const PLOT: [number, number] = [56, 800];

describe('rótulos dos marcadores de queda', () => {
  it('ficam à esquerda do marcador, como no slide 7', () => {
    expect(markerLabelSides([300], PLOT)).toEqual(['left']);
  });

  it('duas quedas próximas: o rótulo da segunda vai para a direita', () => {
    expect(markerLabelSides([300, 325], PLOT)).toEqual(['left', 'right']);
  });

  it('sem espaço dos dois lados, o marcador fica só com a linha e o ponto', () => {
    expect(markerLabelSides([300, 325, 350], PLOT)).toEqual(['left', null, 'right']);
  });

  it('perto da borda esquerda, o rótulo vai para a direita', () => {
    expect(markerLabelSides([70], PLOT)).toEqual(['right']);
  });

  it('o rótulo não passa do último ponto do gráfico', () => {
    expect(markerLabelSides([300, 325], [56, 400])).toEqual(['left', null]);
  });

  it('quedas afastadas mantêm os dois rótulos à esquerda', () => {
    expect(markerLabelSides([300, 500], PLOT)).toEqual(['left', 'left']);
  });
});
