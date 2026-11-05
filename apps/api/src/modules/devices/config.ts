/**
 * Configuração efetiva de uma pulseira: padrão do protocolo + ajustes da própria pulseira.
 */
import { DEFAULT_DEVICE_CONFIG, deviceConfigSchema, type DeviceConfig, type DeviceUpdate } from '@elderwatch/shared';
import type { DeviceRow } from '../../db/schema.js';
import { badRequest } from '../../errors.js';

type Overrides = Partial<Omit<DeviceConfig, 'version' | 'fall'>> & { fall?: Partial<DeviceConfig['fall']> };

export function effectiveConfig(device: Pick<DeviceRow, 'config' | 'configVersion'>): DeviceConfig {
  const o = (device.config ?? {}) as Overrides;
  return {
    ...DEFAULT_DEVICE_CONFIG,
    ...o,
    fall: { ...DEFAULT_DEVICE_CONFIG.fall, ...(o.fall ?? {}) },
    version: device.configVersion,
  };
}

/** Junta novos ajustes aos atuais e valida o resultado. */
export function mergeOverrides(current: Record<string, unknown>, patch: NonNullable<DeviceUpdate['config']>): Overrides {
  const cur = current as Overrides;
  const next: Overrides = { ...cur, ...patch, fall: { ...(cur.fall ?? {}), ...(patch.fall ?? {}) } };
  if (next.fall && Object.keys(next.fall).length === 0) delete next.fall;
  const check = deviceConfigSchema.safeParse(effectiveConfig({ config: next as Record<string, unknown>, configVersion: 1 }));
  if (!check.success) throw badRequest('invalid_config', 'Configuração inválida para a pulseira.', check.error.issues);
  return next;
}
