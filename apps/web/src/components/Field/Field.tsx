/**
 * Campos de formulário: texto, área de texto, seleção, cartões de opção (como "Está bem /
 * Recebeu ajuda / Alarme falso"), caixa de seleção e chave liga/desliga. Todos aceitam rótulo,
 * dica e mensagem de erro, e ligam `aria-describedby`/`aria-invalid` corretamente.
 */
import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cx } from '../../lib/cx';
import styles from './Field.module.css';

interface FieldShellProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  id: string;
  children: ReactNode;
  className?: string;
}

function FieldShell({ label, hint, error, id, children, className }: FieldShellProps) {
  return (
    <div className={cx(styles.field, className)}>
      {label && (
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
      )}
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className={styles.error} role="alert">
      {children}
    </p>
  );
}

const describedBy = (id: string, hint?: ReactNode, error?: string | null) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
}

/** Campos de senha ganham o botão de mostrar/ocultar o que foi digitado. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, error, id: idProp, className, type, ...rest },
  ref,
) {
  const auto = useId();
  const id = idProp ?? auto;
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const RevealIcon = revealed ? EyeOff : Eye;
  const revealLabel = revealed ? 'Ocultar senha' : 'Mostrar senha';
  const input = (
    <input
      ref={ref}
      id={id}
      type={isPassword && revealed ? 'text' : type}
      className={cx(styles.input, isPassword && styles.withReveal, error && styles.invalid)}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, hint, error)}
      {...rest}
    />
  );
  return (
    <FieldShell label={label} hint={hint} error={error} id={id} className={className}>
      {isPassword ? (
        <span className={styles.revealWrap}>
          {input}
          <button
            type="button"
            className={styles.reveal}
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealLabel}
            aria-pressed={revealed}
            aria-controls={id}
          >
            <RevealIcon size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </span>
      ) : (
        input
      )}
    </FieldShell>
  );
});

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { label, hint, error, id: idProp, className, ...rest },
  ref,
) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell label={label} hint={hint} error={error} id={id} className={className}>
      <textarea
        ref={ref}
        id={id}
        className={cx(styles.input, styles.textarea, error && styles.invalid)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...rest}
      />
    </FieldShell>
  );
});

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, hint, error, id: idProp, className, options, ...rest },
  ref,
) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell label={label} hint={hint} error={error} id={id} className={className}>
      <span className={styles.selectWrap}>
        <select
          ref={ref}
          id={id}
          className={cx(styles.input, styles.select, error && styles.invalid)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </FieldShell>
  );
});

export interface RadioCardOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

interface RadioCardsProps<T extends string> {
  name: string;
  value: T | null;
  onChange: (value: T) => void;
  options: Array<RadioCardOption<T>>;
  /** Rótulo do grupo (leitores de tela). */
  legend?: ReactNode;
  hideLegend?: boolean;
  error?: string | null;
  columns?: number;
  className?: string;
}

/** Opções lado a lado com um círculo de seleção, como em "Encerrar o alerta" (slide 6). */
export function RadioCards<T extends string>({
  name,
  value,
  onChange,
  options,
  legend,
  hideLegend,
  error,
  columns,
  className,
}: RadioCardsProps<T>) {
  const id = useId();
  return (
    <fieldset className={cx(styles.fieldset, className)} aria-describedby={error ? `${id}-error` : undefined}>
      {legend && <legend className={cx(styles.label, hideLegend && 'sr-only')}>{legend}</legend>}
      <div
        className={cx(styles.radioCards, styles[`cols${columns ?? options.length}`])}
      >
        {options.map((o) => {
          const checked = value === o.value;
          return (
            <label key={o.value} className={cx(styles.radioCard, checked && styles.radioChecked, o.disabled && styles.radioDisabled)}>
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                className={styles.radioInput}
              />
              <span className={styles.radioDot} aria-hidden="true" />
              <span className={styles.radioText}>
                <span className={styles.radioLabel}>{o.label}</span>
                {o.description && <span className={styles.radioDescription}>{o.description}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </fieldset>
  );
}

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  description?: ReactNode;
}

export function Checkbox({ label, description, className, ...rest }: CheckboxProps) {
  return (
    <label className={cx(styles.check, rest.disabled && styles.checkDisabled, className)}>
      <input type="checkbox" className={styles.checkInput} {...rest} />
      <span className={styles.checkBox} aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none">
          <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className={styles.checkText}>
        <span>{label}</span>
        {description && <span className={styles.checkDescription}>{description}</span>}
      </span>
    </label>
  );
}

interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  description?: ReactNode;
}

export function Switch({ label, description, className, ...rest }: SwitchProps) {
  return (
    <label className={cx(styles.switch, rest.disabled && styles.checkDisabled, className)}>
      <span className={styles.checkText}>
        <span>{label}</span>
        {description && <span className={styles.checkDescription}>{description}</span>}
      </span>
      <input type="checkbox" role="switch" className={styles.switchInput} {...rest} />
      <span className={styles.switchTrack} aria-hidden="true">
        <span className={styles.switchThumb} />
      </span>
    </label>
  );
}
