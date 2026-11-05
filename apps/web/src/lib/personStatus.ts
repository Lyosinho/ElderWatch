/**
 * Texto e cor de estado de cada pessoa acompanhada (barra lateral e cartões).
 * verde = tudo bem; roxo = algo com a pulseira; laranja = alerta aberto.
 */
import { firstName, formatAgo, formatClock, type PersonSummary } from '@elderwatch/shared';

export type PersonTone = 'ok' | 'attention' | 'alert' | 'inactive';

export interface PersonStatus {
  tone: PersonTone;
  text: string;
}

export interface StatusContext {
  /** Hora atual do servidor (epoch ms). */
  now: number;
  /** Usuário logado (para "Você está a caminho"). */
  meId: string | null;
}

/** Estado e texto curto de uma pessoa: "Tudo bem, 74 bpm", "Bateria em 14%", "Pode ter caído, há 0:42"… */
export function personStatus(p: PersonSummary, ctx: StatusContext): PersonStatus {
  const alert = p.activeAlert;
  if (p.state === 'alert' && alert) {
    if (alert.ack) {
      const who = alert.ack.by.id === ctx.meId ? 'Você' : firstName(alert.ack.by.name);
      return { tone: 'alert', text: `${who} está a caminho` };
    }
    const since = Date.parse(alert.sentAt ?? alert.receivedAt);
    const elapsed = formatClock(ctx.now - since);
    return {
      tone: 'alert',
      text: alert.trigger === 'fall' ? `Pode ter caído, há ${elapsed}` : `Pediu ajuda, há ${elapsed}`,
    };
  }
  if (p.state === 'attention' && p.attention) {
    const since = p.attention.since ? ctx.now - Date.parse(p.attention.since) : null;
    switch (p.attention.kind) {
      case 'battery_low':
        return {
          tone: 'attention',
          text: p.attention.batteryPct !== null ? `Bateria em ${p.attention.batteryPct}%` : 'Bateria fraca',
        };
      case 'off_wrist':
        return { tone: 'attention', text: since !== null ? `Fora do pulso ${formatAgo(since)}` : 'Fora do pulso' };
      case 'offline':
        return { tone: 'attention', text: since !== null ? `Sem sinal ${formatAgo(since)}` : 'Sem sinal' };
      case 'no_device':
        return { tone: 'attention', text: 'Sem pulseira' };
    }
  }
  if (p.state === 'inactive') {
    return { tone: 'inactive', text: p.device ? 'Pulseira desativada' : 'Sem pulseira' };
  }
  return { tone: 'ok', text: p.lastHr ? `Tudo bem, ${p.lastHr.bpm} bpm` : 'Tudo bem' };
}

/** Link do item da pessoa: o alerta aberto, se houver; senão a página da pessoa. */
export function personHref(p: PersonSummary): string {
  return p.state === 'alert' && p.activeAlert ? `/alertas/${p.activeAlert.id}` : `/pessoas/${p.elder.id}`;
}
