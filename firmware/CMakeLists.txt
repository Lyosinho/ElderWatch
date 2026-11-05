# Usado apenas pelo ambiente esp32c3-lowpower (Arduino como componente do ESP-IDF 4.4.7).
# Os demais ambientes ignoram este arquivo.
cmake_minimum_required(VERSION 3.16.0)

# Versão do app (esp_app_desc) lida do platformio.ini, a mesma do marcador ELDERWATCH_FW_VERSION.
# Definir PROJECT_VER também evita o "git describe" do ESP-IDF (o repositório pode não ter commits).
file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/platformio.ini" _ew_fw_line REGEX "^fw_version[ ]*=")
string(REGEX REPLACE "^fw_version[ ]*=[ ]*([0-9.]+).*$" "\\1" PROJECT_VER "${_ew_fw_line}")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)

# As mesmas definições do ambiente esp32c3 precisam valer também para o núcleo do Arduino
# compilado pelo CMake: Serial = USB CDC nativo do ESP32-C3.
idf_build_set_property(COMPILE_DEFINITIONS "-DARDUINO_USB_MODE=1" APPEND)
idf_build_set_property(COMPILE_DEFINITIONS "-DARDUINO_USB_CDC_ON_BOOT=1" APPEND)

project(elderwatch-firmware)
