# Bancada: firmware de teste do protótipo

Firmware em MicroPython para testar o protótipo sem o servidor. A pulseira entra no Wi-Fi, lê os
sensores e serve uma página ao vivo com pulso, oxigenação, ritmo e movimento. Foi com ele que a
montagem e a leitura do pulso foram validadas. **Não é o firmware oficial**: esse é o de
[`firmware/`](../../firmware) (C++), que é o que fala com o servidor e o painel.

## Na placa

| Arquivo | O que faz |
|---|---|
| `main.py` | entra no Wi-Fi e serve a página ao vivo (`/`), as linhas cruas (`/bruto`), a porta 8766 do `monitor.py` e a atualização pela rede (`/ota`) |
| `sensores.py` | leitura do MAX30102 e do acelerômetro (ADXL345) pelo I2C |
| `stream_sensores.py` | manda as leituras pelo cabo USB para o `monitor.py`; segurar o botão 3 s pede socorro |
| `hwtest.py`, `maxtest.py`, `pulso.py`, `demo_defeito.py`, `medir_max.py` | testes avulsos das peças |

## No PC

| Arquivo | O que faz |
|---|---|
| `monitor.py` | mostra o pulso ao vivo em `ao-vivo.html`, pelo cabo ou com `--wifi` |
| `montar_www.py` | monta a pasta `www/` que vai para a placa: a página e o que ela carrega, gzipado |
| `atualizar.py` | atualiza a placa pelo Wi-Fi: manda só o que mudou, reinicia e confere se ela voltou |
| `ao-vivo.html`, `processamento.js`, `relogio.glb`, `vendor/` | a página ao vivo: a análise do pulso no navegador, o modelo 3D e as bibliotecas (Microdot e three.js) |
| `diagnostico/` | gravações reais e scripts para reanalisar o pulso sem a placa |
| `diagrama-completo.*`, `ligacao-*.*`, `molde-pecas-a4.pdf` | esquema de ligação e molde das peças |

## Primeira vez

1. Copie `segredos.exemplo.py` para `segredos.py` e preencha as redes Wi-Fi e a senha da atualização
   pela rede. O `segredos.py` e a `www/` ficam fora do Git.
2. Placa zerada: grave o MicroPython 1.29 na ESP32-C3 e copie `main.py`, `sensores.py`,
   `stream_sensores.py`, `segredos.py` e a pasta `microdot/` (o `vendor/microdot` compilado com o
   `mpy-cross`; os passos estão no começo do `montar_www.py`).
3. `python montar_www.py` e depois `python -m mpremote connect COM8 cp -r www : + reset`.
4. Daí em diante, `python atualizar.py [endereço]` atualiza pela rede, sem cabo.
