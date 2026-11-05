#pragma once
// Log pela USB serial com nível, horário (s desde o boot) e etiqueta do módulo.
// Seguro entre tarefas; não bloqueia quando nenhum computador está conectado.
#include <Arduino.h>

namespace ew {
namespace log {

enum Level : uint8_t { Error = 0, Warn = 1, Info = 2, Debug = 3 };

/// Cria a trava do log; chamar no início do setup(), antes de criar tarefas.
void begin();
void setLevel(Level l);
Level level();
void write(Level l, const char* tag, const char* fmt, ...) __attribute__((format(printf, 3, 4)));

}  // namespace log
}  // namespace ew

#define LOGE(tag, ...) ::ew::log::write(::ew::log::Error, tag, __VA_ARGS__)
#define LOGW(tag, ...) ::ew::log::write(::ew::log::Warn, tag, __VA_ARGS__)
#define LOGI(tag, ...) ::ew::log::write(::ew::log::Info, tag, __VA_ARGS__)
#define LOGD(tag, ...) ::ew::log::write(::ew::log::Debug, tag, __VA_ARGS__)
