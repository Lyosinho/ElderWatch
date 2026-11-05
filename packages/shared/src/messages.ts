/**
 * Textos das notificações (push e SMS). Ficam no pacote compartilhado para que o servidor,
 * o painel (pré-visualização) e os testes usem exatamente as mesmas frases.
 */
import type { AlertTrigger, Pronoun } from './domain.js';
import { alertTitle, de, formatDurationLong, formatTime, g, zonedParts } from './format.js';

export interface AlertMessageInput {
  name: string;
  shortName: string;
  pronoun: Pronoun;
  trigger: AlertTrigger;
  triggeredAt: Date | string | number;
  addressLine?: string | null;
  accessNotesShort?: string | null;
  tz?: string;
}

/** Push do alerta (slide 9): título e texto. */
export function alertPushText(a: AlertMessageInput): { title: string; body: string } {
  const at = formatTime(a.triggeredAt, { tz: a.tz, seconds: true });
  const title = alertTitle(a.name, a.trigger);
  const body =
    a.trigger === 'fall'
      ? `Queda às ${at} e ${a.pronoun} não cancelou na pulseira. Toque para ver e ligar.`
      : `Pediu ajuda às ${at} pelo botão SOS e não cancelou. Toque para ver e ligar.`;
  return { title, body };
}

/** SMS do alerta: autocontido, sem link (quem recebe por SMS pode não ter conta). */
export function alertSmsText(a: AlertMessageInput): string {
  const at = formatTime(a.triggeredAt, { tz: a.tz, seconds: true });
  const what =
    a.trigger === 'fall'
      ? `${a.name} pode ter caído às ${at} e não cancelou na pulseira.`
      : `${a.name} apertou o botão SOS às ${at} e não cancelou na pulseira.`;
  const where = a.addressLine ? ` Em casa: ${a.addressLine}.` : '';
  const key = a.accessNotesShort ? ` ${a.accessNotesShort}.` : '';
  return `ElderWatch: ${what}${where}${key}`;
}

/** Push de bateria baixa (slide 9, segunda notificação). */
export function batteryLowPushText(
  p: { shortName: string; pronoun: Pronoun },
  pct: number,
  at: Date | string | number,
  tz?: string,
): { title: string; body: string } {
  const hour = zonedParts(at, tz).hour;
  const body =
    hour >= 12
      ? `Coloque a pulseira no carregador antes de ${p.pronoun} dormir.`
      : 'Coloque a pulseira no carregador assim que puder.';
  return { title: `Bateria ${de(p.pronoun)} ${p.shortName} em ${pct}%`, body };
}

/** Push de pulseira sem sinal. */
export function offlinePushText(
  p: { shortName: string; pronoun: Pronoun },
  offlineMs: number,
): { title: string; body: string } {
  return {
    title: `Pulseira ${de(p.pronoun)} ${p.shortName} sem sinal`,
    body: `Está sem conexão há ${formatDurationLong(offlineMs)}. Confira se ${g(p.pronoun, 'ela', 'ele')} está com a pulseira ligada e perto do Wi-Fi.`,
  };
}

/** Push de teste enviado em Ajustes. */
export function testPushText(): { title: string; body: string } {
  return {
    title: 'Notificações ativadas',
    body: 'É assim que os alertas do ElderWatch vão chegar neste aparelho.',
  };
}
