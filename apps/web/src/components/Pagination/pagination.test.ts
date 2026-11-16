import { describe, expect, it } from 'vitest';
import { pageItems } from './Pagination';

describe('páginas da paginação', () => {
  it('até 7 páginas, mostra todas', () => {
    expect(pageItems(0, 3)).toEqual([0, 1, 2]);
    expect(pageItems(4, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('acima de 7, a primeira, a última e as vizinhas da atual', () => {
    expect(pageItems(0, 12)).toEqual([0, 1, 'gap', 11]);
    expect(pageItems(5, 12)).toEqual([0, 'gap', 4, 5, 6, 'gap', 11]);
    expect(pageItems(11, 12)).toEqual([0, 'gap', 10, 11]);
  });

  it('sem reticências quando a vizinha encosta na primeira ou na última', () => {
    expect(pageItems(2, 12)).toEqual([0, 1, 2, 3, 'gap', 11]);
    expect(pageItems(9, 12)).toEqual([0, 'gap', 8, 9, 10, 11]);
  });
});
