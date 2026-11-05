/**
 * Textos das telas de pulseiras: resumo do subtítulo, situação, bateria e último sinal.
 * Funções puras (testadas em deviceText.test.ts).
 */
import { de, DEFAULTS, formatAgo, type DeviceState, type DeviceSummary, type ElderRef } from '@elderwatch/shared';
import type { BadgeTone } from '../../components/Badge/Badge';

/** "da Helena", "do José" ou "EW-0004" (sem vínculo). */
export function deviceOwner(d: { serial: string; elder: ElderRef | null }): string {
  return d.elder ? `${de(d.elder.pronoun)} ${d.elder.shortName}` : d.serial;
}

/** "A pulseira da Helena" / "A pulseira EW-0004". */
export function devicePhrase(d: { serial: string; elder: ElderRef | null }): string {
  return d.elder ? `A pulseira ${deviceOwner(d)}` : `A pulseira ${d.serial}`;
}

export function isLowBattery(d: Pick<DeviceState, 'batteryPct' | 'charging'>): boolean {
  return d.batteryPct !== null && d.batteryPct <= DEFAULTS.batteryLowPct && d.charging !== true;
}

/** Situação da pulseira no selo: Ativa (verde), Teste (roxo), Inativa / Sem vínculo (neutro). */
export function deviceStatusBadge(d: Pick<DeviceSummary, 'status' | 'testMode' | 'elder'>): { label: string; tone: BadgeTone } {
  if (d.status === 'unassigned' || !d.elder) return { label: 'Sem vínculo', tone: 'neutral' };
  if (d.status === 'inactive') return { label: 'Inativa', tone: 'neutral' };
  if (d.testMode) return { label: 'Teste', tone: 'purple' };
  return { label: 'Ativa', tone: 'green' };
}

/** Rótulo acima da barra de bateria, como no card "Agora": Bateria / Carregar hoje / Carregando. */
export function batteryLabel(d: Pick<DeviceState, 'batteryPct' | 'charging'>): string {
  if (d.batteryPct === null) return 'Sem leitura';
  if (d.charging) return 'Carregando';
  return isLowBattery(d) ? 'Carregar hoje' : 'Bateria';
}

/** "há 12 s", "Sem sinal há 12 min" (roxo) ou "Nunca se conectou". */
export function lastSignal(d: Pick<DeviceState, 'lastSeenAt' | 'online'>, now: number): { text: string; attention: boolean } {
  if (!d.lastSeenAt) return { text: 'Nunca se conectou', attention: false };
  const ago = formatAgo(now - Date.parse(d.lastSeenAt));
  return d.online ? { text: ago, attention: false } : { text: `Sem sinal ${ago}`, attention: true };
}

/** Ordena versões semver (crescente). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const joinPt = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;

const capitalizeFirst = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Frases de atenção, da mais urgente para a menos urgente. */
export function attentionItems(devices: DeviceSummary[], now: number): Array<{ deviceId: string; text: string }> {
  const out: Array<{ order: number; deviceId: string; text: string }> = [];
  for (const d of devices) {
    if (d.status !== 'active') continue;
    if (d.lastSeenAt && !d.online) {
      out.push({ order: 0, deviceId: d.id, text: `${devicePhrase(d)} está sem sinal ${formatAgo(now - Date.parse(d.lastSeenAt))}.` });
    } else if (isLowBattery(d)) {
      out.push({ order: 1, deviceId: d.id, text: `${devicePhrase(d)} precisa carregar.` });
    } else if (d.onWrist === false && d.charging !== true) {
      out.push({ order: 2, deviceId: d.id, text: `${devicePhrase(d)} está fora do pulso.` });
    }
    const job = d.activeOtaJob;
    if (job && ['offered', 'downloading', 'installing', 'rebooting'].includes(job.status)) {
      out.push({ order: 3, deviceId: d.id, text: `${devicePhrase(d)} está atualizando para a versão ${job.release.version}.` });
    }
  }
  return out.sort((a, b) => a.order - b.order).map(({ deviceId, text }) => ({ deviceId, text }));
}

/** Frase de contagem: "3 pulseiras ativas, todas na versão 1.0.3. 1 sem vínculo." */
export function countSentence(devices: DeviceSummary[]): string {
  const active = devices.filter((d) => d.status === 'active');
  const unassigned = devices.filter((d) => d.status === 'unassigned' || !d.elder).length;
  const inactive = devices.filter((d) => d.status === 'inactive' && d.elder).length;
  const versions = [...new Set(active.map((d) => d.fwVersion).filter((v): v is string => !!v))].sort(compareVersions);
  const parts: string[] = [];
  if (active.length === 0) {
    parts.push('Nenhuma pulseira ativa.');
  } else {
    const head = active.length === 1 ? '1 pulseira ativa' : `${active.length} pulseiras ativas`;
    if (versions.length === 0) parts.push(`${head}.`);
    else if (versions.length === 1) parts.push(active.length === 1 ? `${head}, na versão ${versions[0]}.` : `${head}, todas na versão ${versions[0]}.`);
    else parts.push(`${head}, nas versões ${joinPt(versions)}.`);
  }
  const extra: string[] = [];
  if (unassigned) extra.push(`${unassigned} sem vínculo`);
  if (inactive) extra.push(inactive === 1 ? '1 inativa' : `${inactive} inativas`);
  if (extra.length) parts.push(`${capitalizeFirst(joinPt(extra))}.`);
  return parts.join(' ');
}

/**
 * Subtítulo da tela Pulseiras: prioriza o que exige atenção ("A pulseira da Helena precisa
 * carregar.") e completa com a contagem e as versões.
 */
export function devicesSubtitle(devices: DeviceSummary[], now: number, isAdmin: boolean): string {
  if (devices.length === 0) {
    return isAdmin ? 'Nenhuma pulseira cadastrada ainda.' : 'Nenhuma pulseira vinculada às pessoas que você acompanha.';
  }
  const attention = attentionItems(devices, now);
  const count = countSentence(devices);
  if (attention.length === 0) return count;
  if (attention.length === 1) return `${attention[0]!.text} ${count}`;
  if (attention.length === 2) return `${attention[0]!.text} ${attention[1]!.text}`;
  const distinct = new Set(attention.map((a) => a.deviceId)).size;
  return `${distinct} pulseiras precisam de atenção. ${attention[0]!.text}`;
}
