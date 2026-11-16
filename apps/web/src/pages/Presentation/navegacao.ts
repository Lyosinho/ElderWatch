/** Slide de destino para a tecla, ou null se a tecla não navega. */
export function slideDaTecla(tecla: string, shift: boolean, atual: number, total: number): number | null {
  if (tecla === 'Home') return 0;
  if (tecla === 'End') return total - 1;
  const volta = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(tecla) || (tecla === ' ' && shift);
  const avanca = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(tecla);
  if (volta) return Math.max(0, atual - 1);
  if (avanca) return Math.min(total - 1, atual + 1);
  return null;
}
