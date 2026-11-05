/**
 * Confirmações automáticas de um alerta aberto mostrado na tela:
 * - `displayed`: o alerta foi exibido neste painel (entrega, RN03 / DECISOES D13) — uma vez;
 * - `seen`: quem cuida está olhando a tela do alerta (primeira resposta, D04) — uma vez, só
 *   quando a aba está visível. O alarme e a aba piscando param quando os dados voltam com
 *   `firstSeen` preenchido (ver layout/session.tsx).
 * Cada confirmação é enviada no máximo uma vez por alerta nesta aba (o servidor também é idempotente).
 */
import { useEffect } from 'react';
import type { AlertSummary } from '@elderwatch/shared';
import { api } from '../../api/client';
import { useAlertDisplayed, useAlertSeen } from '../../api/hooks';

const displayedSent = new Set<string>();
const seenSent = new Set<string>();

/**
 * Confirma a exibição (RN03, latência do RNF01) de todos os alertas abertos que o painel mostra.
 * A barra lateral exibe o alerta em qualquer tela (item laranja), então a entrega não pode
 * depender de a pessoa estar na visão geral ou no detalhe. Usado pela sessão.
 */
export function useDisplayedAlerts(alerts: ReadonlyArray<Pick<AlertSummary, 'id' | 'status'>>): void {
  const key = alerts
    .filter((a) => a.status === 'open')
    .map((a) => a.id)
    .join(',');
  useEffect(() => {
    for (const id of key ? key.split(',') : []) {
      if (displayedSent.has(id)) continue;
      displayedSent.add(id);
      api.post<void>(`/api/alerts/${id}/displayed`).catch(() => displayedSent.delete(id));
    }
  }, [key]);
}

/** Só para testes. */
export function resetAlertPresence(): void {
  displayedSent.clear();
  seenSent.clear();
}

export function useAlertPresence(alert: Pick<AlertSummary, 'id' | 'status'> | null | undefined, opts: { markSeen: boolean }): void {
  const displayed = useAlertDisplayed();
  const seen = useAlertSeen();
  const id = alert?.id;
  const open = alert?.status === 'open';

  useEffect(() => {
    if (!id || !open || displayedSent.has(id)) return;
    displayedSent.add(id);
    displayed.mutate(id, { onError: () => displayedSent.delete(id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, open]);

  useEffect(() => {
    if (!id || !open || !opts.markSeen) return;
    const markIfVisible = () => {
      if (document.visibilityState !== 'visible' || seenSent.has(id)) return;
      seenSent.add(id);
      seen.mutate(id, { onError: () => seenSent.delete(id) });
    };
    markIfVisible();
    document.addEventListener('visibilitychange', markIfVisible);
    return () => document.removeEventListener('visibilitychange', markIfVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, open, opts.markSeen]);
}
