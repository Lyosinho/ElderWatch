"""Grava N segundos das linhas cruas do relogio (p,vermelho,ir / a,ms,x,y,z / t / b / s) direto pelo Wi-Fi."""
import socket, sys, time
endereco, duracao, saida = sys.argv[1], float(sys.argv[2]), sys.argv[3]
conexao = socket.create_connection((endereco, 8766), timeout=15)
inicio, dados = time.time(), b""
while time.time() - inicio < duracao:
    dados += conexao.recv(65536)
conexao.close()
linhas = dados.decode("utf-8", "replace").splitlines()[1:-1]  # descarta pontas cortadas
open(saida, "w", encoding="utf-8").write("\n".join(linhas) + "\n")
contagem = {}
for linha in linhas:
    contagem[linha[:1]] = contagem.get(linha[:1], 0) + 1
print("gravadas %d linhas em %.0f s: %s -> %s" % (len(linhas), time.time() - inicio, contagem, saida))
