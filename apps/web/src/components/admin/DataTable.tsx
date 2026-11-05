/**
 * Tabela das telas de administração no mesmo padrão do card "Agora" (slide 4): cabeçalho cinza
 * de 13 px, linhas separadas por divisórias de 1 px e a linha inteira clicável. Abaixo de
 * 1024 px cada linha vira um cartão com rótulo e valor (no celular, tabelas viram listas).
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router';
import { cx } from '../../lib/cx';
import { COMPACT_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import styles from './DataTable.module.css';

export interface DataColumn<T> {
  key: string;
  header: ReactNode;
  /** Trilha do grid no computador (ex.: 'minmax(0, 2fr)', '120px'). */
  width: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Rótulo da célula no modo lista (celular). */
  mobileLabel?: string;
  /** Célula principal: recebe o link/botão da linha e vira o título do cartão no celular. */
  primary?: boolean;
  /** Célula com controles próprios (botões): fica acima do clique da linha. */
  interactive?: boolean;
  hideOnMobile?: boolean;
  /** No celular, rótulo em cima e valor embaixo, alinhado à esquerda (para textos longos). */
  mobileStack?: boolean;
}

interface DataTableProps<T> {
  columns: Array<DataColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  ariaLabel: string;
  /** Destino ao clicar na linha. */
  rowHref?: (row: T) => string;
  /** Ação ao clicar na linha (quando não há destino). */
  onRowClick?: (row: T) => void;
  /** Nome acessível do link/botão da linha. */
  rowLabel?: (row: T) => string;
  /** Linhas esmaecidas (ex.: itens desativados), como as canceladas no histórico. */
  muted?: (row: T) => boolean;
  /** `comfortable` = 75,5 px (com avatar de 40 px); `compact` = 56 px. */
  density?: 'comfortable' | 'compact';
  /**
   * Largura mínima (px) em que as colunas cabem sem se sobrepor; abaixo dela a tabela vira lista
   * de cartões mesmo no computador (ex.: notebook de 1280 px com a coluna de ajustes ao lado).
   */
  listBelow?: number;
  className?: string;
}

/** Verdadeiro quando o elemento é mais estreito que `min` px (acompanha redimensionamentos). */
function useNarrowerThan(ref: RefObject<HTMLElement | null>, min: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || min <= 0) {
      setNarrow(false);
      return;
    }
    const measure = () => setNarrow(el.getBoundingClientRect().width < min);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, min]);
  return narrow;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  ariaLabel,
  rowHref,
  onRowClick,
  rowLabel,
  muted,
  density = 'comfortable',
  listBelow = 0,
  className,
}: DataTableProps<T>) {
  const template: CSSProperties = { gridTemplateColumns: columns.map((c) => c.width).join(' ') };
  const clickable = !!rowHref || !!onRowClick;
  const ref = useRef<HTMLDivElement>(null);
  const compact = useMediaQuery(COMPACT_QUERY);
  const narrow = useNarrowerThan(ref, listBelow);
  return (
    <div ref={ref} role="table" aria-label={ariaLabel} className={cx(styles.table, styles[density], (compact || narrow) && styles.list, className)}>
      <div role="rowgroup">
        <div role="row" className={cx(styles.row, styles.head)} style={template}>
          {columns.map((c) => (
            <span key={c.key} role="columnheader" className={cx(c.align === 'right' && styles.right)}>
              {c.header}
            </span>
          ))}
        </div>
      </div>
      <div role="rowgroup">
        {rows.map((row) => (
          <div
            key={rowKey(row)}
            role="row"
            className={cx(styles.row, styles.body, clickable && styles.clickable, muted?.(row) && styles.muted)}
            style={template}
          >
            {columns.map((c) => {
              const content = c.cell(row);
              const label = rowLabel?.(row);
              let inner: ReactNode = content;
              if (c.primary && rowHref) {
                inner = (
                  <Link to={rowHref(row)} className={styles.rowLink} aria-label={label}>
                    {content}
                  </Link>
                );
              } else if (c.primary && onRowClick) {
                inner = (
                  <button type="button" className={styles.rowLink} onClick={() => onRowClick(row)} aria-label={label}>
                    {content}
                  </button>
                );
              }
              return (
                <span
                  key={c.key}
                  role="cell"
                  data-label={c.mobileLabel}
                  data-stack={c.mobileStack ? '' : undefined}
                  className={cx(
                    styles.cell,
                    c.primary && styles.primary,
                    c.interactive && styles.interactive,
                    c.align === 'right' && styles.right,
                    c.hideOnMobile && styles.hideOnMobile,
                  )}
                >
                  {inner}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
