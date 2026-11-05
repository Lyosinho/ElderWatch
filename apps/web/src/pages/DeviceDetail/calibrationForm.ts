/**
 * Formulário de calibração da detecção (configuração da pulseira, PROTOCOLO.md seção 1).
 * Converte a configuração em campos de texto (vírgula decimal) e de volta no PATCH com só os
 * valores alterados, validando com o esquema do contrato.
 */
import { deviceConfigSchema, DEFAULT_DEVICE_CONFIG, type DeviceConfig, type DeviceUpdate } from '@elderwatch/shared';

type FallKey = keyof DeviceConfig['fall'];
type TopKey = Exclude<keyof DeviceConfig, 'fall' | 'version'>;
export type ConfigFieldKey = `fall.${FallKey}` | TopKey;

export interface ConfigField {
  key: ConfigFieldKey;
  label: string;
  unit: string;
  /** Casas decimais aceitas (0 = inteiro). */
  decimals: number;
  help?: string;
  group: 'fall' | 'button' | 'timing';
}

export const CONFIG_GROUPS: Array<{ id: ConfigField['group']; title: string; description: string }> = [
  {
    id: 'fall',
    title: 'Detecção de queda',
    description: 'Queda livre, impacto e imobilidade depois do impacto (sem giroscópio). Calibre com as quedas simuladas.',
  },
  { id: 'button', title: 'Botão e janela de cancelamento', description: 'Como o idoso aciona e cancela o pedido de ajuda.' },
  { id: 'timing', title: 'Comunicação e medições', description: 'Intervalos que mais pesam na bateria (RNF05).' },
];

export const CONFIG_FIELDS: ConfigField[] = [
  { key: 'fall.impactG', label: 'Impacto mínimo', unit: 'g', decimals: 2, group: 'fall', help: 'Pico que conta como impacto depois da queda livre. Padrão: 2,5 g.' },
  { key: 'fall.freeFallG', label: 'Queda livre abaixo de', unit: 'g', decimals: 2, group: 'fall', help: 'Aceleração total abaixo deste valor indica queda livre.' },
  { key: 'fall.freeFallMinMs', label: 'Queda livre por pelo menos', unit: 'ms', decimals: 0, group: 'fall' },
  { key: 'fall.impactWindowMs', label: 'Janela até o impacto', unit: 'ms', decimals: 0, group: 'fall', help: 'Tempo máximo entre a queda livre e o impacto.' },
  { key: 'fall.settleMs', label: 'Espera após o impacto', unit: 'ms', decimals: 0, group: 'fall' },
  { key: 'fall.stillCheckMs', label: 'Imobilidade por', unit: 'ms', decimals: 0, group: 'fall', help: 'Quanto tempo parada para confirmar a queda.' },
  { key: 'fall.stillMaxDevG', label: 'Variação máxima parada', unit: 'g', decimals: 2, group: 'fall' },
  { key: 'fall.noFreeFallImpactG', label: 'Impacto sem queda livre', unit: 'g', decimals: 2, group: 'fall', help: 'Impacto que conta mesmo sem queda livre (ex.: desmaio).' },
  { key: 'fall.minOrientationDeg', label: 'Mudança mínima de posição', unit: '°', decimals: 0, group: 'fall', help: '0 desliga a exigência.' },
  { key: 'sosHoldMs', label: 'Segurar o SOS por', unit: 'ms', decimals: 0, group: 'button', help: '0 aciona com um toque simples.' },
  { key: 'cancelWindowS', label: 'Janela de cancelamento', unit: 's', decimals: 0, group: 'button', help: 'A regra do sistema (RN01) é 15 s.' },
  { key: 'telemetryS', label: 'Telemetria a cada', unit: 's', decimals: 0, group: 'timing' },
  { key: 'readingEveryS', label: 'Medição de rotina a cada', unit: 's', decimals: 0, group: 'timing', help: '600 s = uma média a cada 10 minutos.' },
  { key: 'readingWindowS', label: 'Duração de cada medição', unit: 's', decimals: 0, group: 'timing' },
  { key: 'alertReadingS', label: 'Leitura durante alerta a cada', unit: 's', decimals: 0, group: 'timing' },
  { key: 'offlineVibrateMin', label: 'Vibrar sem rede a cada', unit: 'min', decimals: 0, group: 'timing', help: '0 desliga o aviso (RF08).' },
];

export type ConfigFormState = Record<ConfigFieldKey, string>;
export type ConfigFormErrors = Partial<Record<ConfigFieldKey, string>>;

function readValue(c: Pick<DeviceConfig, TopKey | 'fall'>, key: ConfigFieldKey): number {
  if (key.startsWith('fall.')) return c.fall[key.slice(5) as FallKey];
  return c[key as TopKey];
}

/** Número em português: 2.5 → "2,5"; inteiros sem casas. */
export function formatConfigNumber(n: number, decimals: number): string {
  if (decimals === 0) return String(Math.round(n));
  return String(Number(n.toFixed(decimals))).replace('.', ',');
}

/** Lê "2,5", "2.5" ou " 2 " (null se não for número). */
export function parseConfigNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

export function configToForm(c: Pick<DeviceConfig, TopKey | 'fall'>): ConfigFormState {
  const out = {} as ConfigFormState;
  for (const f of CONFIG_FIELDS) out[f.key] = formatConfigNumber(readValue(c, f.key), f.decimals);
  return out;
}

export type ConfigPatchResult =
  | { ok: true; patch: NonNullable<DeviceUpdate['config']> | null }
  | { ok: false; errors: ConfigFormErrors };

/**
 * Valida o formulário com o esquema do contrato e devolve só o que mudou em relação à
 * configuração atual (`null` = nada mudou).
 */
export function formToConfigPatch(form: ConfigFormState, current: DeviceConfig): ConfigPatchResult {
  const errors: ConfigFormErrors = {};
  const next: DeviceConfig = { ...current, fall: { ...current.fall } };
  for (const f of CONFIG_FIELDS) {
    const n = parseConfigNumber(form[f.key] ?? '');
    if (n === null) {
      errors[f.key] = 'Informe um número.';
      continue;
    }
    if (f.decimals === 0 && !Number.isInteger(n)) {
      errors[f.key] = 'Use um número inteiro.';
      continue;
    }
    if (f.key.startsWith('fall.')) next.fall[f.key.slice(5) as FallKey] = n;
    else next[f.key as TopKey] = n;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const check = deviceConfigSchema.safeParse(next);
  if (!check.success) {
    for (const issue of check.error.issues) {
      const key = (issue.path[0] === 'fall' ? `fall.${String(issue.path[1])}` : String(issue.path[0])) as ConfigFieldKey;
      if (errors[key]) continue;
      const field = CONFIG_FIELDS.find((f) => f.key === key);
      const min = 'minimum' in issue ? Number(issue.minimum) : null;
      const max = 'maximum' in issue ? Number(issue.maximum) : null;
      const unit = field ? ` ${field.unit}` : '';
      errors[key] =
        issue.code === 'too_small' && min !== null
          ? `Use pelo menos ${formatConfigNumber(min, field?.decimals ?? 2)}${unit}.`
          : issue.code === 'too_big' && max !== null
            ? `Use no máximo ${formatConfigNumber(max, field?.decimals ?? 2)}${unit}.`
            : 'Valor fora da faixa aceita.';
    }
    return { ok: false, errors };
  }

  const patch: NonNullable<DeviceUpdate['config']> = {};
  const fallPatch: Partial<DeviceConfig['fall']> = {};
  for (const f of CONFIG_FIELDS) {
    const before = readValue(current, f.key);
    const after = readValue(next, f.key);
    if (Math.abs(before - after) < 1e-9) continue;
    if (f.key.startsWith('fall.')) fallPatch[f.key.slice(5) as FallKey] = after;
    else (patch as Record<string, number>)[f.key] = after;
  }
  if (Object.keys(fallPatch).length > 0) patch.fall = fallPatch;
  return { ok: true, patch: Object.keys(patch).length > 0 ? patch : null };
}

/** Valores de fábrica (DEFAULT_DEVICE_CONFIG) no formato do formulário. */
export function defaultConfigForm(): ConfigFormState {
  return configToForm(DEFAULT_DEVICE_CONFIG);
}

/** Lista dos campos que diferem do padrão (para o aviso "3 limiares fora do padrão"). */
export function changedFromDefault(c: DeviceConfig): ConfigFieldKey[] {
  return CONFIG_FIELDS.filter((f) => Math.abs(readValue(c, f.key) - readValue(DEFAULT_DEVICE_CONFIG, f.key)) > 1e-9).map((f) => f.key);
}
