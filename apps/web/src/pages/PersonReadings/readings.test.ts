import { describe, expect, it } from 'vitest';
import type { PersonSummary } from '@elderwatch/shared';
import { thinTicks } from '../../components/person/TimeSeriesChart';
import { personBadge } from '../Person/PersonPage';
import { bucketText, fallMarkers, periodFromParam } from './PersonReadingsPage';

describe('batimentos por período', () => {
  it('lê o período da URL (padrão 24 horas)', () => {
    expect(periodFromParam(null)).toBe(1);
    expect(periodFromParam('7')).toBe(7);
    expect(periodFromParam('90')).toBe(90);
    expect(periodFromParam('5')).toBe(1);
  });

  it('descreve o intervalo das médias', () => {
    expect(bucketText(10)).toBe('uma média a cada 10 minutos');
    expect(bucketText(60)).toBe('uma média por hora');
    expect(bucketText(240)).toBe('uma média a cada 4 horas');
  });
});

describe('marcadores de queda', () => {
  const falls = [{ alertId: 'c72be3b2-161e-480a-b610-f842d0d16179', at: '2026-09-27T17:32:05.000Z' }];
  it('usa a hora em 24 h e o dia nos outros períodos, com link para o alerta', () => {
    expect(fallMarkers(falls, 1)).toEqual([{ t: Date.parse(falls[0]!.at), label: 'Queda, 14:32', href: `/alertas/${falls[0]!.alertId}` }]);
    expect(fallMarkers(falls, 30).map((m) => m.label)).toEqual(['Queda, 27/09']);
    expect(fallMarkers([], 90)).toEqual([]);
  });
});

describe('marcas do gráfico em telas estreitas', () => {
  const ticks = [1, 2, 3, 4, 5, 6];
  it('mantém todas quando há espaço', () => {
    expect(thinTicks(ticks, 908)).toEqual(ticks);
  });
  it('alterna quando ficam apertadas', () => {
    expect(thinTicks(ticks, 214)).toEqual([1, 3, 5]);
    expect(thinTicks(ticks, 120)).toEqual([1, 4]);
  });
});

describe('selo de estado da pessoa', () => {
  const base = {
    elder: { id: 'x', name: 'Maria Aparecida', shortName: 'Maria', initials: 'MA', pronoun: 'ela', age: 78, livingSituation: null },
    state: 'ok',
    attention: null,
    activeAlert: null,
    lastHr: null,
    lastSpo2: null,
    device: null,
  } as unknown as PersonSummary;

  it('tudo bem, atenção e alerta', () => {
    expect(personBadge(base)).toEqual({ tone: 'green', text: 'Tudo bem agora' });
    expect(personBadge({ ...base, state: 'attention', attention: { kind: 'battery_low', since: null, batteryPct: 14 } })).toEqual({
      tone: 'purple',
      text: 'Bateria em 14%',
    });
    expect(personBadge({ ...base, state: 'attention', attention: { kind: 'battery_low', since: null, batteryPct: null } }).text).toBe(
      'Bateria baixa',
    );
    expect(personBadge({ ...base, state: 'attention', attention: { kind: 'off_wrist', since: null, batteryPct: null } }).text).toBe(
      'Fora do pulso',
    );
    const alert = { id: 'a1', trigger: 'sos' } as PersonSummary['activeAlert'];
    expect(personBadge({ ...base, state: 'alert', activeAlert: alert })).toEqual({ tone: 'orange', text: 'Pediu ajuda', href: '/alertas/a1' });
  });
});
