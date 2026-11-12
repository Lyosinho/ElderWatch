/**
 * Avisos rápidos ("Alerta encerrado", "Contato salvo"). `useToast().show(texto)`.
 * Anunciados por leitores de tela (role=status) e somem sozinhos em 4 s.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Toast.module.css';

type ToastTone = 'neutral' | 'success' | 'error';

interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  leaving?: boolean;
}

/** Duração da saída (Toast.module.css): o aviso desce e some por onde entrou. */
const EXIT_MS = 140;

interface ToastApi {
  show: (text: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi>({ show: () => undefined });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const show = useCallback((text: string, tone: ToastTone = 'neutral') => {
    const id = ++seq.current;
    setItems((cur) => [...cur.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setItems((cur) => cur.map((t) => (t.id === id ? { ...t, leaving: true } : t))), 4000);
    window.setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), 4000 + EXIT_MS);
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.region} role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx(styles.toast, styles[t.tone], t.leaving && styles.leaving)}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
