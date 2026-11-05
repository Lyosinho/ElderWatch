/**
 * Card branco (raio 20 px, sem borda nem sombra, preenchimento lateral 28 px).
 * `CardHeader` alinha título à esquerda e metadado/ação à direita.
 */
import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Card.module.css';

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'div' | 'article';
  /** Remove o preenchimento interno (para tabelas que ocupam toda a largura). */
  flush?: boolean;
}

export function Card({ as: Tag = 'section', flush, className, children, ...rest }: CardProps) {
  return (
    <Tag className={cx(styles.card, flush && styles.flush, className)} {...rest}>
      {children}
    </Tag>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  /** Texto cinza à direita ("3 registros", "Pulseiras sincronizadas há poucos segundos"). */
  meta?: ReactNode;
  /** Ação à direita (ex.: botão "Adicionar"). */
  action?: ReactNode;
  /** id do título, para `aria-labelledby` do card. */
  titleId?: string;
  className?: string;
}

export function CardHeader({ title, meta, action, titleId, className }: CardHeaderProps) {
  return (
    <header className={cx(styles.header, className)}>
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      {meta !== undefined && <p className={styles.meta}>{meta}</p>}
      {action}
    </header>
  );
}
