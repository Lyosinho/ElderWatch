#pragma once
// Utilidades puras: identificadores de evento, versões semver e validação do token.
#include <cstddef>
#include <cstdint>

namespace ew {

/// Converte 16 bytes aleatórios em 32 caracteres hexadecimais minúsculos (+ '\0').
void formatEventId(const uint8_t bytes[16], char out[33]);
bool isValidEventId(const char* id);

/// Compara versões "x.y.z": <0 se a < b, 0 se iguais, >0 se a > b. Versões inválidas valem 0.0.0.
int compareSemver(const char* a, const char* b);
bool isValidSemver(const char* v);

/// Token da pulseira: "ewd.<serial>.<segredo base64url de 43 caracteres>" (PROTOCOLO.md).
bool isValidDeviceToken(const char* token);
/// Copia o serial do token para `out` (tamanho `len`). Retorna false se o token for inválido.
bool serialFromToken(const char* token, char* out, size_t len);

}  // namespace ew
