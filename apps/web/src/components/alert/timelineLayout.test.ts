import { describe, expect, it } from 'vitest';
import { layoutTimeline, layoutTopLabels, timeToX, type LayoutOptions } from './timelineLayout';

const T0 = Date.parse('2026-09-27T17:32:05Z'); // queda 14:32:05
const s = (sec: number) => T0 + sec * 1000;

// Geometria do slide 5: pontos de x=427 a 1293, rótulos dentro do card (352–1368).
const OPTS: LayoutOptions = {
  start: s(0),
  end: s(75),
  left: 427,
  right: 1293,
  boundLeft: 352,
  boundRight: 1368,
  labelWidth: 130,
  compactWidth: 64,
  gap: 10,
};

describe('layoutTimeline', () => {
  it('reproduz as posições do slide 5 (queda, envio, abertura, próximo aviso)', () => {
    const placed = layoutTimeline(
      [
        { id: 'fall', at: s(0), priority: 0 },
        { id: 'sent', at: s(15), priority: 2 },
        { id: 'opened', at: s(35), priority: 4 },
        { id: 'next', at: s(75), priority: 1 },
      ],
      OPTS,
    );
    expect(placed.map((p) => Math.round(p.x))).toEqual([427, 600, 831, 1293]);
    expect(placed.every((p) => p.labelX === p.x && !p.compact)).toBe(true);
    expect(Math.round(timeToX(s(57), OPTS))).toBe(1085); // "Agora, 14:33:02"
  });

  it('empurra rótulos de eventos próximos sem sobrepor', () => {
    const placed = layoutTimeline(
      [
        { id: 'fall', at: s(0), priority: 0 },
        { id: 'sent', at: s(15), priority: 2 },
        { id: 'opened', at: s(20), priority: 4 },
        { id: 'next', at: s(75), priority: 1 },
      ],
      OPTS,
    );
    for (let i = 1; i < placed.length; i++) {
      const prev = placed[i - 1]!;
      const cur = placed[i]!;
      const wPrev = prev.compact ? 64 : 130;
      const wCur = cur.compact ? 64 : 130;
      expect(cur.labelX - wCur / 2).toBeGreaterThanOrEqual(prev.labelX + wPrev / 2 + 10 - 0.01);
    }
    // a abertura (menos importante) perde a descrição antes do envio
    expect(placed.find((p) => p.id === 'sent')!.compact).toBe(false);
  });

  it('compacta primeiro os eventos de menor prioridade quando tudo se aglomera', () => {
    const placed = layoutTimeline(
      [
        { id: 'fall', at: s(0), priority: 0 },
        { id: 'sent', at: s(15), priority: 2 },
        { id: 'opened', at: s(16), priority: 4 },
        { id: 'called', at: s(17), priority: 5 },
        { id: 'way', at: s(18), priority: 3 },
      ],
      { ...OPTS, end: s(20) },
    );
    expect(placed.find((p) => p.id === 'fall')!.compact).toBe(false);
    const compacted = placed.filter((p) => p.compact).map((p) => p.id);
    expect(compacted).toContain('called');
    expect(compacted).toContain('opened');
    for (const p of placed) {
      const w = p.compact ? 64 : 130;
      expect(p.labelX - w / 2).toBeGreaterThanOrEqual(352 - 0.01);
      expect(p.labelX + w / 2).toBeLessThanOrEqual(1368 + 0.01);
    }
  });

  it('não quebra com um único evento ou eixo vazio', () => {
    const placed = layoutTimeline([{ id: 'fall', at: s(0), priority: 0 }], { ...OPTS, end: s(0) });
    expect(placed[0]!.x).toBe(427);
    expect(placed[0]!.compact).toBe(false);
  });
});

describe('layoutTopLabels', () => {
  it('mantém "Agora" centralizado quando não colide (slide 5)', () => {
    expect(layoutTopLabels(427, 137, 1085, 101, 1368).nowLabelX).toBe(1085);
  });
  it('desloca "Agora" para a direita da janela quando colide', () => {
    const { nowLabelX } = layoutTopLabels(427, 137, 600, 101, 1368);
    expect(nowLabelX - 101 / 2).toBeGreaterThanOrEqual(427 + 137 + 12);
  });
  it('não passa da borda direita', () => {
    expect(layoutTopLabels(427, 137, 1360, 101, 1368).nowLabelX).toBe(1368 - 50.5);
  });
});
