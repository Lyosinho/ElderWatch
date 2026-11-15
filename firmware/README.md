# Firmware ElderWatch (ESP32-C3)

Firmware da pulseira: detecção de quedas, botão de SOS com janela de cancelamento de 15 s,
batimentos e oxigenação, fila offline, telemetria HTTPS e atualização remota com retorno
automático. Documentação completa em [`../docs/FIRMWARE.md`](../docs/FIRMWARE.md); protocolo
com o servidor em [`../docs/PROTOCOLO.md`](../docs/PROTOCOLO.md).

```bash
pio run -e esp32c3                 # compila (Arduino 2.0.17, versão 1.0.3)
pio run -e esp32c3-lowpower        # variante de baixo consumo (light sleep automático, Arduino + ESP-IDF)
pio run -e esp32c3-falha-autoteste # versão 1.1.90 que falha no autoteste (teste de rollback)
pio run -e esp32c3 -t upload       # grava pela USB-C
pio device monitor                 # console: digite "help" para provisionar
pio test -e native                 # testes da lógica pura (precisa de g++ no PATH)
python tools/check_bin.py .pio/build/esp32c3/firmware.bin   # confere o binário antes do OTA
```

Na máquina de desenvolvimento, o PlatformIO está em
`C:\Users\lyosi\.elderwatch-tools\pio-venv\Scripts\pio.exe` e o compilador dos testes nativos em
`C:\Users\lyosi\.elderwatch-tools\winlibs\mingw64\bin` (coloque essa pasta no `PATH` antes de
`pio test -e native`). Estado em 05/10/2026: 66 testes nativos passando e os três ambientes
compilando.

| Pasta | Conteúdo |
|-------|----------|
| `include/config.h` | pinagem, versão, tempos |
| `lib/ew_core/` | lógica pura testável (detector de quedas, alerta, toque, vibração, bateria, PPG, fila, configuração) |
| `src/` | drivers, rede, OTA, energia, console e orquestração |
| `test/` | testes unitários (Unity) |
| `certs/` | autoridades certificadoras raiz (HTTPS) |
| `tools/` | gerador do pacote de CAs, do `sdkconfig` de baixo consumo e verificador do binário |
