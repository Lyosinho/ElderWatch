import { describe, expect, it } from 'vitest';
import { timeTicks } from './AlertChart';

const at = (hm: string) => Date.parse(`2026-09-27T${hm}:00-03:00`);
const label = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

describe('marcas do eixo do tempo', () => {
  it('nos slides, a cada 2 min a partir do início (14:25, 14:27, …)', () => {
    expect(timeTicks(at('14:25'), Date.parse('2026-09-27T14:33:02-03:00')).map(label)).toEqual(['14:25', '14:27', '14:29', '14:31', '14:33']);
  });

  it('em janelas longas, passos maiores alinhados ao relógio', () => {
    expect(timeTicks(at('14:25'), at('14:49')).map(label)).toEqual(['14:25', '14:30', '14:35', '14:40', '14:45']);
    expect(timeTicks(at('14:25'), at('16:05')).map(label)).toEqual(['14:30', '15:00', '15:30', '16:00']);
  });
});
