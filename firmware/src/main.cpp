// =============================================================================================
// ElderWatch — firmware da pulseira de monitoramento e alerta para idosos
// ESP32-C3 SuperMini + ADXL345 + MAX30102 + TTP223 + motor de vibração + LiPo/TP4056
//
// Visão geral em docs/FIRMWARE.md; protocolo com o servidor em docs/PROTOCOLO.md.
// =============================================================================================
#include <Arduino.h>

#include "App.h"
#include "Log.h"
#include "config.h"
#include "console/SerialConsole.h"

// Marcador da versão dentro do binário: o servidor lê este texto no upload do firmware e recusa
// imagens cuja versão não confere com a informada pelo administrador.
extern "C" {
__attribute__((used)) const char FW_MARKER[] = "ELDERWATCH_FW_VERSION=" FW_VERSION;
}

// A confirmação de uma imagem nova (OTA) é feita pelo nosso autoteste (OtaManager), e não
// automaticamente pelo núcleo do Arduino na inicialização.
extern "C" bool verifyRollbackLater() { return true; }

namespace {
ew::App app;
ew::SerialConsole console;
}  // namespace

void setup() {
    app.setup();
    console.begin(&app);
    LOGI("app", "%s pronto", FW_MARKER);  // referência que também mantém o marcador no binário
}

void loop() {
    console.poll();
    app.loop();
}
