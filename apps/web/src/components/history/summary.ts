/**
 * Frase de resumo do histórico (slide 8):
 * "Setembro teve 7 alertas. Em 3, a própria pessoa cancelou na pulseira antes dos 15 s.
 *  Os outros 4 foram respondidos em 38 s, na mediana."
 */
import { formatDuration, monthName, type HistoryResponse } from '@elderwatch/shared';
import { CANCEL_WINDOW_S } from './alertText';

/** Nome do período para começar a frase: "Setembro" ou "Os últimos 7 dias". */
export function periodName(period: string): string {
  if (period === 'last7') return 'Os últimos 7 dias';
  const m = Number(period.split('-')[1]);
  return monthName(m);
}

/** Título do gráfico dia a dia: "Setembro, dia a dia" / "Últimos 7 dias, dia a dia". */
export function dayGridTitle(period: string): string {
  return period === 'last7' ? 'Últimos 7 dias, dia a dia' : `${periodName(period)}, dia a dia`;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function historySummary(h: Pick<HistoryResponse, 'period' | 'summary'>): string {
  const { total, cancelled, responded, medianResponseMs } = h.summary;
  const name = periodName(h.period);
  if (total === 0) {
    return h.period === 'last7' ? 'Nenhum alerta nos últimos 7 dias.' : `${name} não teve alertas.`;
  }
  const parts: string[] = [];
  const count = `${total} ${plural(total, 'alerta', 'alertas')}`;
  parts.push(h.period === 'last7' ? `Nos últimos 7 dias, houve ${count}.` : `${name} teve ${count}.`);

  const window = `antes dos ${CANCEL_WINDOW_S} s`;
  if (cancelled > 0) {
    if (cancelled === total) {
      parts.push(
        total === 1
          ? `A própria pessoa cancelou na pulseira ${window}.`
          : `Em todos, a própria pessoa cancelou na pulseira ${window}.`,
      );
    } else {
      parts.push(`Em ${cancelled}, a própria pessoa cancelou na pulseira ${window}.`);
    }
  }

  const others = total - cancelled;
  if (others > 0) {
    const median = medianResponseMs !== null ? formatDuration(medianResponseMs) : null;
    if (responded === 0 || median === null) {
      parts.push(others === 1 ? 'Ninguém abriu o alerta que chegou.' : `Ninguém abriu os ${others} que chegaram.`);
    } else if (responded === others) {
      if (others === 1) parts.push(cancelled > 0 ? `O outro foi respondido em ${median}.` : `Ele foi respondido em ${median}.`);
      else if (cancelled > 0) parts.push(`Os outros ${others} foram respondidos em ${median}, na mediana.`);
      else parts.push(`Todos foram respondidos em ${median}, na mediana.`);
    } else {
      parts.push(
        `Dos ${others} que chegaram a alguém, ${responded} ${plural(responded, 'foi respondido', 'foram respondidos')} em ${median}${
          responded > 1 ? ', na mediana' : ''
        }.`,
      );
    }
  }
  return parts.join(' ');
}
