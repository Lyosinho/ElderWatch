import { describe, expect, it } from 'vitest';
import { formatBytes, inspectFirmwareBytes, OTA_PARTITION_BYTES, versionFromFileName, versionMismatch } from './firmwareFile';

/** Imagem mínima no formato do ESP32-C3 com a marca de versão. */
function image(opts: { magic?: number; chip?: number; marker?: string | null; size?: number } = {}): Uint8Array {
  const size = opts.size ?? 4096;
  const b = new Uint8Array(size);
  b[0] = opts.magic ?? 0xe9;
  const chip = opts.chip ?? 0x0005;
  b[12] = chip & 0xff;
  b[13] = chip >> 8;
  const marker = opts.marker === undefined ? 'ELDERWATCH_FW_VERSION=1.0.4' : opts.marker;
  if (marker) for (let i = 0; i < marker.length; i++) b[1000 + i] = marker.charCodeAt(i);
  return b;
}

describe('conferência do firmware no navegador', () => {
  it('aceita uma imagem válida e lê a versão gravada', () => {
    expect(inspectFirmwareBytes(image(), 'firmware.bin')).toEqual({ ok: true, error: null, markerVersion: '1.0.4', size: 4096 });
  });

  it('recusa arquivo que não é .bin', () => {
    expect(inspectFirmwareBytes(image(), 'firmware.elf').error).toBe('Escolha o arquivo .bin gerado pelo PlatformIO (firmware.bin).');
  });

  it('recusa cabeçalho que não é de ESP32', () => {
    expect(inspectFirmwareBytes(image({ magic: 0x7f }), 'firmware.bin').error).toBe('Este arquivo não é um firmware de ESP32-C3.');
  });

  it('recusa imagem de outro chip', () => {
    expect(inspectFirmwareBytes(image({ chip: 0x0009 }), 'firmware.bin').error).toBe(
      'Este firmware foi compilado para outro chip, não para o ESP32-C3.',
    );
  });

  it('exige a marca de versão do ElderWatch', () => {
    expect(inspectFirmwareBytes(image({ marker: null }), 'firmware.bin').ok).toBe(false);
  });

  it('recusa arquivo maior que a partição', () => {
    const r = inspectFirmwareBytes(image({ size: OTA_PARTITION_BYTES + 1 }), 'firmware.bin');
    expect(r.error).toBe('O arquivo tem 1,75 MB e passa do tamanho da partição (1,75 MB).');
  });

  it('lê a versão do nome do arquivo', () => {
    expect(versionFromFileName('elderwatch-1.0.4.bin')).toBe('1.0.4');
    expect(versionFromFileName('firmware_v1.0.12.bin')).toBe('1.0.12');
    expect(versionFromFileName('firmware.bin')).toBeNull();
  });

  it('aponta versão digitada diferente da gravada', () => {
    expect(versionMismatch('1.0.5', '1.0.4')).toBe('A versão gravada no arquivo é 1.0.4, mas você informou 1.0.5.');
    expect(versionMismatch('1.0.4', '1.0.4')).toBeNull();
  });

  it('formata tamanhos', () => {
    expect(formatBytes(1_199_680)).toBe('1,14 MB');
    expect(formatBytes(820 * 1024)).toBe('820 KB');
  });
});
