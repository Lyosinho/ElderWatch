/**
 * Confirmação de ações importantes (publicar, retirar, excluir, gerar novo token). Para ações
 * irreversíveis, `requireText` exige digitar um texto (ex.: o nome completo da pessoa).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../Button/Button';
import { FieldError, TextField } from '../Field/Field';
import { Modal } from '../Modal/Modal';
import styles from './ConfirmModal.module.css';

interface ConfirmModalProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  /** Texto que precisa ser digitado para liberar a confirmação. */
  requireText?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'primary',
  requireText,
  busy,
  error,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (open) setTyped('');
  }, [open]);
  const matches = !requireText || typed.trim().toLocaleLowerCase('pt-BR') === requireText.trim().toLocaleLowerCase('pt-BR');
  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title={title}
      description={description}
      width={480}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} disabled={!matches} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        {children}
        {requireText && (
          <TextField
            label={
              <>
                Para confirmar, digite <strong>{requireText}</strong>
              </>
            }
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            data-autofocus
          />
        )}
        {error && <FieldError>{error}</FieldError>}
      </div>
    </Modal>
  );
}
