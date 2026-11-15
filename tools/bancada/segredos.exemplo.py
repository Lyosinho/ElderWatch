"""Modelo dos segredos da pulseira de teste. Copie para segredos.py (fica fora do Git) e preencha."""

# O hotspot do iPhone usa sempre a sub-rede 172.20.10.0/28; IP fixo para o endereço não mudar na apresentação.
HOTSPOT = ("172.20.10.12", "255.255.255.240", "172.20.10.1", "172.20.10.1")
# (nome, senha, ip fixo ou None para DHCP), na ordem em que a pulseira tenta. O iPhone costuma pôr
# apóstrofo tipográfico no nome do hotspot; se for o caso, repita a rede com as duas grafias.
REDES = (
    ("Nome do hotspot", "senha-do-hotspot", HOTSPOT),
    ("Rede de casa", "senha-de-casa", None),
)

# o atualizar.py lê daqui; sem ela, qualquer um na rede trocaria o programa
SENHA_OTA = "troque-por-uma-senha-longa"
