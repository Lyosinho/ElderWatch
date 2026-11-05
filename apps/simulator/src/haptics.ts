/**
 * Padrões de vibração da pulseira (docs/DECISOES.md, D09). O simulador não vibra: ele avisa
 * no terminal, com o nome do padrão, para que a demonstração mostre o retorno tátil.
 */
export const VIBRATION_PATTERNS = {
  /** Acionamento (queda ou SOS) — abre a janela de 15 s. */
  trigger: { pulses: [600], label: '1 vibração longa', meaning: 'acionamento: janela de cancelamento aberta' },
  /** Lembrete durante a janela (aos 10 s e aos 5 s restantes). */
  reminder: { pulses: [120], label: '1 vibração curta', meaning: 'lembrete: ainda dá para cancelar' },
  /** Cancelado pelo idoso. */
  cancelled: { pulses: [120, 120], label: '2 vibrações curtas', meaning: 'alerta cancelado' },
  /** Alerta registrado no servidor. */
  registered: { pulses: [600, 120], label: '1 longa + 1 curta', meaning: 'alerta registrado no servidor' },
  /** Alerta não enviado (sem rede) — fica na fila. */
  notSent: { pulses: [120, 120, 120], label: '3 vibrações curtas', meaning: 'alerta ainda não enviado (sem rede)' },
  /** Sem conexão por mais de 2 min (repete a cada `offlineVibrateMin`). */
  offline: { pulses: [120, 120, 120], label: '3 vibrações curtas', meaning: 'pulseira sem conexão com a rede' },
  /** Atualização de firmware concluída. */
  otaDone: { pulses: [600, 600], label: '2 vibrações longas', meaning: 'atualização concluída' },
} as const;

export type VibrationPattern = keyof typeof VIBRATION_PATTERNS;

/** Texto exibido no terminal para um padrão. */
export function describeVibration(p: VibrationPattern): string {
  const v = VIBRATION_PATTERNS[p];
  return `vibra: ${v.label} (${v.meaning})`;
}
