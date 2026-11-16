/** Paginação de tabela: "1–20 de 37 alertas" e as páginas (‹ 1 2 … 9 ›). */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx } from '../../lib/cx';
import styles from './Pagination.module.css';

type PageItem = number | 'gap';

/** Páginas a mostrar (a partir de 0): todas até 7; acima disso, a primeira, a última e as vizinhas da atual. */
export function pageItems(current: number, count: number): PageItem[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const pages = [...new Set([0, current - 1, current, current + 1, count - 1])]
    .filter((p) => p >= 0 && p < count)
    .sort((a, b) => a - b);
  const items: PageItem[] = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1]! > 1) items.push('gap');
    items.push(p);
  });
  return items;
}

interface PaginationProps {
  /** Página atual, a partir de 0. */
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  /** Nome dos itens no plural, como em "1–20 de 37 alertas". */
  noun: string;
  className?: string;
}

export function Pagination({ page, pageSize, total, onPage, noun, className }: PaginationProps) {
  const count = Math.ceil(total / pageSize);
  if (count <= 1) return null;
  const first = page * pageSize + 1;
  const last = Math.min(total, first + pageSize - 1);
  return (
    <nav className={cx(styles.pagination, className)} aria-label="Páginas">
      <span className={styles.range}>
        {first}–{last} de {total} {noun}
      </span>
      <span className={styles.pages}>
        <button type="button" className={styles.page} onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Página anterior">
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {pageItems(page, count).map((p, i) =>
          p === 'gap' ? (
            <span key={`gap-${i}`} className={styles.gap} aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={cx(styles.page, p === page && styles.current)}
              aria-current={p === page ? 'page' : undefined}
              aria-label={`Página ${p + 1}`}
              onClick={() => onPage(p)}
            >
              {p + 1}
            </button>
          ),
        )}
        <button
          type="button"
          className={styles.page}
          onClick={() => onPage(page + 1)}
          disabled={page === count - 1}
          aria-label="Próxima página"
        >
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </span>
    </nav>
  );
}
