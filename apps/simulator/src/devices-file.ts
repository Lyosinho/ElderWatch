/**
 * Arquivo de várias pulseiras (`--devices pulseiras.json`):
 *
 * {
 *   "api": "http://localhost:3000",
 *   "devices": [
 *     { "serial": "EW-0001", "token": "ewd.EW-0001.…", "name": "Maria Aparecida", "hrBase": 74, "battery": 64, "ssid": "Souza_Casa" }
 *   ]
 * }
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { DEVICE_SERIAL_RE, DEVICE_TOKEN_RE, SEMVER_RE } from '@elderwatch/shared';
import { writeJsonAtomic } from './event-queue.js';

export const OTA_FAIL_MODES = ['none', 'self-test', 'download', 'corrupt'] as const;

export const deviceEntrySchema = z.object({
  serial: z.string().regex(DEVICE_SERIAL_RE).optional(),
  token: z.string().regex(DEVICE_TOKEN_RE, 'Token fora do formato ewd.<serial>.<segredo>'),
  name: z.string().max(80).optional(),
  fw: z.string().regex(SEMVER_RE).optional(),
  hrBase: z.number().min(40).max(130).optional(),
  spo2Base: z.number().min(85).max(100).optional(),
  battery: z.number().min(0).max(100).optional(),
  drain: z.number().min(0).max(100).optional(),
  charging: z.boolean().optional(),
  ssid: z.string().max(32).optional(),
  rssi: z.number().int().min(-100).max(-20).optional(),
  onWrist: z.boolean().optional(),
  otaFail: z.enum(OTA_FAIL_MODES).optional(),
  seed: z.number().int().optional(),
  exercise: z.boolean().optional(),
});
export type DeviceEntry = z.infer<typeof deviceEntrySchema>;

export const devicesFileSchema = z.object({
  api: z.string().optional(),
  devices: z.array(deviceEntrySchema).min(1, 'O arquivo precisa ter pelo menos uma pulseira'),
});
export type DevicesFile = z.infer<typeof devicesFileSchema>;

export function loadDevicesFile(file: string): DevicesFile {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Não foi possível ler ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = devicesFileSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`).join('; ');
    throw new Error(`Arquivo de pulseiras inválido (${file}): ${msg}`);
  }
  return parsed.data;
}

/** Inclui ou atualiza (pelo número de série) uma pulseira no arquivo, criando-o se preciso. */
export function upsertDevicesFile(file: string, entry: DeviceEntry & { serial: string }, api?: string): DevicesFile {
  let current: DevicesFile = { devices: [] };
  if (fs.existsSync(file)) current = loadDevicesFile(file);
  const devices = current.devices.filter((d) => (d.serial ?? serialOf(d.token)) !== entry.serial);
  const previous = current.devices.find((d) => (d.serial ?? serialOf(d.token)) === entry.serial);
  devices.push({ ...previous, ...entry });
  devices.sort((a, b) => (a.serial ?? '').localeCompare(b.serial ?? ''));
  const apiUrl = api ?? current.api;
  const next: DevicesFile = { ...(apiUrl ? { api: apiUrl } : {}), devices };
  writeJsonAtomic(path.resolve(file), next);
  return next;
}

function serialOf(token: string): string | undefined {
  return DEVICE_TOKEN_RE.exec(token)?.[1];
}
