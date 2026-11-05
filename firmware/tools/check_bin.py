#!/usr/bin/env python3
"""Confere um firmware.bin antes de publicá-lo no painel (as mesmas checagens do servidor).

  * byte mágico 0xE9 (imagem de aplicação do ESP-IDF)
  * chip de destino ESP32-C3 (chip_id 0x0005 no cabeçalho estendido)
  * cabe na partição de aplicação (0x1C0000 = 1.835.008 bytes)
  * contém o marcador "ELDERWATCH_FW_VERSION=x.y.z" e mostra a versão e o SHA-256

Uso: python tools/check_bin.py .pio/build/esp32c3/firmware.bin [--expect 1.0.4]
"""
import argparse
import hashlib
import re
import struct
import sys

APP_PARTITION_SIZE = 0x1C0000
CHIP_ESP32C3 = 0x0005


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("bin")
    ap.add_argument("--expect", help="versão esperada (x.y.z)")
    args = ap.parse_args()

    data = open(args.bin, "rb").read()
    problems = []
    if len(data) < 24 or data[0] != 0xE9:
        problems.append("não começa com o byte mágico 0xE9")
    chip = struct.unpack_from("<H", data, 12)[0] if len(data) >= 14 else -1
    if chip != CHIP_ESP32C3:
        problems.append(f"chip_id {chip:#06x} (esperado 0x0005, ESP32-C3)")
    if len(data) > APP_PARTITION_SIZE:
        problems.append(f"{len(data)} bytes não cabem na partição de {APP_PARTITION_SIZE} bytes")
    m = re.search(rb"ELDERWATCH_FW_VERSION=(\d+\.\d+\.\d+)", data)
    version = m.group(1).decode() if m else None
    if not version:
        problems.append("marcador ELDERWATCH_FW_VERSION ausente")
    elif args.expect and version != args.expect:
        problems.append(f"versão {version} difere da esperada {args.expect}")

    print(f"arquivo : {args.bin}")
    print(f"tamanho : {len(data)} bytes ({len(data) / APP_PARTITION_SIZE:.1%} da partição)")
    print(f"chip    : {chip:#06x}")
    print(f"versão  : {version}")
    print(f"sha256  : {hashlib.sha256(data).hexdigest()}")
    if problems:
        for p in problems:
            print(f"ERRO: {p}")
        return 1
    print("OK: imagem válida para a pulseira")
    return 0


if __name__ == "__main__":
    sys.exit(main())
