"""Atualiza o relogio pelo Wi-Fi, sem cabo: manda so os arquivos que mudaram, reinicia e confere se ele voltou.

Uso: python atualizar.py [ENDERECO]   (padrao 192.168.24.23, o relogio na rede de casa; o PC tem que estar na
     mesma rede, entao deixe o hotspot do iPhone desligado, senao o relogio entra nele)
Antes de mandar, remonta a www/ (montar_www.py) e confere a sintaxe dos .py com o mpy-cross: um main.py
quebrado so se conserta pelo cabo.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

AQUI = pathlib.Path(__file__).resolve().parent
PROGRAMA = ["main.py", "stream_sensores.py", "sensores.py", "segredos.py"]
SENHA = re.search(r'^SENHA_OTA = "([^"]+)"', (AQUI / "segredos.py").read_text(encoding="utf-8"), re.M).group(1)
ENDERECO = sys.argv[1] if len(sys.argv) > 1 else "192.168.24.23"


def pedir(metodo, caminho, dados=None, espera=30):
    pedido = urllib.request.Request("http://%s/ota/%s" % (ENDERECO, caminho), data=dados, method=metodo,
                                    headers={"X-Senha": SENHA})
    with urllib.request.urlopen(pedido, timeout=espera) as resposta:
        return resposta.read()


def conferir_sintaxe():
    with tempfile.TemporaryDirectory() as pasta:
        for nome in PROGRAMA:
            subprocess.run([sys.executable, "-m", "mpy_cross", "-o", str(pathlib.Path(pasta) / "teste.mpy"),
                            str(AQUI / nome)], check=True)


def arquivos_locais():
    caminhos = {nome: AQUI / nome for nome in PROGRAMA}
    caminhos.update({p.relative_to(AQUI).as_posix(): p for p in (AQUI / "www").rglob("*.gz")})
    return caminhos


def resumos_locais(caminhos):
    return {nome: hashlib.sha1(caminho.read_bytes()).hexdigest() for nome, caminho in caminhos.items()}


def esperar_voltar(segundos=90):
    """O relogio tenta o hotspot antes da rede de casa, entao leva uns 30 s para voltar."""
    prazo = time.time() + segundos
    while time.time() < prazo:
        try:
            return json.loads(pedir("GET", "hashes", espera=10))
        except OSError:
            time.sleep(2)
    sys.exit("O relogio nao voltou em %d s. Se nao aparecer na rede, precisa do cabo." % segundos)


subprocess.run([sys.executable, str(AQUI / "montar_www.py")], check=True)
conferir_sintaxe()
caminhos = arquivos_locais()
locais = resumos_locais(caminhos)
na_placa = json.loads(pedir("GET", "hashes"))
mudaram = [nome for nome in locais if na_placa.get(nome) != locais[nome]]
if not mudaram:
    sys.exit("Nada mudou: o relogio ja esta com tudo.")
for nome in mudaram:
    inicio = time.time()
    pedir("PUT", nome, caminhos[nome].read_bytes(), espera=120)
    print("enviado %-50s %6.1f KB em %.1f s" % (nome, caminhos[nome].stat().st_size / 1024, time.time() - inicio))
pedir("POST", "reiniciar")
print("Reiniciando o relogio...")
time.sleep(3)
depois = esperar_voltar()
faltando = [nome for nome in mudaram if depois.get(nome) != locais[nome]]
if faltando:
    sys.exit("Voltou, mas estes nao bateram: %s" % ", ".join(faltando))
print("Pronto: %d arquivo(s) atualizado(s) e o relogio voltou." % len(mudaram))
