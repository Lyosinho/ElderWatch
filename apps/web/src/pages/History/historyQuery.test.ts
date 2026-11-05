import { describe, expect, it } from 'vitest';
import { periodOptions, queryFromParams } from './HistoryPage';

const MARIA = '1f0e2d3c-4b5a-4968-8776-655443322111';

describe('filtros do histórico na URL', () => {
  it('monta a consulta na ordem período, pessoa, tipo', () => {
    const q = queryFromParams(new URLSearchParams(`tipo=fall&pessoa=${MARIA}&periodo=2026-09`));
    expect(Object.keys(q)).toEqual(['period', 'elderId', 'trigger']);
    expect(q).toEqual({ period: '2026-09', elderId: MARIA, trigger: 'fall' });
  });

  it('ignora valores inválidos', () => {
    expect(queryFromParams(new URLSearchParams('periodo=2026-13&pessoa=abc&tipo=outro'))).toEqual({});
    expect(queryFromParams(new URLSearchParams('periodo=last7'))).toEqual({ period: 'last7' });
  });

  it('oferece os últimos 7 dias e os 12 meses mais recentes', () => {
    const opts = periodOptions(Date.parse('2026-09-27T21:00:00Z'));
    expect(opts[0]).toEqual({ value: 'last7', label: 'Últimos 7 dias' });
    expect(opts[1]).toEqual({ value: '2026-09', label: 'Setembro de 2026' });
    expect(opts.at(-1)).toEqual({ value: '2025-10', label: 'Outubro de 2025' });
    expect(opts).toHaveLength(13);
  });
});
