/**
 * Trechos brutos do sensor óptico enviados pela pulseira de bancada (docs/PROTOCOLO.md, seção 5),
 * para calibrar o estimador de batimentos com o sinal real do pulso. Ficam só em memória: os últimos
 * de cada pulseira, perdidos ao reiniciar o servidor.
 */
import type { PpgRawRequest } from '@elderwatch/shared';

const MAX_WINDOWS = 30;
const windows = new Map<string, (PpgRawRequest & { receivedAt: string })[]>();

export function rememberPpgRaw(deviceId: string, body: PpgRawRequest, now: Date): void {
  const list = windows.get(deviceId) ?? [];
  list.push({ ...body, receivedAt: now.toISOString() });
  windows.set(deviceId, list.slice(-MAX_WINDOWS));
}

export function ppgRawFor(deviceId: string): (PpgRawRequest & { receivedAt: string })[] {
  return windows.get(deviceId) ?? [];
}
