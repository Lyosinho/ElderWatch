/**
 * Selo de estado com anel ("Ativa", "Tudo bem agora", "No pulso"). Tons: verde (tudo bem),
 * roxo (atenção com a pulseira), laranja (alerta) e neutro.
 */
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { MiniRing } from '../StatusRing/StatusRing';
import styles from './Badge.module.css';

export type BadgeTone = 'green' | 'purple' | 'orange' | 'neutral';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  /** Mostra o anel à esquerda (padrão: sim). */
  ring?: boolean;
  className?: string;
}

const RING: Record<BadgeTone, string> = {
  green: 'var(--ew-green)',
  purple: 'var(--ew-purple)',
  orange: 'var(--ew-orange)',
  neutral: 'var(--ew-text-3)',
};

export function Badge({ tone = 'green', ring = true, children, className }: BadgeProps) {
  return (
    <span className={cx(styles.badge, styles[tone], !ring && styles.noRing, className)}>
      {ring && <MiniRing color={RING[tone]} />}
      <span>{children}</span>
    </span>
  );
}
