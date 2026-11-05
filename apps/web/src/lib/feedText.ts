/**
 * Frases do resumo do dia ("Hoje"). Linguagem do dia a dia, sem diagnóstico (RN09).
 * Exemplos dos slides: "A pulseira da Helena está com 18% de bateria." /
 * "José apertou o botão SOS e cancelou em 4 segundos." / "Helena tirou a pulseira por 30 minutos."
 */
import {
  de,
  firstName,
  formatAgo,
  formatDuration,
  formatDurationLong,
  outcomeLabel,
  zonedParts,
  type FeedItem,
} from '@elderwatch/shared';

export interface FeedText {
  main: string;
  sub: string;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function feedItemText(item: FeedItem, now: number, tz?: string): FeedText {
  const p = item.elder.pronoun;
  const name = item.elder.shortName;
  const atMs = Date.parse(item.at);
  const endedMs = item.endedAt ? Date.parse(item.endedAt) : null;

  switch (item.kind) {
    case 'battery_low': {
      const pct = num(item.data.batteryPct);
      const hour = zonedParts(atMs, tz).hour;
      return {
        main: `A pulseira ${de(p)} ${name} está com ${pct ?? '?'}% de bateria.`,
        sub: hour >= 12 ? `Coloque no carregador antes de ${p} dormir.` : 'Coloque no carregador assim que puder.',
      };
    }
    case 'off_wrist': {
      if (endedMs !== null) {
        const durMs = endedMs - atMs;
        const minutes = durMs / 60_000;
        const hour = zonedParts(atMs, tz).hour;
        const bathTime = (hour >= 5 && hour < 11) || (hour >= 17 && hour < 23);
        return {
          main: `${name} tirou a pulseira por ${formatDurationLong(durMs)}.`,
          sub:
            bathTime && minutes >= 10 && minutes <= 60
              ? 'Provavelmente para o banho.'
              : 'Enquanto estava fora do pulso, a pulseira não detectava quedas.',
        };
      }
      return {
        main: `${name} tirou a pulseira ${formatAgo(now - atMs)}.`,
        sub: 'A pulseira não detecta quedas enquanto estiver fora do pulso.',
      };
    }
    case 'device_offline': {
      if (endedMs !== null) {
        return {
          main: `A pulseira ${de(p)} ${name} ficou sem sinal por ${formatDurationLong(endedMs - atMs)}.`,
          sub: 'A conexão já voltou.',
        };
      }
      return {
        main: `A pulseira ${de(p)} ${name} está sem sinal ${formatAgo(now - atMs)}.`,
        sub: `Confira se ${p} está com a pulseira ligada e perto do Wi-Fi.`,
      };
    }
    case 'device_online': {
      const dur = num(item.data.durationMs);
      return {
        main: `A pulseira ${de(p)} ${name} voltou a se conectar.`,
        sub: dur !== null ? `Ficou sem sinal por ${formatDurationLong(dur)}.` : 'A conexão voltou ao normal.',
      };
    }
    case 'firmware_updated':
      return {
        main: `A pulseira ${de(p)} ${name} foi atualizada para a versão ${str(item.data.version) ?? 'nova'}.`,
        sub: 'Tudo certo depois da atualização.',
      };
    case 'firmware_rollback':
      return {
        main: `A atualização da pulseira ${de(p)} ${name} não deu certo.`,
        sub: `Ela voltou sozinha para a versão ${str(item.data.fromVersion) ?? 'anterior'} e continua funcionando.`,
      };
    case 'alert_cancelled': {
      const a = item.alert;
      const cancelMs = a?.cancelAfterMs ?? num(item.data.cancelAfterMs) ?? 0;
      const trigger = a?.trigger ?? (str(item.data.trigger) as 'fall' | 'sos' | null) ?? 'sos';
      return {
        main:
          trigger === 'sos'
            ? `${name} apertou o botão SOS e cancelou em ${formatDurationLong(cancelMs)}.`
            : `A pulseira ${de(p)} ${name} detectou uma queda e ${p} cancelou em ${formatDurationLong(cancelMs)}.`,
        sub: `Como ${p} cancelou, ninguém foi chamado.`,
      };
    }
    case 'alert': {
      const a = item.alert;
      const trigger = a?.trigger ?? 'fall';
      if (!a || a.status === 'open') {
        return {
          main: trigger === 'fall' ? `${name} pode ter caído.` : `${name} pediu ajuda pelo botão SOS.`,
          sub: a?.ack ? `${firstName(a.ack.by.name)} está a caminho.` : 'O alerta ainda está aberto.',
        };
      }
      const main = trigger === 'fall' ? `A pulseira ${de(p)} ${name} detectou uma queda.` : `${name} apertou o botão SOS.`;
      const parts: string[] = [];
      if (a.closed) parts.push(`${outcomeLabel(a.closed.outcome)}.`);
      if (a.firstSeen && a.responseMs !== null) {
        parts.push(`${firstName(a.firstSeen.by.name)} respondeu em ${formatDuration(a.responseMs)}.`);
      }
      return { main, sub: parts.join(' ') || 'Alerta encerrado.' };
    }
  }
}
