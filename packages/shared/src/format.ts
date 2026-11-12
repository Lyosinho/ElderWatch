/**
 * Formatação em português do Brasil usada pelo painel, pelas notificações e pelo relatório.
 * Todas as funções são puras: recebem o "agora" e o fuso explicitamente.
 */
import type { AlertOutcome, AlertTrigger, Channel, Pronoun, TriggerFilter } from './domain.js';
import { DEFAULTS } from './domain.js';

export type DateInput = Date | string | number;
export const toDate = (d: DateInput): Date => (d instanceof Date ? d : new Date(d));

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'] as const;

export const capitalize = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

interface ZonedParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = domingo
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
      hourCycle: 'h23',
    });
    partsFormatters.set(tz, f);
  }
  return f;
}
const WEEKDAY_EN: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Componentes de data e hora de um instante no fuso informado. */
export function zonedParts(d: DateInput, tz: string = DEFAULTS.timezone): ZonedParts {
  const out: Partial<ZonedParts> = {};
  for (const p of partsFormatter(tz).formatToParts(toDate(d))) {
    switch (p.type) {
      case 'year':
        out.year = Number(p.value);
        break;
      case 'month':
        out.month = Number(p.value);
        break;
      case 'day':
        out.day = Number(p.value);
        break;
      case 'hour':
        out.hour = Number(p.value) % 24;
        break;
      case 'minute':
        out.minute = Number(p.value);
        break;
      case 'second':
        out.second = Number(p.value);
        break;
      case 'weekday':
        out.weekday = WEEKDAY_EN[p.value] ?? 0;
        break;
    }
  }
  return out as ZonedParts;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Chave do dia no fuso ("2026-09-27"). */
export function dayKey(d: DateInput, tz: string = DEFAULTS.timezone): string {
  const p = zonedParts(d, tz);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Diferença em dias de calendário (no fuso) entre `d` e `now`: 0 = hoje, 1 = amanhã, −1 = ontem. */
export function calendarDayDiff(d: DateInput, now: DateInput, tz: string = DEFAULTS.timezone): number {
  const a = zonedParts(d, tz);
  const b = zonedParts(now, tz);
  const da = Date.UTC(a.year, a.month - 1, a.day);
  const db = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((da - db) / 86_400_000);
}

/** "14:32" ou, com segundos, "14:32:05". */
export function formatTime(d: DateInput, opts: { tz?: string; seconds?: boolean } = {}): string {
  const p = zonedParts(d, opts.tz);
  const hm = `${pad2(p.hour)}:${pad2(p.minute)}`;
  return opts.seconds ? `${hm}:${pad2(p.second)}` : hm;
}

/** "27/09". */
export function formatDayMonth(d: DateInput, tz?: string): string {
  const p = zonedParts(d, tz);
  return `${pad2(p.day)}/${pad2(p.month)}`;
}

/** "27/09, 14:32". */
export function formatDayMonthTime(d: DateInput, tz?: string): string {
  return `${formatDayMonth(d, tz)}, ${formatTime(d, { tz })}`;
}

/** "Domingo, 27 de setembro". */
export function formatLongDate(d: DateInput, tz?: string): string {
  const p = zonedParts(d, tz);
  return `${capitalize(WEEKDAYS[p.weekday]!)}, ${p.day} de ${MONTHS[p.month - 1]}`;
}

/** "Hoje, 14:32", "Ontem, 10:02" ou "11/09, 16:20". */
export function formatRelativeDayTime(d: DateInput, now: DateInput, tz?: string): string {
  const diff = calendarDayDiff(d, now, tz);
  const time = formatTime(d, { tz });
  if (diff === 0) return `Hoje, ${time}`;
  if (diff === -1) return `Ontem, ${time}`;
  return `${formatDayMonth(d, tz)}, ${time}`;
}

/** Nome do mês capitalizado ("Setembro"). `month` de 1 a 12. */
export function monthName(month: number): string {
  return capitalize(MONTHS[month - 1] ?? '');
}

/** "Setembro de 2026" a partir de "2026-09". */
export function formatMonthYear(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${monthName(m!)} de ${y}`;
}

/** Período "YYYY-MM" do instante, no fuso. */
export function periodOf(d: DateInput, tz?: string): string {
  const p = zonedParts(d, tz);
  return `${p.year}-${pad2(p.month)}`;
}

/** Quantidade de dias do mês de um período "YYYY-MM". */
export function daysInPeriod(period: string): number {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

export type DayPeriod = 'morning' | 'afternoon' | 'night';

/** Manhã das 5 h ao meio-dia, tarde até as 18 h e noite no resto. */
export function dayPeriod(now: DateInput, tz?: string): DayPeriod {
  const h = zonedParts(now, tz).hour;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'afternoon';
  return 'night';
}

const GREETING: Record<DayPeriod, string> = {
  morning: 'Bom dia',
  afternoon: 'Boa tarde',
  night: 'Boa noite',
};

/** "Bom dia", "Boa tarde" ou "Boa noite". */
export function greeting(now: DateInput, tz?: string): string {
  return GREETING[dayPeriod(now, tz)];
}

/** "há 12 s", "há 3 min", "há 2 h", "há 1 dia", "há 12 dias". */
export function formatAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `há ${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const days = Math.floor(h / 24);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Variante usada no cabeçalho "Pulseiras sincronizadas há poucos segundos". */
export function formatSyncAgo(ms: number): string {
  return ms < 60_000 ? 'há poucos segundos' : formatAgo(ms);
}

/** Cronômetro "0:42", "12:05" ou "1:02:03". */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
}

/** Duração compacta: "20 s", "1 min 34 s", "2 min 05 s", "3 min", "1 h 05 min". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  const sec = s % 60;
  if (min < 60) return sec === 0 ? `${min} min` : `${min} min ${pad2(sec)} s`;
  const h = Math.floor(min / 60);
  const rm = min % 60;
  return rm === 0 ? `${h} h` : `${h} h ${pad2(rm)} min`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Duração por extenso: "4 segundos", "30 minutos", "1 hora e 20 minutos". */
export function formatDurationLong(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return plural(s, 'segundo', 'segundos');
  const min = Math.round(s / 60);
  if (min < 60) return plural(min, 'minuto', 'minutos');
  const h = Math.floor(min / 60);
  const rm = min % 60;
  return rm === 0 ? plural(h, 'hora', 'horas') : `${plural(h, 'hora', 'horas')} e ${plural(rm, 'minuto', 'minutos')}`;
}

/** Atraso de escalonamento: 60 → "1 min", 90 → "1 min 30 s", 30 → "30 s". */
export function formatDelay(seconds: number): string {
  return formatDuration(seconds * 1000);
}

/** Hora cheia por extenso para "por volta das 19h": "das 19h", "da 1h", "da meia-noite", "do meio-dia". */
export function aroundHour(hour: number): string {
  if (hour === 0) return 'da meia-noite';
  if (hour === 12) return 'do meio-dia';
  if (hour === 1) return 'da 1h';
  return `das ${hour}h`;
}

/** "08:00" → "8h", "08:30" → "8h30". */
export function formatHourOfDay(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return m ? `${h}h${pad2(m!)}` : `${h}h`;
}

/** Idade em anos completos na data `now` (fuso). */
export function ageFrom(birthDate: string, now: DateInput, tz?: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const p = zonedParts(now, tz);
  let age = p.year - by!;
  if (p.month < bm! || (p.month === bm && p.day < bd!)) age -= 1;
  return age;
}

const HONORIFICS = new Set(['dr', 'dra', 'sr', 'sra', 'srta', 'dona', 'seu', 'prof', 'profa']);

/** Iniciais para o avatar: "Maria Aparecida" → "MA", "Dra. Lúcia Mendes" → "LM", "Ana" → "A". */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => !HONORIFICS.has(w.toLowerCase().replace(/\.$/, '')))
    .filter((w) => !/^(da|de|do|das|dos|e)$/i.test(w));
  if (words.length === 0) return '';
  const first = words[0]![0]!;
  const last = words.length > 1 ? words[words.length - 1]![0]! : '';
  return (first + last).toUpperCase();
}

/** Primeiro nome: "Maria Aparecida" → "Maria", "Dra. Lúcia Mendes" → "Lúcia". */
export function firstName(name: string): string {
  const words = name.trim().split(/\s+/);
  const w = words.find((x) => !HONORIFICS.has(x.toLowerCase().replace(/\.$/, '')));
  return w ?? words[0] ?? '';
}

// ---------------------------------------------------------------------------
// Gênero gramatical
// ---------------------------------------------------------------------------

/** Escolhe a forma feminina ou masculina conforme o pronome da pessoa. */
export const g = (p: Pronoun, fem: string, masc: string): string => (p === 'ela' ? fem : masc);
/** Artigo definido: "a Maria", "o José". */
export const art = (p: Pronoun): string => g(p, 'a', 'o');
/** "da Helena", "do José". */
export const de = (p: Pronoun): string => g(p, 'da', 'do');
/** "dela", "dele". */
export const dela = (p: Pronoun): string => g(p, 'dela', 'dele');

// ---------------------------------------------------------------------------
// Domínio
// ---------------------------------------------------------------------------

export function triggerLabel(t: AlertTrigger): string {
  return t === 'fall' ? 'Queda' : 'Botão SOS';
}

export function outcomeLabel(o: AlertOutcome): string {
  return o === 'ok' ? 'Está bem' : o === 'helped' ? 'Recebeu ajuda' : 'Alarme falso';
}

/** Título do alerta: "Maria Aparecida pode ter caído" ou "José Carlos pediu ajuda". */
export function alertTitle(name: string, trigger: AlertTrigger): string {
  return trigger === 'fall' ? `${name} pode ter caído` : `${name} pediu ajuda`;
}

/** "Painel e celular", "Celular", "SMS", "Painel, celular e SMS". */
export function describeChannels(channels: readonly Channel[]): string {
  const names: string[] = [];
  if (channels.includes('panel')) names.push('painel');
  if (channels.includes('push')) names.push('celular');
  if (names.length === 0) return '';
  const joined = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
  return capitalize(joined);
}

/** "no painel e no celular", "no celular". O SMS está fora do painel por enquanto (D24). */
export function describeChannelsVia(channels: readonly Channel[]): string {
  const parts: string[] = [];
  if (channels.includes('panel')) parts.push('no painel');
  if (channels.includes('push')) parts.push('no celular');
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

export interface ContactRule {
  channels: readonly Channel[];
  delaySeconds: number;
  triggerFilter: TriggerFilter;
  scheduleStart: string | null;
  scheduleEnd: string | null;
}

/** Linha de descrição do contato: "Painel e celular, 24 horas", "Celular, após 1 min sem resposta", "SMS, só quedas". */
export function describeContact(c: ContactRule): string {
  const q: string[] = [];
  if (c.delaySeconds > 0) q.push(`após ${formatDelay(c.delaySeconds)} sem resposta`);
  if (c.triggerFilter === 'falls_only') q.push('só quedas');
  if (c.triggerFilter === 'sos_only') q.push('só SOS');
  if (c.scheduleStart && c.scheduleEnd) q.push(`das ${formatHourOfDay(c.scheduleStart)} às ${formatHourOfDay(c.scheduleEnd)}`);
  if (q.length === 0) q.push('24 horas');
  // contato antigo só por SMS não tem canal no painel (D24): a frase começa pela regra
  return capitalize([describeChannels(c.channels), ...q].filter(Boolean).join(', '));
}

/** Verdadeiro se o horário (no fuso) está dentro da janela do contato. Janela vazia = 24 horas. */
export function withinSchedule(
  at: DateInput,
  start: string | null,
  end: string | null,
  tz?: string,
): boolean {
  if (!start || !end) return true;
  const p = zonedParts(at, tz);
  const cur = p.hour * 60 + p.minute;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const s = sh! * 60 + sm!;
  const e = eh! * 60 + em!;
  if (s === e) return true;
  return s < e ? cur >= s && cur < e : cur >= s || cur < e; // janela que vira a meia-noite
}

/** Verdadeiro se o filtro do contato aceita o gatilho. */
export function triggerMatches(filter: TriggerFilter, trigger: AlertTrigger): boolean {
  return filter === 'all' || (filter === 'falls_only' ? trigger === 'fall' : trigger === 'sos');
}

/** Qualidade do sinal Wi-Fi pelo RSSI. */
export function rssiLabel(rssi: number | null | undefined): string {
  if (rssi === null || rssi === undefined) return 'sem informação';
  if (rssi >= -67) return 'sinal bom';
  if (rssi >= -75) return 'sinal médio';
  return 'sinal fraco';
}

/**
 * Estimativa de duração da bateria: "Dura até amanhã, por volta das 19h".
 * Retorna null se não houver estimativa.
 */
export function batteryEstimateText(emptyAt: DateInput | null, now: DateInput, tz?: string): string | null {
  if (emptyAt === null) return null;
  const end = toDate(emptyAt);
  if (end.getTime() <= toDate(now).getTime()) return 'Carregue agora';
  // arredonda para a hora cheia mais próxima
  const rounded = new Date(Math.round(end.getTime() / 3_600_000) * 3_600_000);
  const diff = calendarDayDiff(rounded, now, tz);
  const hour = zonedParts(rounded, tz).hour;
  if (diff >= 7) return 'Dura mais de uma semana';
  const when =
    diff <= 0 ? 'hoje' : diff === 1 ? 'amanhã' : WEEKDAYS[zonedParts(rounded, tz).weekday]!.replace('-feira', '');
  return `Dura até ${when}, por volta ${aroundHour(hour)}`;
}

/** Mediana (null para lista vazia). */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Percentil p (0–100) por interpolação linear (null para lista vazia). */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const idx = (p / 100) * (s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo]! + (s[hi]! - s[lo]!) * (idx - lo);
}

/** Número com vírgula decimal: 3.8 → "3,8". */
export function formatDecimal(n: number, digits = 1): string {
  return n.toFixed(digits).replace('.', ',');
}

/** Telefone para exibição: "+5534999990000" → "(34) 99999-0000". */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return '';
  const d = e164.replace(/\D/g, '');
  const local = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return e164;
}

/** Normaliza um telefone brasileiro para E.164 (+55…). Números com "+" são mantidos. */
export function normalizePhone(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('55') && digits.length >= 12) return `+${digits}`;
  return `+55${digits}`;
}
