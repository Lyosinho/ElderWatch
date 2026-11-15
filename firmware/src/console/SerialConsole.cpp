#include "SerialConsole.h"

#include <cstring>

#include "../App.h"
#include "../Log.h"

namespace ew {

namespace {
const char kHelp[] =
    "\nComandos do ElderWatch:\n"
    "  status                     estado da pulseira (rede, bateria, sensores, fila)\n"
    "  wifi \"<rede>\" <senha>      salva uma rede Wi-Fi (ate 5; a ultima salva e tentada primeiro)\n"
    "  redes                      redes Wi-Fi salvas, na ordem de tentativa\n"
    "  esquecer \"<rede>\"          tira uma rede da lista\n"
    "  trocar-wifi                abre por 2 min a rede da pulseira para o app trocar o Wi-Fi (= dois toques)\n"
    "  api <url>                  endereco do servidor (ex.: https://elderwatch.exemplo.com)\n"
    "  token <token>              token da pulseira gerado no painel (ewd.<serial>.<segredo>)\n"
    "  config                     configuracao recebida do servidor\n"
    "  fila                       eventos aguardando envio\n"
    "  i2c                        procura sensores no barramento I2C\n"
    "  test vibrate               testa o motor de vibracao\n"
    "  test fall                  simula uma queda (abre a janela de 15 s)\n"
    "  manequim <on|off>          testes com manequim: quedas valem sem pele no sensor\n"
    "  log <erro|aviso|info|debug> nivel de detalhe do log\n"
    "  reboot                     reinicia\n"
    "  factory-reset              apaga rede, servidor, token e fila\n";
}

int SerialConsole::tokenize(char* line, char** argv, int max) {
    int argc = 0;
    char* p = line;
    while (*p && argc < max) {
        while (*p == ' ' || *p == '\t') ++p;
        if (!*p) break;
        if (*p == '"') {  // argumento entre aspas (nome de rede com espaços)
            ++p;
            argv[argc++] = p;
            while (*p && *p != '"') ++p;
        } else {
            argv[argc++] = p;
            while (*p && *p != ' ' && *p != '\t') ++p;
        }
        if (*p) *p++ = '\0';
    }
    return argc;
}

void SerialConsole::poll() {
    while (Serial.available() > 0) {
        const int c = Serial.read();
        if (c < 0) break;
        if (c == '\r' || c == '\n') {
            if (len_ > 0) {
                buf_[len_] = '\0';
                execute(buf_);
                len_ = 0;
            }
        } else if (len_ < sizeof(buf_) - 1) {
            buf_[len_++] = static_cast<char>(c);
        }
    }
}

void SerialConsole::execute(char* line) {
    char* argv[6];
    const int argc = tokenize(line, argv, 6);
    if (argc == 0 || !app_) return;
    const char* cmd = argv[0];
    if (!strcmp(cmd, "help") || !strcmp(cmd, "ajuda")) {
        Serial.print(kHelp);
    } else if (!strcmp(cmd, "status")) {
        app_->printStatus();
    } else if (!strcmp(cmd, "wifi") && argc >= 2) {
        app_->setWifi(argv[1], argc >= 3 ? argv[2] : "");
    } else if (!strcmp(cmd, "redes")) {
        app_->listNetworks();
    } else if (!strcmp(cmd, "esquecer") && argc == 2) {
        app_->forgetNetwork(argv[1]);
    } else if (!strcmp(cmd, "trocar-wifi")) {
        app_->openProvisioning();
    } else if (!strcmp(cmd, "api") && argc == 2) {
        app_->setApi(argv[1]);
    } else if (!strcmp(cmd, "token") && argc == 2) {
        app_->setToken(argv[1]);
    } else if (!strcmp(cmd, "config")) {
        app_->printConfig();
    } else if (!strcmp(cmd, "fila") || !strcmp(cmd, "queue")) {
        app_->printQueue();
    } else if (!strcmp(cmd, "i2c")) {
        app_->scanI2c();
    } else if (!strcmp(cmd, "test") && argc == 2 && !strcmp(argv[1], "vibrate")) {
        app_->testVibrate();
    } else if (!strcmp(cmd, "test") && argc == 2 && !strcmp(argv[1], "fall")) {
        app_->testFall();
    } else if (!strcmp(cmd, "manequim") && argc == 2 && (!strcmp(argv[1], "on") || !strcmp(argv[1], "off"))) {
        app_->setMannequinMode(!strcmp(argv[1], "on"));
    } else if (!strcmp(cmd, "log") && argc == 2) {
        const char* l = argv[1];
        log::setLevel(!strcmp(l, "erro") ? log::Error : !strcmp(l, "aviso") ? log::Warn : !strcmp(l, "debug") ? log::Debug : log::Info);
        Serial.printf("log: %s\n", l);
    } else if (!strcmp(cmd, "reboot")) {
        Serial.println("reiniciando...");
        delay(100);
        ESP.restart();
    } else if (!strcmp(cmd, "factory-reset")) {
        app_->factoryReset();
    } else {
        Serial.printf("comando desconhecido: %s (digite help)\n", cmd);
    }
}

}  // namespace ew
