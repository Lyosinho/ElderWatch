/**
 * Lista "rótulo — valor" separada por divisórias, como "Wi-Fi  Souza_Casa, sinal bom" e
 * "Versão  1.0.3, atualizada em 20/09" no card "Pulseira" da página da pessoa (slide 7).
 */
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './KeyValueList.module.css';

export interface KeyValueItem {
  label: ReactNode;
  value: ReactNode;
  /** Valor em roxo (atenção com a pulseira). */
  attention?: boolean;
}

interface KeyValueListProps {
  items: KeyValueItem[];
  /** Largura da coluna de rótulos (padrão 76,5 px, como no slide 7). */
  labelWidth?: number;
  className?: string;
}

export function KeyValueList({ items, labelWidth = 76.5, className }: KeyValueListProps) {
  return (
    <dl className={cx(styles.list, className)} style={{ ['--kv-label' as string]: `${labelWidth}px` }}>
      {items.map((it, i) => (
        <div key={i} className={styles.row}>
          <dt className={styles.label}>{it.label}</dt>
          <dd className={cx(styles.value, it.attention && styles.attention)}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
