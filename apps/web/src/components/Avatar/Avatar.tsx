/** Avatar de iniciais (círculo cinza-claro). Tamanhos medidos: 26, 36, 40 e 84 px. */
import { initials as toInitials } from '@elderwatch/shared';
import { cx } from '../../lib/cx';
import styles from './Avatar.module.css';

/** 28 = tabela do histórico; 60 = cabeçalho da página da pessoa (medidos nos slides 7 e 8). */
export type AvatarSize = 26 | 28 | 36 | 40 | 60 | 84;

interface AvatarProps {
  /** Nome completo (as iniciais são calculadas) ou as próprias iniciais. */
  name?: string;
  initials?: string;
  size?: AvatarSize;
  /** `dark` = avatar do usuário na barra lateral. */
  tone?: 'light' | 'dark';
  className?: string;
}

export function Avatar({ name, initials, size = 40, tone = 'light', className }: AvatarProps) {
  const text = initials ?? (name ? toInitials(name) : '');
  return (
    <span className={cx(styles.avatar, styles[`s${size}`], tone === 'dark' && styles.dark, className)} aria-hidden="true">
      {text}
    </span>
  );
}
