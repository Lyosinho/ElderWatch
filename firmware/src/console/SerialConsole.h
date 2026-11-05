#pragma once
// Console de provisionamento e diagnóstico pela USB serial (115200). Digite "help".
#include <Arduino.h>

namespace ew {

class App;

class SerialConsole {
public:
    void begin(App* app) { app_ = app; }
    /// Lê caracteres disponíveis sem bloquear e executa a linha ao receber Enter.
    void poll();

private:
    void execute(char* line);
    static int tokenize(char* line, char** argv, int max);

    App* app_ = nullptr;
    char buf_[256];
    size_t len_ = 0;
};

}  // namespace ew
