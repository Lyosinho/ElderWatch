/**
 * Mostra o código de acesso de uma pulseira uma única vez (o servidor guarda só o hash) e os
 * comandos do console serial para gravá-lo na pulseira (docs/FIRMWARE.md).
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '../Button/Button';
import styles from './TokenReveal.module.css';

interface TokenRevealProps {
  token: string;
  serial: string;
  /** Endereço da API para o comando `api` (quando conhecido). */
  apiBaseUrl?: string | null;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // navegadores sem a API de área de transferência (ou sem HTTPS)
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Botão "Copiar" que vira "Copiado" por 2 s. `iconOnly` mostra só o ícone (tabelas). */
export function CopyButton({ text, label = 'Copiar', iconOnly }: { text: string; label?: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  return (
    <Button
      size="sm"
      icon={copied ? <Check size={16} strokeWidth={2} /> : <Copy size={16} strokeWidth={1.75} />}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setCopied(false), 2000);
        }
      }}
      aria-live="polite"
      aria-label={iconOnly ? (copied ? 'Copiado' : label) : undefined}
      title={iconOnly ? (copied ? 'Copiado' : label) : undefined}
      className={iconOnly ? styles.iconOnly : undefined}
    >
      {iconOnly ? undefined : copied ? 'Copiado' : label}
    </Button>
  );
}

export function TokenReveal({ token, serial, apiBaseUrl }: TokenRevealProps) {
  const commands = [apiBaseUrl ? `api ${apiBaseUrl}` : null, `token ${token}`, 'wifi <rede> <senha>', 'reboot']
    .filter(Boolean)
    .join('\n');
  return (
    <div className={styles.reveal}>
      <p className={styles.warning}>
        Copie o código de acesso agora. Por segurança, ele <strong>não aparece de novo</strong>: se perder, gere outro.
      </p>
      <div className={styles.tokenBox}>
        <code className={styles.token} aria-label={`Código de acesso da pulseira ${serial}`}>
          {token}
        </code>
        <CopyButton text={token} />
      </div>
      <div className={styles.steps}>
        <p className={styles.stepsTitle}>Gravar na pulseira {serial}</p>
        <p className={styles.stepsText}>
          Ligue a pulseira no computador pela USB-C, abra o console serial (115200) e digite:
        </p>
        <pre className={styles.console}>{commands}</pre>
        <CopyButton text={commands} label="Copiar comandos" />
      </div>
    </div>
  );
}
