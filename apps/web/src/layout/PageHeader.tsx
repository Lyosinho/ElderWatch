/**
 * Cabeçalho das páginas: título de 31 px, subtítulo cinza e conteúdo opcional à direita
 * (data e relógio, botões) e à esquerda (avatar da pessoa). Posições medidas nos slides.
 */
import type { ReactNode } from 'react';
import { cx } from '../lib/cx';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Conteúdo à direita (alinhado ao topo do título). */
  aside?: ReactNode;
  /** Conteúdo à esquerda do título (ex.: avatar de 84 px). */
  leading?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, aside, leading, className }: PageHeaderProps) {
  return (
    <header className={cx(styles.header, className)}>
      {leading && <div className={styles.leading}>{leading}</div>}
      <div className={styles.text}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {aside && <div className={styles.aside}>{aside}</div>}
    </header>
  );
}
