#include "Util.h"

#include <cstring>

namespace ew {

void formatEventId(const uint8_t bytes[16], char out[33]) {
    static const char kHex[] = "0123456789abcdef";
    for (size_t i = 0; i < 16; ++i) {
        out[2 * i] = kHex[bytes[i] >> 4];
        out[2 * i + 1] = kHex[bytes[i] & 0x0F];
    }
    out[32] = '\0';
}

bool isValidEventId(const char* id) {
    if (!id || std::strlen(id) != 32) return false;
    for (size_t i = 0; i < 32; ++i) {
        const char c = id[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    return true;
}

namespace {
bool parseSemver(const char* v, unsigned long out[3]) {
    if (!v) return false;
    const char* p = v;
    for (int i = 0; i < 3; ++i) {
        if (*p < '0' || *p > '9') return false;
        if (*p == '0' && p[1] >= '0' && p[1] <= '9') return false;  // sem zeros à esquerda
        unsigned long n = 0;
        int digits = 0;
        while (*p >= '0' && *p <= '9') {
            n = n * 10 + static_cast<unsigned long>(*p - '0');
            ++p;
            if (++digits > 9) return false;
        }
        out[i] = n;
        if (i < 2) {
            if (*p != '.') return false;
            ++p;
        }
    }
    return *p == '\0';
}
}  // namespace

bool isValidSemver(const char* v) {
    unsigned long parts[3];
    return parseSemver(v, parts);
}

int compareSemver(const char* a, const char* b) {
    unsigned long pa[3] = {0, 0, 0};
    unsigned long pb[3] = {0, 0, 0};
    if (!parseSemver(a, pa)) pa[0] = pa[1] = pa[2] = 0;
    if (!parseSemver(b, pb)) pb[0] = pb[1] = pb[2] = 0;
    for (int i = 0; i < 3; ++i) {
        if (pa[i] != pb[i]) return pa[i] < pb[i] ? -1 : 1;
    }
    return 0;
}

namespace {
bool isSerialChar(char c) { return (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-'; }
bool isB64UrlChar(char c) {
    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_';
}
}  // namespace

bool isValidDeviceToken(const char* token) {
    char serial[33];
    return serialFromToken(token, serial, sizeof(serial));
}

bool serialFromToken(const char* token, char* out, size_t len) {
    if (!token || std::strncmp(token, "ewd.", 4) != 0) return false;
    const char* s = token + 4;
    const char* dot = std::strchr(s, '.');
    if (!dot) return false;
    const size_t serialLen = static_cast<size_t>(dot - s);
    if (serialLen < 3 || serialLen > 32) return false;
    for (const char* c = s; c < dot; ++c) {
        if (!isSerialChar(*c)) return false;
    }
    const char* secret = dot + 1;
    if (std::strlen(secret) != 43) return false;
    for (const char* c = secret; *c; ++c) {
        if (!isB64UrlChar(*c)) return false;
    }
    if (serialLen + 1 > len) return false;
    std::memcpy(out, s, serialLen);
    out[serialLen] = '\0';
    return true;
}

}  // namespace ew
