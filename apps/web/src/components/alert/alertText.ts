/**
 * Textos das telas de alerta (slides 5, 6 e 9), montados a partir dos fatos da API.
 * Funções puras: recebem "agora" (hora do servidor) e o usuário logado.
 *
 * Duas durações diferentes aparecem nas telas (DECISOES D04):
 * - o anel ("há 0:42") e a barra lateral contam desde o ENVIO do alerta (fim da janela de 15 s),
 *   porque medem há quanto tempo quem cuida foi avisado;
 * - "Alerta aberto há 2 min 05 s" (detalhe) e "Sem se mexer" contam desde a QUEDA/toque,
 *   porque descrevem há quanto tempo a pessoa pode estar precisando de ajuda.
 */
import {
  alertTitle,
  capitalize,
  describeChannelsVia,
  formatDecimal,
  formatDuration,
  formatDurationLong,
  formatTime,
  g,
  outcomeLabel,
  type AlertDetail,
  type AlertNotification,
  type AlertSummary,
  type AlertTimelineEvent,
  type Channel,
  type UserRef,
} from '@elderwatch/shared';
import { joinPt, participle, shortName, withArticle } from './people';

export interface AlertTextContext {
  /** Hora atual do servidor (epoch ms). */
  now: number;
  /** Usuário logado ("Você"). */
  meId: string | null;
  tz?: string;
}

const t = (iso: string | number): number => (typeof iso === 'number' ? iso : Date.parse(iso));
const hms = (iso: string | number, tz?: string) => formatTime(iso, { tz, seconds: true });
const hm = (iso: string | number, tz?: string) => formatTime(iso, { tz });

/** Pronome com maiúscula: "Ela"/"Ele". */
const P = (a: Pick<AlertSummary, 'elder'>) => capitalize(a.elder.pronoun);
/** "a Maria" / "o José". */
const theElder = (a: Pick<AlertSummary, 'elder'>) => `${g(a.elder.pronoun, 'a', 'o')} ${a.elder.shortName}`;
const TheElder = (a: Pick<AlertSummary, 'elder'>) => capitalize(theElder(a));

/** Quem fez a ação: "Você" ou o primeiro nome ("Pedro"). */
export function actorName(user: UserRef | null | undefined, meId: string | null): string {
  if (!user) return 'Alguém';
  return user.id === meId ? 'Você' : shortName(user.name);
}

/** Instante do envio do alerta (fim da janela); cai para o recebimento se faltar. */
export const sentAtMs = (a: AlertSummary): number => t(a.sentAt ?? a.receivedAt);

/** Há quanto tempo quem cuida foi avisado (anel e barra lateral). */
export const sinceSentMs = (a: AlertSummary, now: number): number => Math.max(0, now - sentAtMs(a));

/** Há quanto tempo a pessoa pode precisar de ajuda (desde a queda/toque). */
export const sinceTriggerMs = (a: AlertSummary, now: number): number => Math.max(0, now - t(a.triggeredAt));

/**
 * Progresso do anel do herói: fração do tempo entre o envio e o próximo aviso automático
 * (slide 5: 0:42 de 1:00 até avisar o Pedro = 70% do círculo; slide 9: 0:20 = 1/3).
 * Sem aviso agendado, o anel fica completo.
 */
export function ringProgress(d: AlertDetail, now: number): number {
  if (!d.nextEscalation || d.ack || d.status !== 'open') return 1;
  const start = sentAtMs(d);
  const end = t(d.nextEscalation.at);
  if (end <= start) return 1;
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

/** Contatos cujo aviso foi cancelado pelo "Estou a caminho" (para "o Pedro não foi chamado"). */
export function cancelledByAck(d: AlertDetail): string[] {
  const ev = d.timeline.find((e) => e.type === 'on_the_way');
  const fromEvent = (ev?.data.cancelledContacts as Array<{ name: string }> | undefined)?.map((c) => c.name);
  if (fromEvent && fromEvent.length) return fromEvent;
  if (!d.ack) return [];
  const names = d.notifications.filter((n) => n.escalation && n.status === 'cancelled').map((n) => n.name);
  return [...new Set(names)];
}

/** Aviso automático que já saiu (ninguém respondeu a tempo). */
function escalatedNames(d: AlertDetail): string[] {
  return [...new Set(d.timeline.filter((e) => e.type === 'escalated' && e.contact).map((e) => e.contact!.name))];
}

/**
 * Frase sobre o atendimento/escalonamento, comum ao herói grande e ao compacto:
 * "Se ninguém responder até 14:33:20, avisamos o Pedro." ou
 * "Você avisou às 14:33:05 que está a caminho, então o Pedro não foi chamado."
 */
export function responseSentence(d: AlertDetail, ctx: AlertTextContext): string {
  if (d.ack) {
    const who = actorName(d.ack.by, ctx.meId);
    const cancelled = cancelledByAck(d);
    const base = `${who} avisou às ${hms(d.ack.at, ctx.tz)} que está a caminho`;
    if (cancelled.length === 0) return `${base}.`;
    const list = joinPt(cancelled.map(withArticle));
    const verb = cancelled.length > 1 ? 'foram' : 'foi';
    return `${base}, então ${list} não ${verb} ${participle(cancelled, 'chamado', 'chamada', 'chamados', 'chamadas')}.`;
  }
  if (d.nextEscalation) {
    return `Se ninguém responder até ${hms(d.nextEscalation.at, ctx.tz)}, avisamos ${withArticle(d.nextEscalation.name)}.`;
  }
  const escalated = escalatedNames(d);
  if (escalated.length) return `Ninguém respondeu a tempo, então avisamos ${joinPt(escalated.map(withArticle))}.`;
  return '';
}

/**
 * O movimento depois da queda, a partir do pronome dado: "ela voltou a se mexer às 14:48", "…, mas está
 * parada desde 14:49" (parou de novo) ou "ela não se mexeu desde então".
 */
function afterFall(d: AlertDetail, ctx: AlertTextContext, pronoun: string): string {
  const moved = d.measurements.movedAt;
  if (!moved) return `${pronoun} não se mexeu desde então`;
  const back = `${pronoun} voltou a se mexer às ${hm(moved, ctx.tz)}`;
  const since = currentStillSince(d.measurements);
  if (since === null) return back;
  const still = d.elder.pronoun === 'ela' ? 'parada' : 'parado';
  return `${back}, mas está ${still} desde ${hm(since, ctx.tz)}`;
}

/** O que a pulseira percebeu (primeiras frases do herói grande). */
function whatHappened(d: AlertDetail, ctx: AlertTextContext): string {
  if (d.trigger === 'sos') {
    return `${P(d)} apertou o botão SOS às ${hms(d.triggeredAt, ctx.tz)} e não cancelou o alerta na pulseira.`;
  }
  return `A pulseira sentiu um impacto forte às ${hms(d.triggeredAt, ctx.tz)} e ${afterFall(d, ctx, d.elder.pronoun)}. ${P(d)} não cancelou o alerta na pulseira.`;
}

/** Texto do herói da visão geral (slide 5). */
export function heroText(d: AlertDetail, ctx: AlertTextContext): string {
  return [whatHappened(d, ctx), responseSentence(d, ctx)].filter(Boolean).join(' ');
}

/** Texto do herói compacto do detalhe (slide 6): "Alerta aberto há 2 min 05 s. …". */
export function compactHeroText(d: AlertDetail, ctx: AlertTextContext): string {
  return [`Alerta aberto há ${formatDuration(sinceTriggerMs(d, ctx.now))}.`, responseSentence(d, ctx)].filter(Boolean).join(' ');
}

/** Texto da tela de socorro no celular (slide 9). */
export function mobileText(d: AlertDetail, ctx: AlertTextContext): string {
  const parts: string[] = [];
  if (d.trigger === 'sos') {
    parts.push(`Botão SOS às ${hms(d.triggeredAt, ctx.tz)}. ${P(d)} não cancelou na pulseira.`);
  } else if (d.measurements.movedAt) {
    parts.push(`Impacto forte às ${hms(d.triggeredAt, ctx.tz)}. ${afterFall(d, ctx, P(d))}.`);
  } else {
    parts.push(`Impacto forte às ${hms(d.triggeredAt, ctx.tz)} e nenhum movimento desde então. ${P(d)} não cancelou na pulseira.`);
  }
  if (d.ack) parts.push(responseSentence(d, ctx));
  return parts.join(' ');
}

/** Título de um alerta encerrado ou cancelado (card neutro do detalhe). */
export function settledTitle(d: AlertSummary, ctx: AlertTextContext): string {
  const at = hm(d.triggeredAt, ctx.tz);
  if (d.status === 'cancelled') {
    return d.trigger === 'sos'
      ? `${d.elder.name} apertou o botão SOS às ${at}`
      : `A pulseira ${g(d.elder.pronoun, 'da', 'do')} ${d.elder.shortName} detectou uma queda às ${at}`;
  }
  if (d.trigger === 'sos') return `${d.elder.name} pediu ajuda às ${at}`;
  if (d.closed?.outcome === 'false_alarm') return `Alarme falso da pulseira ${g(d.elder.pronoun, 'da', 'do')} ${d.elder.shortName} às ${at}`;
  return `${d.elder.name} caiu às ${at}`;
}

/** Texto de um alerta encerrado ou cancelado. */
export function settledText(d: AlertSummary, ctx: AlertTextContext): string {
  if (d.status === 'cancelled') {
    const after = d.cancelAfterMs !== null ? ` em ${formatDurationLong(d.cancelAfterMs)}` : '';
    return `${P(d)} cancelou na pulseira${after}. Ninguém foi chamado.`;
  }
  if (d.closed) {
    const who = d.closed.by ? (d.closed.by.id === ctx.meId ? 'você' : d.closed.by.name) : 'alguém';
    return `Encerrado por ${who} às ${hm(d.closed.at, ctx.tz)}: ${outcomeLabel(d.closed.outcome).toLowerCase()}.`;
  }
  return '';
}

export { alertTitle };

// ---------------------------------------------------------------------------
// Métricas ("Maria agora" / "O que a pulseira mediu")
// ---------------------------------------------------------------------------

export interface MetricPart {
  value: string;
  unit?: string;
}

export interface MetricText {
  parts: MetricPart[];
  sub: string;
  /** Sub em laranja (chama atenção, sem diagnóstico). */
  highlight: boolean;
}

/** Duração em partes grandes/pequenas: 57 s → [57 s]; 125 s → [2 min][05 s]. */
export function durationParts(ms: number): MetricPart[] {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return [{ value: String(s), unit: 's' }];
  const min = Math.floor(s / 60);
  const sec = s % 60;
  if (min < 60) return [{ value: String(min), unit: 'min' }, { value: String(sec).padStart(2, '0'), unit: 's' }];
  const h = Math.floor(min / 60);
  return [{ value: String(h), unit: 'h' }, { value: String(min % 60).padStart(2, '0'), unit: 'min' }];
}

/** Começo da parada atual, ou null se a pessoa se mexeu depois dela (o servidor guarda as duas horas). */
function currentStillSince(m: AlertDetail['measurements']): number | null {
  if (!m.stillSince) return null;
  const since = t(m.stillSince);
  if (m.movedAt && t(m.movedAt) > since) return null;
  return since;
}

/**
 * "Sem se mexer" conta enquanto a pessoa está parada: desde a queda (takeover) ou desde HH:MM:SS
 * (detalhe). Quando ela se mexe, vira "Mexeu-se às 14:48"; se parar de novo, volta a contar.
 */
export function stillMetric(d: AlertDetail, ctx: AlertTextContext, variant: 'takeover' | 'detail'): MetricText {
  const m = d.measurements;
  const since = currentStillSince(m);
  if (since !== null) {
    const fromTrigger = Math.abs(since - t(d.triggeredAt)) < 1500;
    const event = d.trigger === 'fall' ? 'a queda' : 'o pedido';
    const sub = variant === 'takeover' && fromTrigger ? `Desde ${event}` : `Desde ${hms(since, ctx.tz)}`;
    // alerta encerrado: o tempo parado congela no encerramento, não continua contando
    const until = d.closed ? t(d.closed.at) : ctx.now;
    return { parts: durationParts(Math.max(0, until - since)), sub, highlight: false };
  }
  if (m.movedAt) return { parts: [{ value: '—' }], sub: `Mexeu-se às ${hm(m.movedAt, ctx.tz)}`, highlight: false };
  return { parts: [{ value: '—' }], sub: 'Sem dados', highlight: false };
}

/** Batimentos: valor atual e "Antes da queda, 75" (laranja quando fora da faixa normal). */
export function hrMetric(d: AlertDetail): MetricText {
  const latest = d.measurements.latestHr;
  const before = d.measurements.hrBefore;
  const event = d.trigger === 'fall' ? 'da queda' : 'do pedido';
  const out = latest !== null && (latest.bpm > d.elder.hrNormalMax || latest.bpm < d.elder.hrNormalMin);
  return {
    parts: [{ value: latest ? String(latest.bpm) : '—', unit: 'bpm' }],
    sub: before !== null ? `Antes ${event}, ${before}` : 'Sem leitura anterior',
    highlight: out,
  };
}

/** Oxigenação: "Normal para ela" ou "Abaixo do normal para ela". */
export function spo2Metric(d: AlertDetail): MetricText {
  const latest = d.measurements.latestSpo2;
  const p = d.elder.pronoun;
  if (!latest) return { parts: [{ value: '—', unit: '%' }], sub: 'Sem leitura', highlight: false };
  const low = latest.pct < d.elder.spo2NormalMin;
  return { parts: [{ value: String(latest.pct), unit: '%' }], sub: low ? `Abaixo do normal para ${p}` : `Normal para ${p}`, highlight: low };
}

/** Impacto da queda: "3,8 g" e "Limite de queda: 2,5 g". */
export function impactMetric(d: AlertDetail): MetricText {
  const g1 = d.measurements.impactG ?? d.impactG;
  const lim = d.measurements.impactThresholdG;
  return {
    parts: [{ value: g1 !== null ? formatDecimal(g1) : '—', unit: 'g' }],
    sub: lim !== null ? `Limite de queda: ${formatDecimal(lim)} g` : 'Limite não informado',
    highlight: false,
  };
}

/** Botão SOS (no lugar do impacto): horário do toque. */
export function sosMetric(d: AlertDetail, ctx: AlertTextContext): MetricText {
  return { parts: [{ value: hm(d.triggeredAt, ctx.tz) }], sub: `${P(d)} apertou o botão`, highlight: false };
}

// ---------------------------------------------------------------------------
// "Quem foi avisado"
// ---------------------------------------------------------------------------

export type NotifiedState = 'opened' | 'delivered' | 'sent' | 'scheduled' | 'failed' | 'skipped' | 'cancelled';

export interface NotifiedRow {
  key: string;
  /** "Você, no painel e no celular", "Dra. Lúcia Mendes, por SMS", "Pedro Souza, se ninguém responder". */
  label: string;
  /** "abriu às 14:32:40", "entregue às 14:32:21", "às 14:33:20", "não foi chamado". */
  status: string;
  state: NotifiedState;
  icon: 'check' | 'clock' | 'dash' | 'alert';
}

const RANK: Record<NotifiedState, number> = { opened: 6, delivered: 5, sent: 4, scheduled: 3, failed: 2, skipped: 1, cancelled: 0 };

const minIso = (xs: Array<string | null>): string | null =>
  xs.filter((x): x is string => !!x).sort((a, b) => t(a) - t(b))[0] ?? null;

/** Agrupa as notificações por pessoa (todos os canais numa linha), na ordem dos slides. */
export function notifiedRows(d: AlertDetail, ctx: AlertTextContext): NotifiedRow[] {
  const groups = new Map<string, AlertNotification[]>();
  for (const n of d.notifications) {
    const key = n.userId ?? n.contactId ?? n.name;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const rows = [...groups.entries()].map(([key, list]) => {
    const best = [...list].sort((a, b) => RANK[b.status] - RANK[a.status])[0]!;
    const state = best.status as NotifiedState;
    const channels = [...new Set(list.map((n) => n.channel))] as Channel[];
    const via = describeChannelsVia(channels);
    const name = best.isMe ? 'Você' : best.name;
    const escalation = list.every((n) => n.escalation);
    const scheduledAt = minIso(list.map((n) => n.scheduledAt))!;
    let label = `${name}, ${via}`;
    let status = '';
    let icon: NotifiedRow['icon'] = 'check';
    switch (state) {
      case 'opened':
        status = `abriu às ${hms(minIso(list.map((n) => n.openedAt))!, ctx.tz)}`;
        break;
      case 'delivered':
        status = `entregue às ${hms(minIso(list.map((n) => n.deliveredAt))!, ctx.tz)}`;
        break;
      case 'sent':
        status = `enviado às ${hms(minIso(list.map((n) => n.sentAt)) ?? scheduledAt, ctx.tz)}`;
        break;
      case 'scheduled':
        label = `${name}, se ninguém responder`;
        status = `às ${hms(scheduledAt, ctx.tz)}`;
        icon = 'clock';
        break;
      case 'cancelled':
        status = best.isMe ? 'não foi preciso' : `não foi ${participle([best.name], 'chamado', 'chamada', '', '')}`;
        icon = 'dash';
        break;
      case 'failed':
        status = 'não foi entregue';
        icon = 'alert';
        break;
      case 'skipped':
        status = 'não foi possível avisar';
        icon = 'alert';
        break;
    }
    return { key, label, status, state, icon, isMe: best.isMe, escalation, scheduledAt: t(scheduledAt) };
  });
  rows.sort((a, b) => Number(a.escalation) - Number(b.escalation) || Number(b.isMe) - Number(a.isMe) || a.scheduledAt - b.scheduledAt);
  return rows.map(({ key, label, status, state, icon }) => ({ key, label, status, state, icon }));
}

/** "Avisamos você e, por SMS, a Dra. Lúcia." — quem recebeu o aviso no envio (sem escalonamentos). */
export function notifiedSentence(d: AlertDetail, ctx: AlertTextContext): string {
  const immediate = d.notifications.filter((n) => !n.escalation && n.status !== 'skipped');
  const groups = new Map<string, AlertNotification[]>();
  for (const n of immediate) {
    const key = n.userId ?? n.contactId ?? n.name;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const items = [...groups.values()].map((list) => {
    const n = list[0]!;
    const smsOnly = list.every((x) => x.channel === 'sms');
    return { me: n.isMe || n.userId === ctx.meId, sms: smsOnly && !n.isMe, name: n.isMe ? 'você' : withArticle(n.name) };
  });
  if (items.length === 0) return '';
  items.sort((a, b) => Number(b.me) - Number(a.me) || Number(a.sms) - Number(b.sms));
  let s = items[0]!.sms ? `por SMS ${items[0]!.name}` : items[0]!.name;
  items.slice(1).forEach((it, i) => {
    const last = i === items.length - 2;
    s += it.sms ? `${last ? ' e' : ','}, por SMS, ${it.name}` : `${last ? ' e' : ','} ${it.name}`;
  });
  return `Avisamos ${s}.`;
}

// ---------------------------------------------------------------------------
// Linhas do tempo
// ---------------------------------------------------------------------------

export type TimelineDot = 'orange' | 'dark' | 'dashed' | 'hollow';

export interface TimelineEntry {
  id: string;
  at: number;
  dot: TimelineDot;
  /** Texto principal (vertical) ou descrição (horizontal). */
  title: string;
  desc?: string;
  /** Segmento hachurado da janela de cancelamento logo abaixo deste item (só a detecção). */
  window?: boolean;
  /** Prioridade para a linha horizontal: quanto menor, mais importante manter o texto. */
  priority: number;
}

function windowSeconds(d: AlertSummary): number {
  return d.sentAt ? Math.round((t(d.sentAt) - t(d.triggeredAt)) / 1000) : 15;
}

function eventEntry(d: AlertDetail, e: AlertTimelineEvent, ctx: AlertTextContext, style: 'vertical' | 'horizontal'): TimelineEntry | null {
  const at = t(e.at);
  const who = actorName(e.user, ctx.meId);
  switch (e.type) {
    case 'detected': {
      if (d.trigger === 'sos') {
        return style === 'vertical'
          ? { id: e.id, at, dot: 'orange', title: 'Botão SOS acionado', desc: `${P(d)} tinha ${windowSeconds(d)} s para cancelar na pulseira.`, window: d.status !== 'cancelled', priority: 0 }
          : { id: e.id, at, dot: 'orange', title: 'Botão SOS acionado', priority: 0 };
      }
      const impact = (e.data.impactG as number | undefined) ?? d.impactG;
      const impactText = impact !== null && impact !== undefined ? `impacto de ${formatDecimal(impact)} g` : 'impacto forte';
      return style === 'vertical'
        ? { id: e.id, at, dot: 'orange', title: 'Queda detectada', desc: `${capitalize(impactText)}. ${P(d)} tinha ${windowSeconds(d)} s para cancelar na pulseira.`, window: d.status !== 'cancelled', priority: 0 }
        : { id: e.id, at, dot: 'orange', title: `Queda, ${impactText}`, priority: 0 };
    }
    case 'sent':
      return style === 'vertical'
        ? { id: e.id, at, dot: 'dark', title: 'Alerta enviado', desc: [`${P(d)} não cancelou.`, notifiedSentence(d, ctx)].filter(Boolean).join(' '), priority: 2 }
        : { id: e.id, at, dot: 'dark', title: `${P(d)} não cancelou. Alerta enviado`, priority: 2 };
    case 'opened':
      return { id: e.id, at, dot: 'dark', title: `${who} abriu o alerta`, priority: 4 };
    case 'on_the_way': {
      const cancelled = (e.data.cancelledContacts as Array<{ name: string }> | undefined)?.map((c) => c.name) ?? [];
      const desc = cancelled.length
        ? `Por isso ${joinPt(cancelled.map(withArticle))} não ${cancelled.length > 1 ? 'foram' : 'foi'} ${participle(cancelled, 'chamado', 'chamada', 'chamados', 'chamadas')}.`
        : undefined;
      return style === 'vertical'
        ? { id: e.id, at, dot: 'dark', title: `${who} está a caminho`, desc, priority: 3 }
        : { id: e.id, at, dot: 'dark', title: `${who} está a caminho`, priority: 3 };
    }
    case 'escalated': {
      const name = e.contact?.name ?? 'outra pessoa';
      return style === 'vertical'
        ? { id: e.id, at, dot: 'dark', title: `Avisamos ${withArticle(name)}`, desc: 'Ninguém respondeu a tempo.', priority: 3 }
        : { id: e.id, at, dot: 'dark', title: `Sem resposta, avisamos ${withArticle(name)}`, priority: 3 };
    }
    case 'called': {
      const target = e.data.target === 'samu' ? 'o SAMU' : theElder(d);
      return { id: e.id, at, dot: 'dark', title: `${who} ligou para ${target}`, priority: 5 };
    }
    case 'moved':
      return { id: e.id, at, dot: 'dark', title: `${TheElder(d)} voltou a se mexer`, priority: 5 };
    case 'closed': {
      const outcome = e.data.outcome as Parameters<typeof outcomeLabel>[0] | undefined;
      const note = typeof e.data.note === 'string' && e.data.note ? ` “${e.data.note}”` : '';
      return style === 'vertical'
        ? { id: e.id, at, dot: 'dark', title: 'Alerta encerrado', desc: `${who === 'Você' ? 'Você' : e.user?.name ?? who}: ${outcome ? outcomeLabel(outcome).toLowerCase() : 'encerrado'}.${note}`, priority: 3 }
        : { id: e.id, at, dot: 'dark', title: 'Alerta encerrado', priority: 3 };
    }
    default:
      return null;
  }
}

/** Última linha da linha do tempo enquanto o alerta está aberto. */
function nowText(d: AlertDetail, ctx: AlertTextContext): string {
  const m = d.measurements;
  const since = currentStillSince(m);
  if (since !== null && m.movedAt) return `${TheElder(d)} está sem se mexer desde ${hm(since, ctx.tz)}.`;
  if (since !== null) return `${TheElder(d)} continua sem se mexer.`;
  if (m.movedAt) return `${TheElder(d)} se mexeu às ${hm(m.movedAt, ctx.tz)}.`;
  return 'Aguardando quem cuida.';
}

/** Itens da linha do tempo vertical (slide 6), já em ordem, com "Agora" no fim enquanto aberto. */
export function verticalEntries(d: AlertDetail, ctx: AlertTextContext): TimelineEntry[] {
  const list = [...d.timeline]
    .sort((a, b) => t(a.at) - t(b.at))
    .map((e) => eventEntry(d, e, ctx, 'vertical'))
    .filter((x): x is TimelineEntry => x !== null);
  if (d.status === 'open') {
    list.push({ id: 'now', at: ctx.now, dot: 'hollow', title: 'Agora', desc: nowText(d, ctx), priority: 1 });
  }
  return list;
}

/** Itens da linha do tempo horizontal (slide 5), incluindo o próximo aviso automático. */
export function horizontalEntries(d: AlertDetail, ctx: AlertTextContext): TimelineEntry[] {
  const list = [...d.timeline]
    .sort((a, b) => t(a.at) - t(b.at))
    .map((e) => eventEntry(d, e, ctx, 'horizontal'))
    .filter((x): x is TimelineEntry => x !== null);
  if (d.status === 'open' && d.nextEscalation && !d.ack) {
    list.push({
      id: 'next-escalation',
      at: t(d.nextEscalation.at),
      dot: 'dashed',
      title: `Sem resposta, avisamos ${withArticle(d.nextEscalation.name)}`,
      priority: 1,
    });
  }
  return list;
}

/** Rótulo da janela de cancelamento: "15 s para ela cancelar". */
export function windowLabel(d: AlertSummary): string {
  return `${windowSeconds(d)} s para ${d.elder.pronoun} cancelar`;
}

/** Mantém cada número junto da palavra anterior ("casa 418", "Maciel, 412"), sem número sozinho na linha. */
export const keepNumbersTogether = (s: string) => s.replace(/ (?=\d)/g, '\u00a0');
