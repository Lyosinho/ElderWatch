/**
 * Conferência do arquivo de firmware no navegador, antes do envio (o servidor confere de novo):
 * extensão, tamanho da partição OTA, cabeçalho da imagem ESP32 (0xE9), chip ESP32-C3 e a marca
 * de versão gravada pelo firmware (`ELDERWATCH_FW_VERSION=x.y.z`). Também o envio com progresso.
 */
import { SEMVER_RE, type FirmwareRelease } from '@elderwatch/shared';
import { ApiError } from '../../api/client';

/** Partição de aplicação (OTA) do firmware: 0x1C0000 bytes. */
export const OTA_PARTITION_BYTES = 0x1c0000;
export const ESP32C3_CHIP_ID = 0x0005;
export const VERSION_MARKER = 'ELDERWATCH_FW_VERSION=';

export interface FirmwareInspection {
  ok: boolean;
  error: string | null;
  /** Versão encontrada no binário (null se não houver marca). */
  markerVersion: string | null;
  size: number;
}

/** "1,14 MB", "820 KB". */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

/** Versão no nome do arquivo: "elderwatch-1.0.4.bin", "firmware_v1.0.4.bin" → "1.0.4". */
export function versionFromFileName(name: string): string | null {
  const m = /(?:^|[^\d])v?(\d+\.\d+\.\d+)(?=[^\d]|$)/i.exec(name);
  return m && SEMVER_RE.test(m[1]!) ? m[1]! : null;
}

function findMarker(bytes: Uint8Array): string | null {
  const marker = Array.from(VERSION_MARKER, (c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= bytes.length - marker.length; i++) {
    for (let j = 0; j < marker.length; j++) if (bytes[i + j] !== marker[j]) continue outer;
    let v = '';
    for (let k = i + marker.length; k < bytes.length && v.length < 16; k++) {
      const ch = String.fromCharCode(bytes[k]!);
      if (!/[0-9.]/.test(ch)) break;
      v += ch;
    }
    return SEMVER_RE.test(v) ? v : null;
  }
  return null;
}

export function inspectFirmwareBytes(bytes: Uint8Array, fileName: string): FirmwareInspection {
  const size = bytes.length;
  const fail = (error: string): FirmwareInspection => ({ ok: false, error, markerVersion: null, size });
  if (!/\.bin$/i.test(fileName)) return fail('Escolha o arquivo .bin gerado pelo PlatformIO (firmware.bin).');
  if (size === 0) return fail('O arquivo está vazio.');
  if (size > OTA_PARTITION_BYTES) {
    return fail(`O arquivo tem ${formatBytes(size)} e passa do tamanho da partição (${formatBytes(OTA_PARTITION_BYTES)}).`);
  }
  if (size < 64 || bytes[0] !== 0xe9) return fail('Este arquivo não é um firmware de ESP32-C3.');
  const chipId = bytes[12]! | (bytes[13]! << 8);
  if (chipId !== ESP32C3_CHIP_ID) return fail('Este firmware foi compilado para outro chip, não para o ESP32-C3.');
  const markerVersion = findMarker(bytes);
  if (!markerVersion) return fail('O arquivo não tem a marca de versão do ElderWatch. Compile com o projeto firmware/.');
  return { ok: true, error: null, markerVersion, size };
}

export async function inspectFirmwareFile(file: File): Promise<FirmwareInspection> {
  if (!/\.bin$/i.test(file.name)) return { ...inspectFirmwareBytes(new Uint8Array(0), file.name), size: file.size };
  if (file.size > OTA_PARTITION_BYTES) {
    return {
      ok: false,
      error: `O arquivo tem ${formatBytes(file.size)} e passa do tamanho da partição (${formatBytes(OTA_PARTITION_BYTES)}).`,
      markerVersion: null,
      size: file.size,
    };
  }
  return inspectFirmwareBytes(new Uint8Array(await file.arrayBuffer()), file.name);
}

/** Confere a versão digitada contra a do binário. */
export function versionMismatch(typed: string, markerVersion: string | null): string | null {
  if (!markerVersion || typed.trim() === markerVersion) return null;
  return `A versão gravada no arquivo é ${markerVersion}, mas você informou ${typed.trim() || 'outra'}.`;
}

/**
 * Envia o firmware (multipart `version`, `notes`, `file`) com progresso. Usa XMLHttpRequest
 * porque o fetch ainda não informa o progresso do envio.
 */
export function uploadFirmwareXhr(
  input: { version: string; notes: string; file: File },
  onProgress: (fraction: number) => void,
): Promise<FirmwareRelease> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/firmware');
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'elderwatch');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new ApiError(0, 'network_error', 'Sem conexão com o servidor. Verifique a internet.'));
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve(data as FirmwareRelease);
        return;
      }
      const payload = (data ?? {}) as { error?: string; message?: string; details?: unknown };
      const fallback =
        xhr.status === 413 ? 'O arquivo é grande demais.' : xhr.status === 403 ? 'Só a equipe pode enviar firmware.' : 'Não foi possível enviar o firmware.';
      reject(new ApiError(xhr.status, payload.error ?? `http_${xhr.status}`, payload.message ?? fallback, payload.details));
    };
    const form = new FormData();
    form.set('version', input.version.trim());
    form.set('notes', input.notes.trim());
    form.set('file', input.file);
    xhr.send(form);
  });
}
