import { describe, expect, it } from 'vitest';
import { markerLabelSides, nearestPoint } from './TimeSeriesChart';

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

describe('leitura sob o mouse', () => {
  const pts: [number, number][] = [
    [1000, 60],
    [2000, 62],
    [5000, 70],
  ];

  it('acha a leitura mais próxima do instante', () => {
    expect(nearestPoint(pts, 1400)).toEqual([1000, 60]);
    expect(nearestPoint(pts, 1600)).toEqual([2000, 62]);
    expect(nearestPoint(pts, 4000)).toEqual([5000, 70]);
  });

  it('fica na ponta fora do intervalo e não acha nada sem leituras', () => {
    expect(nearestPoint(pts, 0)).toEqual([1000, 60]);
    expect(nearestPoint(pts, 9000)).toEqual([5000, 70]);
    expect(nearestPoint([], 1000)).toBeNull();
  });
});
