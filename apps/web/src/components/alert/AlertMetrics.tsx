/**
 * Três medidas lado a lado separadas por divisórias ("Maria agora" no slide 5 e
 * "O que a pulseira mediu" no slide 6): rótulo com ícone, valor grande com unidade e uma
 * linha de contexto ("Antes da queda, 75"), em laranja quando chama atenção.
 */
import type { ReactNode } from 'react';
import type { MetricText } from './alertText';
import styles from './AlertMetrics.module.css';

export interface MetricItem {
  key: string;
  icon: ReactNode;
  label: string;
  metric: MetricText;
}

export function AlertMetrics({ items }: { items: MetricItem[] }) {
  return (
    <dl className={styles.metrics}>
      {items.map((m) => (
        <div key={m.key} className={styles.metric}>
          <dt className={styles.label}>
            <span className={styles.icon} aria-hidden="true">
              {m.icon}
            </span>
            {m.label}
          </dt>
          <dd className={styles.value}>
            {m.metric.parts.map((p, i) => (
              <span key={i} className={styles.part}>
                <span className={styles.number}>{p.value}</span>
                {p.unit && <span className={styles.unit}>{p.unit}</span>}
              </span>
            ))}
          </dd>
          <dd className={`${styles.sub} ${m.metric.highlight ? styles.highlight : ''}`}>{m.metric.sub}</dd>
        </div>
      ))}
    </dl>
  );
}
