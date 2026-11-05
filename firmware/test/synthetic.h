#pragma once
// Gerador de sinais sintéticos do acelerômetro (50 Hz) para os testes do detector de quedas.
// Os cenários imitam o que um acelerômetro no pulso registra em quedas e em atividades do dia a
// dia (sentar, andar, balançar o braço, bater palmas, deitar), com ruído determinístico.
#include <cmath>
#include <cstdint>
#include <vector>

#include "Types.h"

namespace synth {

struct Sample {
    uint32_t t;
    float x, y, z;
};

class Trace {
public:
    explicit Trace(uint32_t seed = 12345, uint32_t t0 = 0) : rng_(seed), t_(t0) {}

    static constexpr uint32_t kDtMs = 20;  // 50 Hz

    /// Parado numa orientação (vetor gravidade `g`, em g).
    void still(float seconds, ew::Vec3 g, float noise = 0.015f) {
        const ew::Vec3 u = unit(g);
        for (int i = 0; i < n(seconds); ++i) push(u.x, u.y, u.z, noise);
    }
    /// Rotação lenta da orientação (deitar devagar).
    void rotate(float seconds, ew::Vec3 from, ew::Vec3 to, float noise = 0.02f) {
        const ew::Vec3 a = unit(from), b = unit(to);
        const int k = n(seconds);
        for (int i = 0; i < k; ++i) {
            const float f = static_cast<float>(i) / static_cast<float>(k);
            ew::Vec3 v{a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f};
            v = unit(v);
            push(v.x, v.y, v.z, noise);
        }
    }
    /// Caminhada: |a| oscila em torno de 1 g com amplitude `amp`.
    void walk(float seconds, ew::Vec3 g, float amp = 0.35f, float freq = 1.8f, float noise = 0.05f) {
        oscillate(seconds, g, 1.0f, amp, freq, noise);
    }
    /// Oscilação genérica da magnitude: base ± amp, na direção g.
    void oscillate(float seconds, ew::Vec3 g, float base, float amp, float freq, float noise) {
        const ew::Vec3 u = unit(g);
        for (int i = 0; i < n(seconds); ++i) {
            const float m = base + amp * std::sin(2.0f * 3.14159265f * freq * static_cast<float>(i) * 0.02f);
            push(u.x * m, u.y * m, u.z * m, noise);
        }
    }
    /// Queda livre: magnitude residual (rotação do braço, ruído), direção qualquer.
    void freeFall(float seconds, float residual = 0.25f) {
        for (int i = 0; i < n(seconds); ++i) push(residual * 0.6f, residual * 0.6f, residual * 0.53f, 0.03f);
    }
    /// Impacto triangular com pico `peak` (g) na direção `dir`.
    void impact(float peak, float seconds, ew::Vec3 dir) {
        const ew::Vec3 u = unit(dir);
        int k = n(seconds) < 3 ? 3 : n(seconds);
        if (k % 2 == 0) k++;  // número ímpar de amostras: o pico cai numa amostra
        for (int i = 0; i < k; ++i) {
            const float f = 1.0f - std::fabs(2.0f * static_cast<float>(i) / static_cast<float>(k - 1) - 1.0f);
            const float m = 1.0f + (peak - 1.0f) * f;
            push(u.x * m, u.y * m, u.z * m, 0.02f);
        }
    }
    /// Quiques amortecidos depois do impacto.
    void bounce(float seconds, ew::Vec3 g, float amp = 0.8f) {
        const ew::Vec3 u = unit(g);
        const int k = n(seconds);
        for (int i = 0; i < k; ++i) {
            const float decay = std::exp(-6.0f * static_cast<float>(i) / static_cast<float>(k));
            const float m = 1.0f + amp * decay * std::sin(2.0f * 3.14159265f * 6.0f * static_cast<float>(i) * 0.02f);
            push(u.x * m, u.y * m, u.z * m, 0.03f);
        }
    }
    /// Mergulho da magnitude para `level` g durante `seconds` (ex.: ao sentar).
    void dip(float seconds, float level, ew::Vec3 g) {
        const ew::Vec3 u = unit(g);
        for (int i = 0; i < n(seconds); ++i) push(u.x * level, u.y * level, u.z * level, 0.02f);
    }

    std::vector<Sample> samples;
    uint32_t now() const { return t_; }

private:
    static ew::Vec3 unit(ew::Vec3 v) {
        const float m = std::sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
        return m > 0 ? ew::Vec3{v.x / m, v.y / m, v.z / m} : ew::Vec3{0, 0, 1};
    }
    static int n(float seconds) { return static_cast<int>(seconds * 50.0f + 0.5f); }
    float rnd() {  // ruído uniforme determinístico em [-1, 1]
        rng_ = rng_ * 1664525u + 1013904223u;
        return static_cast<float>((rng_ >> 8) & 0xFFFF) / 32767.5f - 1.0f;
    }
    void push(float x, float y, float z, float noise) {
        samples.push_back(Sample{t_, x + noise * rnd(), y + noise * rnd(), z + noise * rnd()});
        t_ += kDtMs;
    }

    uint32_t rng_;
    uint32_t t_;
};

}  // namespace synth
