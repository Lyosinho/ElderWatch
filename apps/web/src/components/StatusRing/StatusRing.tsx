/**
 * Anel de estado da pessoa (20 px): verde = tudo bem, roxo = atenção com a pulseira,
 * cinza = inativa. No alerta, anel branco com ponto central e halo (sobre fundo laranja).
 */
import type { PersonTone } from '../../lib/personStatus';
import styles from './StatusRing.module.css';

interface StatusRingProps {
  tone: PersonTone;
  size?: number;
}

const COLORS: Record<Exclude<PersonTone, 'alert'>, string> = {
  ok: 'var(--ew-green)',
  attention: 'var(--ew-purple)',
  inactive: 'var(--ew-on-dark-2)',
};

export function StatusRing({ tone, size = 20 }: StatusRingProps) {
  if (tone === 'alert') {
    return (
      <span className={styles.alert} style={{ width: size, height: size }} aria-hidden="true">
        <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8.5" stroke="#ffffff" strokeWidth="3" />
          <circle cx="10" cy="10" r="2.1" fill="#ffffff" />
        </svg>
      </span>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={styles.ring}>
      <circle cx="10" cy="10" r="8.6" stroke={COLORS[tone]} strokeWidth="2.8" />
    </svg>
  );
}

/** Anel pequeno usado dentro dos selos ("Ativa", "No pulso", "Tudo bem agora"). */
export function MiniRing({ color = 'currentColor', size = 12 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="4.55" stroke={color} strokeWidth="2.9" />
    </svg>
  );
}
