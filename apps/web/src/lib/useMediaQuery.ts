import { useSyncExternalStore } from 'react';

/** Verdadeiro enquanto a media query casar (ex.: '(max-width: 1023px)'). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Breakpoint em que a barra lateral vira barra superior com menu. */
export const COMPACT_QUERY = '(max-width: 1023px)';
/** Telas de celular (tela de socorro em tela cheia). */
export const PHONE_QUERY = '(max-width: 599px)';
