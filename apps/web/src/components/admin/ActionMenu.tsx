/**
 * Menu de ações ("⋯"): botão secundário que abre uma lista de itens. Teclado: setas, Home/End,
 * Esc fecha e devolve o foco ao botão; clique fora fecha.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cx } from '../../lib/cx';
import { Button } from '../Button/Button';
import styles from './ActionMenu.module.css';

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** Explicação curta quando desabilitado (lida também por leitores de tela). */
  hint?: string;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  /** Texto do botão (padrão: só o ícone, com rótulo acessível). */
  label?: string;
  /** Ícone do botão (padrão: reticências). */
  icon?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function ActionMenu({ items, label, icon, ariaLabel = 'Mais ações', className }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const firstEnabled = items.findIndex((i) => !i.disabled);
    itemRefs.current[firstEnabled]?.focus();
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, items]);

  const focusAt = (i: number) => {
    const enabled = items.map((it, idx) => (it.disabled ? -1 : idx)).filter((x) => x >= 0);
    if (enabled.length === 0) return;
    const pos = enabled.indexOf(i);
    itemRefs.current[enabled[(pos + enabled.length) % enabled.length]!]?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const current = itemRefs.current.findIndex((el) => el === document.activeElement);
    const enabled = items.map((it, idx) => (it.disabled ? -1 : idx)).filter((x) => x >= 0);
    const pos = enabled.indexOf(current);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[enabled[(pos + 1) % enabled.length]!]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      itemRefs.current[enabled[(pos - 1 + enabled.length) % enabled.length]!]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusAt(enabled[0]!);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusAt(enabled[enabled.length - 1]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={cx(styles.root, className)}>
      <Button
        ref={buttonRef}
        icon={icon ?? <MoreHorizontal size={18} strokeWidth={1.75} />}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label ? undefined : ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cx(!label && styles.iconOnly)}
      >
        {label}
      </Button>
      {open && (
        <div id={menuId} role="menu" aria-label={ariaLabel} className={styles.menu} onKeyDown={onMenuKey}>
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={cx(styles.item, item.danger && styles.danger)}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              title={item.disabled ? item.hint : undefined}
              aria-description={item.disabled ? item.hint : undefined}
            >
              {item.icon && <span className={styles.icon}>{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
