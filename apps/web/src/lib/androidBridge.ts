/** Funções nativas do app Android (MainActivity.PainelNativo). Só existem dentro do app. */
export interface AndroidBridge {
  /** Abre a troca de Wi-Fi de uma pulseira por perto. */
  trocarWifi(): void;
}

declare global {
  interface Window {
    ElderWatchAndroid?: AndroidBridge;
  }
}

export function androidBridge(): AndroidBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.ElderWatchAndroid;
}
