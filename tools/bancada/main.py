"""Relogio sozinho na bateria: entra no Wi-Fi, le os sensores e serve a pagina ao vivo.

- Celular ou PC na mesma rede: abra http://<ip do relogio>/ no navegador (no hotspot do iPhone, 172.20.10.12).
  A pagina vem da pasta www/ e analisa o pulso no proprio aparelho, com as linhas cruas de /bruto.
- monitor.py --wifi do PC: conecta na porta 8766 e recebe as mesmas linhas que o cabo USB mandaria.
- atualizar.py do PC: troca os arquivos do programa e da pagina pela rede (/ota) e reinicia, sem cabo.
Pelo cabo, o monitor.py interrompe este programa (Ctrl+C) e roda o stream_sensores.py como antes.
"""
import asyncio
import binascii
import hashlib
import machine
import network
import os
import sys

from microdot import Microdot, Request, Response, send_file
from microdot.sse import with_sse

# Redes (nome, senha, ip fixo ou None para DHCP) e a senha da OTA ficam em segredos.py, fora do Git:
# copie segredos.exemplo.py para segredos.py e preencha.
try:
    from segredos import REDES, SENHA_OTA
except ImportError:
    REDES = ()
    SENHA_OTA = ""
NOME = "elderwatch"  # elderwatch.local
PORTA_PC = 8766
ESPERA_REDE_S = 10  # a rede de casa conecta em ~3,5 s; uma rede ausente nunca conecta
LIMITE_FILA = 600  # uns 4 s de linhas paradas: o aparelho sumiu sem fechar a conexao
FIXOS = ("vendor/", "painel/", "relogio.glb", "icone.png")  # mudam pouco: o navegador guarda por um dia
PROGRAMA = ("main.py", "stream_sensores.py", "sensores.py", "segredos.py")  # alem destes, so a pasta www/ se atualiza pela rede

wlan = network.WLAN(network.STA_IF)
assinantes = []  # uma fila de linhas por pagina ou monitor.py conectado
app = Microdot()
Request.max_content_length = 512 * 1024  # o maior arquivo da pagina tem ~290 KB; acima de 16 KB chega em pedacos
Response.send_file_buffer_size = 4096
Response.types_map.update({"glb": "model/gltf-binary", "woff2": "font/woff2"})


def enviar(linha):
    for fila in assinantes:
        if len(fila) < LIMITE_FILA:
            fila.append(linha)


def configurar_ip(ip):
    if ip:
        wlan.ifconfig(ip)
        return
    wlan.ifconfig("dhcp")


async def esperar_conexao(segundos):
    for _ in range(segundos * 4):
        if wlan.isconnected():
            return True
        await asyncio.sleep_ms(250)
    return False


async def manter_wifi():
    """Tenta as redes conhecidas em rodizio. Cada uma ganha ESPERA_REDE_S para conectar, porque o status() do
    driver nao avisa quando ainda esta tentando (fica 1000, ou com o erro da tentativa anterior). Conectada,
    fica nela; se cair e o proprio driver nao voltar nesse tempo, passa para a proxima."""
    indice = 0
    while True:
        nome, senha, ip = REDES[indice]
        try:
            wlan.disconnect()
            configurar_ip(ip)
            wlan.connect(nome, senha)
        except OSError as erro:
            print("wifi:", nome, erro)
        while await esperar_conexao(ESPERA_REDE_S):
            await asyncio.sleep(2)
        indice = (indice + 1) % len(REDES)


async def ler_sensores():
    while True:
        try:
            # importado aqui: um stream_sensores com defeito para so os sensores, e o Wi-Fi segue para consertar pela rede
            import stream_sensores
            sensores = stream_sensores.Sensores(enviar)
            while True:
                sensores.passo()
                await asyncio.sleep_ms(20)
        except Exception as erro:  # sem o PC para reiniciar, um erro de I2C deixaria o SOS morto; o Ctrl+C passa direto
            sys.print_exception(erro)
            await asyncio.sleep(1)


async def cliente_pc(leitor, escritor):
    fila = []
    assinantes.append(fila)
    try:
        while len(fila) < LIMITE_FILA:
            await asyncio.sleep_ms(50)
            if fila:
                dados = "\n".join(fila) + "\n"
                fila.clear()
                escritor.write(dados.encode())
                await escritor.drain()
    except OSError:
        pass
    finally:
        assinantes.remove(fila)
        escritor.close()


def arquivo(caminho):
    """Tudo em www/ fica gzipado: cabe mais na flash, chega mais rapido e o navegador descompacta sozinho."""
    try:
        os.stat("www/" + caminho + ".gz")
    except OSError:
        return "", 404
    fixo = any(caminho.startswith(prefixo) for prefixo in FIXOS)
    return send_file("www/" + caminho, compressed=True, file_extension=".gz", max_age=86400 if fixo else 0)


@app.route("/")
async def inicio(request):
    return arquivo("ao-vivo.html")


@app.route("/bruto")
@with_sse
async def bruto(request, sse):
    """Linhas cruas para a pagina, juntadas com ';' porque o SSE do Microdot nao aceita quebra de linha."""
    fila = []
    assinantes.append(fila)
    try:
        # sse.queue cresce se o aparelho parar de ler (tela bloqueada): passou de 1 s parado, fecha
        while len(fila) < LIMITE_FILA and len(sse.queue) < 10:
            await asyncio.sleep_ms(100)
            if fila:
                dados = ";".join(fila)
                fila.clear()
                await sse.send(dados)
    finally:
        assinantes.remove(fila)


def autorizado(request):
    # sem senha configurada, a OTA fica fechada (um cabeçalho ausente não pode valer como senha vazia)
    return bool(SENHA_OTA) and request.headers.get("X-Senha") == SENHA_OTA


def atualizavel(caminho):
    return ".." not in caminho and (caminho in PROGRAMA or caminho.startswith("www/"))


def criar_pastas(caminho):
    pasta = ""
    for parte in caminho.split("/")[:-1]:
        pasta += parte
        try:
            os.mkdir(pasta)
        except OSError:  # ja existe
            pass
        pasta += "/"


def arquivos_da_pasta(pasta):
    for nome, tipo, *_ in os.ilistdir(pasta):
        caminho = pasta + "/" + nome
        if tipo == 0x4000:
            yield from arquivos_da_pasta(caminho)
        else:
            yield caminho


async def resumo(caminho):
    sha1 = hashlib.sha1()
    with open(caminho, "rb") as arquivo:
        while True:
            pedaco = arquivo.read(4096)
            if not pedaco:
                break
            sha1.update(pedaco)
            await asyncio.sleep_ms(0)  # um arquivo grande nao pode segurar o laco dos sensores
    return binascii.hexlify(sha1.digest()).decode()


@app.get("/ota/hashes")
async def ota_hashes(request):
    """sha1 de cada arquivo atualizavel, para o atualizar.py mandar so o que mudou."""
    if not autorizado(request):
        return "", 403
    resumos = {}
    for caminho in [c for c in PROGRAMA if c in os.listdir()] + list(arquivos_da_pasta("www")):
        resumos[caminho] = await resumo(caminho)
    return resumos


@app.put("/ota/<path:caminho>")
async def ota_receber(request, caminho):
    """Grava ao lado e so troca o arquivo se ele chegou inteiro: uma queda no meio nao deixa programa cortado."""
    if not autorizado(request) or not atualizavel(caminho):
        return "", 403
    criar_pastas(caminho)
    recebidos = 0
    with open(caminho + ".novo", "wb") as destino:
        # le so o tamanho anunciado: acima de 16 KB o Microdot entrega a conexao crua, e ler alem dele trava
        while recebidos < request.content_length:
            pedaco = await request.stream.read(min(4096, request.content_length - recebidos))
            if not pedaco:
                break
            destino.write(pedaco)
            recebidos += len(pedaco)
    if recebidos != request.content_length:
        os.remove(caminho + ".novo")
        return "chegou cortado", 400
    os.rename(caminho + ".novo", caminho)
    return "ok"


async def reiniciar_logo():
    await asyncio.sleep_ms(500)  # deixa a resposta sair antes
    machine.reset()


@app.post("/ota/reiniciar")
async def ota_reiniciar(request):
    if not autorizado(request):
        return "", 403
    asyncio.create_task(reiniciar_logo())
    return "reiniciando"


@app.route("/<path:caminho>")
async def estatico(request, caminho):
    if ".." in caminho:
        return "", 404
    return arquivo(caminho)


async def principal():
    network.hostname(NOME)
    wlan.active(True)
    asyncio.create_task(manter_wifi())
    asyncio.create_task(ler_sensores())
    servidor_pc = await asyncio.start_server(cliente_pc, "0.0.0.0", PORTA_PC)
    await app.start_server(port=80)
    servidor_pc.close()


asyncio.run(principal())
