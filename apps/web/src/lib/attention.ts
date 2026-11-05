/**
 * Sinais de atenção na aba do navegador quando há alerta aberto: o título alterna com a
 * frase do alerta e o ícone da aba fica laranja. Tudo volta ao normal quando o alerta acaba.
 */
import { useEffect } from 'react';

const BASE_TITLE = 'ElderWatch';

function setFavicon(href: string): void {
  const link = document.getElementById('ew-favicon') as HTMLLinkElement | null;
  if (link && !link.href.endsWith(href)) link.href = href;
}

/** `alertText` = ex. "Maria Aparecida pode ter caído" (ou null sem alerta). */
export function useTabAttention(alertText: string | null, pageTitle?: string): void {
  useEffect(() => {
    const normal = pageTitle ? `${pageTitle} · ${BASE_TITLE}` : BASE_TITLE;
    if (!alertText) {
      document.title = normal;
      setFavicon('/favicon.svg');
      return;
    }
    setFavicon('/favicon-alert.svg');
    let flip = false;
    document.title = `(!) ${alertText}`;
    const id = window.setInterval(() => {
      flip = !flip;
      document.title = flip ? normal : `(!) ${alertText}`;
    }, 1200);
    return () => {
      window.clearInterval(id);
      document.title = normal;
      setFavicon('/favicon.svg');
    };
  }, [alertText, pageTitle]);
}
