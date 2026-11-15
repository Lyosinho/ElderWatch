"""Por janela de 10 s: luz, perfusao e periodicidade do IR e do vermelho, e a coerencia entre os dois."""
import sys
import numpy as np
FS = 105
linhas = open(sys.argv[1], encoding="utf-8").read().splitlines()
p = np.array([[float(c) for c in l.split(",")[1:]] for l in linhas if l.startswith("p,")])
vermelho, ir = p[:, 0], p[:, 1]
acel = np.array([[float(c) for c in l.split(",")[1:]] for l in linhas if l.startswith("a,")])


def passa_faixa(sinal):
    espectro = np.fft.rfft(sinal - sinal.mean())
    freqs = np.fft.rfftfreq(len(sinal), 1 / FS)
    espectro[(freqs < 0.6) | (freqs > 4)] = 0
    return np.fft.irfft(espectro, len(sinal))


def periodicidade(x):
    auto = np.correlate(x, x, "full")[len(x) - 1:]
    auto /= auto[0]
    lags = np.arange(len(auto)) / FS
    janela = (lags >= 0.33) & (lags <= 1.5)
    pico = np.argmax(np.where(janela, auto, -9))
    return auto[pico], 60 / lags[pico]


print("luz media: IR %.0f, vermelho %.0f" % (ir.mean(), vermelho.mean()))
for inicio in range(0, len(ir) - 10 * FS + 1, 5 * FS):
    a, b = inicio, inicio + 10 * FS
    acir, acv = passa_faixa(ir[a:b]), passa_faixa(vermelho[a:b])
    per_ir, bpm_ir = periodicidade(acir)
    per_v, _ = periodicidade(acv)
    coer = np.corrcoef(acir, acv)[0, 1]
    pi_ir = 100 * acir.std() / ir[a:b].mean()
    pi_v = 100 * acv.std() / vermelho[a:b].mean()
    print("%3d-%3ds  PI IR %.3f%% V %.3f%%  periodicidade IR %.2f (%3.0f bpm) V %.2f  coerencia V/IR %.2f" % (
        a // FS, b // FS, pi_ir, pi_v, per_ir, bpm_ir, per_v, coer))
print("movimento: maior desvio por eixo em 1 s: %.3f g" % max(
    acel[i:i + 38, 1:].std(axis=0).max() / 1000 for i in range(0, len(acel) - 38, 38)))
