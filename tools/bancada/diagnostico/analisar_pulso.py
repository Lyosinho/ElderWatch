"""Analisa uma gravacao do /dados: taxa real, contato, perfusao, periodicidade e o que a pagina mostrou."""
import collections, json, sys
import numpy as np

eventos = json.load(open(sys.argv[1], encoding="utf-8"))
FS = 100
amostras, buracos, tempos = [], [], []
proximo = None
for e in eventos:
    if e["n"] is None:
        continue
    if proximo is not None and e["n"] != proximo:
        buracos.append((round(e["_t"], 1), e["n"] - proximo))
    amostras.extend(e["ir"])
    tempos.append((e["_t"], e["n"]))
    proximo = e["n"] + len(e["ir"])
ir = np.array(amostras, dtype=float)
(t0, n0), (t1, n1) = tempos[0], tempos[-1]
print("amostras: %d | taxa medida: %.2f/s | buracos na sequencia: %s" % (len(ir), (n1 - n0) / (t1 - t0), buracos[:8]))
print("IR cru: mediana %.0f, min %.0f, max %.0f" % (np.median(ir), ir.min(), ir.max()))


def passa_faixa(sinal):
    espectro = np.fft.rfft(sinal - sinal.mean())
    freqs = np.fft.rfftfreq(len(sinal), 1 / FS)
    espectro[(freqs < 0.6) | (freqs > 4)] = 0
    return np.fft.irfft(espectro, len(sinal))


for inicio in range(0, len(ir) - 10 * FS + 1, 10 * FS):
    trecho, dc = passa_faixa(ir[inicio:inicio + 10 * FS]), np.median(ir[inicio:inicio + 10 * FS])
    x = trecho - trecho.mean()
    auto = np.correlate(x, x, "full")[len(x) - 1:]
    auto /= auto[0]
    lags = np.arange(len(auto)) / FS
    janela = (lags >= 0.33) & (lags <= 1.5)
    pico = np.argmax(np.where(janela, auto, -9))
    print("  %3d-%3ds: DC %6.0f  PI %.3f%%  periodicidade %.2f em %.2f s (%.0f bpm)" % (
        inicio // FS, inicio // FS + 10, dc, 100 * np.sqrt(np.mean(x ** 2)) / dc, auto[pico], lags[pico], 60 / lags[pico]))
estados = collections.Counter(e["estado"] for e in eventos)
bpms = [(round(e["_t"]), e["bpm"]) for e in eventos if e["bpm"]]
print("estado na pagina:", dict(estados))
print("bpm mostrados (t, bpm), 1 a cada ~3 s:", bpms[::max(1, len(bpms) // 20)])
print("batidas aceitas:", sum(len(e["batidas"]) for e in eventos))
acel = np.array([a[1:] for e in eventos for a in e["acel"]], dtype=float)
modulo = np.linalg.norm(acel, axis=1)
por_seg = [modulo[i:i + 38].std() for i in range(0, len(modulo) - 38, 38)]
print("movimento: desvio do |a| por segundo (g): mediana %.3f, max %.3f; segundos mexendo (>0,05): %d de %d" % (
    np.median(por_seg), max(por_seg), sum(s > 0.05 for s in por_seg), len(por_seg)))
