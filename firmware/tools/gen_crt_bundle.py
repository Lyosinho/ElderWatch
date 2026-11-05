#!/usr/bin/env python3
"""Gera certs/x509_crt_bundle.bin no formato do ESP-IDF (esp_crt_bundle).

O pacote contém as autoridades certificadoras raiz da Mozilla (o mesmo conjunto usado pelos
navegadores) e permite que a pulseira valide o HTTPS de qualquer servidor público (Let's Encrypt,
Google Trust Services, Amazon, DigiCert, Sectigo...), sem amarrar o firmware a um domínio.

Formato (ESP-IDF 4.4, components/mbedtls/esp_crt_bundle/gen_crt_bundle.py):
    u16 BE  quantidade de certificados
    repetido para cada certificado, em ordem crescente do "subject" em DER:
        u16 BE  tamanho do subject (DER)
        u16 BE  tamanho da chave pública (SubjectPublicKeyInfo em DER)
        subject (DER) + chave pública (DER)

Uso:
    python tools/gen_crt_bundle.py                 # baixa https://curl.se/ca/cacert.pem
    python tools/gen_crt_bundle.py --input ca.pem  # usa um arquivo local
Requer o pacote `cryptography` (pip install cryptography).
"""
import argparse
import struct
import sys
import urllib.request
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import serialization

MOZILLA_BUNDLE_URL = "https://curl.se/ca/cacert.pem"


def load_pem_certs(data: bytes):
    certs = []
    start_marker = b"-----BEGIN CERTIFICATE-----"
    end_marker = b"-----END CERTIFICATE-----"
    pos = 0
    while True:
        s = data.find(start_marker, pos)
        if s < 0:
            break
        e = data.find(end_marker, s)
        if e < 0:
            break
        block = data[s : e + len(end_marker)]
        try:
            certs.append(x509.load_pem_x509_certificate(block))
        except ValueError as exc:  # certificado ilegível: ignora com aviso
            print(f"aviso: certificado ignorado ({exc})", file=sys.stderr)
        pos = e + len(end_marker)
    return certs


def build_bundle(certs) -> bytes:
    entries = []
    seen = set()
    for crt in certs:
        subject = crt.subject.public_bytes()
        key = crt.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        if (subject, key) in seen:
            continue
        seen.add((subject, key))
        entries.append((subject, key))
    entries.sort(key=lambda e: e[0])  # o ESP-IDF faz busca binária pelo subject
    out = struct.pack(">H", len(entries))
    for subject, key in entries:
        out += struct.pack(">HH", len(subject), len(key)) + subject + key
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", help="arquivo PEM com as CAs (padrão: baixa o pacote da Mozilla)")
    ap.add_argument("--output", default=str(Path(__file__).resolve().parent.parent / "certs" / "x509_crt_bundle.bin"))
    args = ap.parse_args()

    if args.input:
        data = Path(args.input).read_bytes()
    else:
        print(f"baixando {MOZILLA_BUNDLE_URL} ...")
        with urllib.request.urlopen(MOZILLA_BUNDLE_URL, timeout=60) as resp:
            data = resp.read()
    certs = load_pem_certs(data)
    if not certs:
        print("nenhum certificado encontrado", file=sys.stderr)
        return 1
    bundle = build_bundle(certs)
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(bundle)
    print(f"{len(certs)} certificados -> {out} ({len(bundle)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
