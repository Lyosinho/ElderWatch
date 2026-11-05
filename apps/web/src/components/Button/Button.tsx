/**
 * Botões do painel.
 * - `secondary` (padrão): branco com borda, como "Adicionar" e "Baixar relatório em PDF".
 * - `primary`: escuro (#3a4346), para a ação principal de formulários.
 * - `danger`: branco com texto laranja escuro (ações destrutivas).
 * - `ghost`: sem borda.
 * - `heroWhite` / `heroOutline` / `heroDark`: botões sobre o fundo laranja do alerta
 *   ("Ligar para Maria", "Ligar para o SAMU, 192", "Estou a caminho").
 * Use `href` para links (inclusive `tel:`).
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cx } from '../../lib/cx';
import styles from './Button.module.css';

export type ButtonVariant = 'secondary' | 'primary' | 'danger' | 'ghost' | 'heroWhite' | 'heroOutline' | 'heroDark';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  /** Link interno (React Router) ou externo/`tel:`. */
  href?: string;
  /** Ocupa toda a largura do contêiner. */
  block?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, href, block, loading, className, children, disabled, type, ...rest },
  ref,
) {
  const cls = cx(styles.button, styles[variant], styles[size], block && styles.block, className);
  const content = (
    <>
      {icon && <span className={styles.icon}>{icon}</span>}
      {children !== undefined && <span className={styles.label}>{children}</span>}
      {loading && <span className={styles.spinner} aria-hidden="true" />}
    </>
  );
  if (href && !disabled) {
    const external = /^(https?:|tel:|mailto:|sms:)/.test(href) || href.startsWith('/api/');
    if (external) {
      return (
        <a className={cls} href={href} onClick={rest.onClick as never} aria-label={rest['aria-label']}>
          {content}
        </a>
      );
    }
    return (
      <Link className={cls} to={href} onClick={rest.onClick as never} aria-label={rest['aria-label']}>
        {content}
      </Link>
    );
  }
  return (
    <button ref={ref} type={type ?? 'button'} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
});
