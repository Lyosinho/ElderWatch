/**
 * Gerador pseudoaleatório com semente (mulberry32), para que as curvas simuladas sejam
 * reproduzíveis nos testes e nas demonstrações.
 */
export interface Rng {
  /** Número uniforme em [0, 1). */
  next(): number;
  /** Número uniforme em [min, max). */
  range(min: number, max: number): number;
  /** Inteiro uniforme em [min, max]. */
  int(min: number, max: number): number;
  /** Amostra normal (Box–Muller) com média e desvio informados. */
  gauss(mean?: number, sd?: number): number;
  /** Verdadeiro com probabilidade p. */
  chance(p: number): boolean;
}

export function createRng(seed: number = Date.now()): Rng {
  let a = seed >>> 0 || 0x9e3779b9;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    gauss: (mean = 0, sd = 1) => {
      const u = Math.max(next(), 1e-12);
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    chance: (p) => next() < p,
  };
}

/** Semente estável a partir de um texto (ex.: número de série da pulseira). */
export function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
