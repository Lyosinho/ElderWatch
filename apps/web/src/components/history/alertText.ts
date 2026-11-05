/**
 * Textos de um alerta em listas (histórico e "Alertas recentes" da página da pessoa).
 * Funções puras sobre `AlertSummary`; a formatação vem de `@elderwatch/shared`.
 */
import { DEFAULTS, firstName, formatDuration, outcomeLabel, type AlertSummary } from '@elderwatch/shared';

/** "Cancelado na pulseira em 4 s". */
export function cancelledText(a: AlertSummary): string {
  return a.cancelAfterMs !== null ? `Cancelado na pulseira em ${formatDuration(a.cancelAfterMs)}` : 'Cancelado na pulseira';
}

/** Coluna "Como terminou" do histórico. */
export function endedText(a: AlertSummary): string {
  if (a.status === 'cancelled') return cancelledText(a);
  if (a.status === 'closed' && a.closed) return outcomeLabel(a.closed.outcome);
  if (a.ack) return `${firstName(a.ack.by.name)} está a caminho`;
  return 'Em aberto';
}

/** Coluna "Quem respondeu": a primeira pessoa que abriu o alerta (docs/DECISOES.md, D04). */
export function responderText(a: AlertSummary): string {
  if (a.status === 'cancelled') return 'Ninguém foi avisado';
  if (a.firstSeen) return a.firstSeen.by.name;
  return a.status === 'open' ? 'Ninguém abriu ainda' : 'Ninguém abriu';
}

/**
 * Segunda linha de "Alertas recentes": "Recebeu ajuda (Ana, 20 s)",
 * "Cancelado na pulseira em 9 s", "Em aberto (Ana está a caminho)".
 */
export function outcomeLine(a: AlertSummary): string {
  if (a.status === 'cancelled') return cancelledText(a);
  const who = a.firstSeen && a.responseMs !== null ? ` (${firstName(a.firstSeen.by.name)}, ${formatDuration(a.responseMs)})` : '';
  if (a.status === 'closed' && a.closed) return `${outcomeLabel(a.closed.outcome)}${who}`;
  if (a.ack) return `Em aberto (${firstName(a.ack.by.name)} está a caminho)`;
  return `Em aberto${who}`;
}

/**
 * Escala da barra de "Tempo de resposta" medida no slide 8: linear, cheia em 2 minutos
 * (20 s → 17%, 1 min 34 s → 78%). Respostas mais lentas ficam com a barra cheia.
 */
export const RESPONSE_BAR_FULL_MS = 120_000;
export function responseBarPct(ms: number): number {
  return Math.max(0, Math.min(100, (ms / RESPONSE_BAR_FULL_MS) * 100));
}

/** O alerta chegou a alguém (bolinha cheia) ou foi cancelado na pulseira (anel)? */
export function reachedSomeone(a: AlertSummary): boolean {
  return a.status !== 'cancelled';
}

/** Janela de cancelamento usada nas frases ("antes dos 15 s"). */
export const CANCEL_WINDOW_S = DEFAULTS.cancelWindowS;
