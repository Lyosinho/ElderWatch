/** Barra de progresso arredondada (bateria 194×8 px; tempo de resposta no histórico). */
import { cx } from '../../lib/cx';
import styles from './ProgressBar.module.css';

interface ProgressBarProps {
  /** 0–100. */
  value: number;
  tone?: 'green' | 'purple' | 'ink' | 'orange';
  /** Largura em px (padrão: 100% do contêiner). */
  width?: number;
  height?: number;
  label?: string;
  className?: string;
}

export function ProgressBar({ value, tone = 'green', width, height = 8, label, className }: ProgressBarProps) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span
      className={cx(styles.track, styles[tone], className)}
      style={{ width: width ?? '100%', height, borderRadius: height / 2 }}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      <span className={styles.fill} style={{ width: `${pct}%`, borderRadius: height / 2 }} />
    </span>
  );
}
