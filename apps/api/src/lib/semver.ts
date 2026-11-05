/** Comparação de versões x.y.z (sem pré-lançamento). */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const isNewer = (candidate: string, current: string | null | undefined): boolean =>
  !current || compareSemver(candidate, current) > 0;
