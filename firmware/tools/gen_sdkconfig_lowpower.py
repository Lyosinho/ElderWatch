#!/usr/bin/env python3
"""Gera firmware/sdkconfig.defaults para o ambiente `esp32c3-lowpower`.

O ambiente compila o mesmo firmware com o Arduino como componente do ESP-IDF 4.4.7 (a versão
sobre a qual o Arduino-ESP32 2.0.17 foi construído), para poder ligar o gerenciamento de energia
(light sleep automático com o Wi-Fi associado), que vem desligado no SDK pré-compilado.

Para manter paridade com o ambiente `esp32c3`, a base é o próprio sdkconfig do Arduino 2.0.17
para o ESP32-C3 (buffers do Wi-Fi e do LWIP, mbedTLS com pacote de certificados, rollback do
bootloader, watchdog, FreeRTOS a 1000 Hz, etc.). Sobre ela aplicamos as alterações abaixo e
removemos opções de componentes que não fazem parte deste build (RainMaker, Insights, câmera,
TinyUSB, DSP, reconhecimento de voz, Bluetooth) e a seção de nomes antigos (aliases), que
reativaria opções sobrescritas.

Uso:
    python tools/gen_sdkconfig_lowpower.py [--base caminho/do/sdkconfig/do/arduino]

Depois de regenerar, apague firmware/sdkconfig.esp32c3-lowpower (gerado pelo PlatformIO no
primeiro build): os valores dele têm prioridade sobre o sdkconfig.defaults.
"""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE = Path.home() / ".platformio/packages/framework-arduinoespressif32/tools/sdk/esp32c3/sdkconfig"

# Alterações em relação ao Arduino 2.0.17 (None = "is not set")
OVERRIDES = {
    # --- gerenciamento de energia (critério "f" do PI / RNF05) ---
    "PM_ENABLE": "y",
    "PM_SLP_IRAM_OPT": "y",  # código de entrada/saída do sono na IRAM (acorda mais rápido)
    "PM_RTOS_IDLE_OPT": "y",
    "PM_SLP_DISABLE_GPIO": "y",  # desliga os GPIOs no sono (~0,2–0,3 mA); exceções em PowerManager
    "FREERTOS_USE_TICKLESS_IDLE": "y",
    "FREERTOS_IDLE_TIME_BEFORE_SLEEP": "3",  # dorme se não houver tarefa por ≥ 3 ms
    "ESP_WIFI_STA_DISCONNECTED_PM_ENABLE": "y",  # também economiza com o roteador fora do ar
    "ESP_WIFI_SLP_IRAM_OPT": "y",
    "ESP_PHY_MAC_BB_PD": "y",  # desliga MAC e banda base do Wi-Fi durante o light sleep
    # --- CPU a 80 MHz desde o boot (igual ao setCpuFrequencyMhz(80) do outro ambiente) ---
    "ESP32C3_DEFAULT_CPU_FREQ_80": "y",
    "ESP32C3_DEFAULT_CPU_FREQ_160": None,
    "ESP32C3_DEFAULT_CPU_FREQ_MHZ": "80",
    # --- mesma flash e tabela de partições do ambiente esp32c3 ---
    "ESPTOOLPY_FLASHMODE_QIO": None,
    "ESPTOOLPY_FLASHMODE_DIO": "y",
    "PARTITION_TABLE_SINGLE_APP": None,
    "PARTITION_TABLE_CUSTOM": "y",
    "PARTITION_TABLE_CUSTOM_FILENAME": '"partitions.csv"',
    "PARTITION_TABLE_FILENAME": '"partitions.csv"',
    # --- sem Bluetooth (o firmware não usa BLE; economiza RAM e tempo de build) ---
    "BT_ENABLED": None,
}

# Opções obrigatórias que precisam continuar ligadas (o script falha se a base mudar)
REQUIRED = {
    # rollback é obrigatório (RF10); o ESP-IDF gera também o nome antigo CONFIG_APP_ROLLBACK_ENABLE,
    # usado pelo núcleo do Arduino para respeitar verifyRollbackLater()
    "BOOTLOADER_APP_ROLLBACK_ENABLE": "y",
    "FREERTOS_HZ": "1000",  # exigido pelo Arduino como componente
    "AUTOSTART_ARDUINO": "y",  # setup()/loop() iniciados pelo componente Arduino
    "MBEDTLS_CERTIFICATE_BUNDLE": "y",
    "ESP_TASK_WDT": "y",
    "ESPTOOLPY_FLASHSIZE_4MB": "y",
    "ARDUINO_VARIANT": '"esp32c3"',
}

# Componentes ausentes neste build: suas opções seriam ignoradas com aviso
DROP_PREFIXES = (
    "ESP_RMAKER", "ESP_INSIGHTS", "DIAG_", "RTC_STORE", "ESP_DIAG", "CAMERA", "SCCB", "OV", "GC0", "GC2", "GC03",
    "BF20", "BF30", "SC0", "SC1", "SC2", "SC3", "NT99", "MEGACCM", "SR_", "MODEL_", "ESP_SR", "DSP_", "TINYUSB",
    "USB_CDC_", "USB_MSC_", "USB_HID_", "USB_MIDI_", "USB_VENDOR_", "USB_DFU_", "ESP_RAINMAKER", "ESP_SECURE_CERT",
    "BT_", "BLUEDROID", "BTDM", "BLE_", "NIMBLE", "BTC_", "BTU_", "BTA_", "SMP_", "GATT", "A2D", "AVRC", "HFP",
    "SPP", "HID_", "BLUFI", "BTH_",
)

LINE_SET = re.compile(r"^CONFIG_([A-Z0-9_]+)=(.*)$")
LINE_UNSET = re.compile(r"^# CONFIG_([A-Z0-9_]+) is not set$")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(DEFAULT_BASE))
    ap.add_argument("--output", default=str(ROOT / "sdkconfig.defaults"))
    args = ap.parse_args()

    base = Path(args.base)
    if not base.is_file():
        print(f"sdkconfig base não encontrado: {base} (rode um build do ambiente esp32c3 antes)", file=sys.stderr)
        return 1

    values = {}  # ordem preservada
    for raw in base.read_text(encoding="utf-8").splitlines():
        if raw.startswith("# Deprecated options for backward compatibility"):
            break  # aliases antigos reativariam opções sobrescritas
        m = LINE_SET.match(raw)
        if m:
            values[m.group(1)] = m.group(2)
            continue
        m = LINE_UNSET.match(raw)
        if m:
            values[m.group(1)] = None

    for key, expected in REQUIRED.items():
        if values.get(key) != expected:
            print(f"a base mudou: CONFIG_{key}={values.get(key)!r} (esperado {expected!r})", file=sys.stderr)
            return 1

    for key, value in OVERRIDES.items():
        values[key] = value

    lines = [
        "# Gerado por tools/gen_sdkconfig_lowpower.py — não edite à mão.",
        "# Ambiente esp32c3-lowpower: sdkconfig do Arduino-ESP32 2.0.17 (ESP32-C3) + gerenciamento de",
        "# energia (light sleep automático), CPU a 80 MHz, flash DIO, partições do projeto, sem Bluetooth.",
        "",
    ]
    dropped = 0
    for key, value in values.items():
        if key.startswith(DROP_PREFIXES) and key not in OVERRIDES:
            dropped += 1
            continue
        lines.append(f"# CONFIG_{key} is not set" if value is None else f"CONFIG_{key}={value}")
    Path(args.output).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"{args.output}: {len(lines) - 4} opções ({dropped} de componentes ausentes removidas)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
