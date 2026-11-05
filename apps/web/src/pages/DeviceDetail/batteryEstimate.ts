/**
 * Estimativa de quando a bateria acaba, a partir do histórico (mesma regra do servidor para a
 * página da pessoa: regressão linear das últimas 6 h sem carga, extrapolada até 0%).
 */
import type { SeriesPoint } from '@elderwatch/shared';

const WINDOW_MS = 6 * 3_600_000;

/** Instante estimado (epoch ms) em que a bateria chega a 0%, ou null sem dados suficientes. */
export function estimateBatteryEmptyAt(history: SeriesPoint[], now: number): number | null {
  const recent = history.filter(([t]) => t <= now && t >= now - WINDOW_MS).sort((a, b) => a[0] - b[0]);
  // corta no último trecho sem carga (uma subida de mais de 1 ponto indica carregador)
  let start = 0;
  for (let i = 1; i < recent.length; i++) if (recent[i]![1] > recent[i - 1]![1] + 1) start = i;
  const run = recent.slice(start);
  if (run.length < 3 || run[run.length - 1]![0] - run[0]![0] < 3_600_000) return null;

  const n = run.length;
  const mt = run.reduce((s, [t]) => s + t, 0) / n;
  const mv = run.reduce((s, [, v]) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (const [t, v] of run) {
    num += (t - mt) * (v - mv);
    den += (t - mt) * (t - mt);
  }
  if (den === 0) return null;
  const slope = num / den; // % por ms
  if (slope >= -1e-12) return null; // não está descarregando
  const intercept = mv - slope * mt;
  return Math.round(-intercept / slope);
}
