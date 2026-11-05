/**
 * Cenário "apresentacao": as três pessoas dos slides (docs/CENARIO_SLIDES.md) com suas
 * pulseiras, em tempo real, para a apresentação ao vivo. Quem apresenta escolhe o momento da
 * queda da Maria (tecla q ou `--fall-at`); ela não cancela e fica parada até alguém agir no
 * painel. Teclas extras reproduzem os outros acontecimentos do dia 27/09.
 */
import { VirtualBracelet, type BraceletOptions } from './bracelet.js';
import type { LogSink } from './log.js';

export interface CastMember {
  serial: string;
  name: string;
  /** Média de batimentos (o ritmo circadiano soma ~2 bpm à tarde). */
  hrBase: number;
  spo2Base: number;
  battery: number;
  drain: number;
  ssid: string;
}

/** Elenco dos slides: Maria (EW-0001), José (EW-0002) e Helena (EW-0003). */
export const PRESENTATION_CAST: readonly CastMember[] = [
  { serial: 'EW-0001', name: 'Maria Aparecida', hrBase: 72, spo2Base: 97, battery: 64, drain: 2.23, ssid: 'Souza_Casa' },
  { serial: 'EW-0002', name: 'José Carlos', hrBase: 67, spo2Base: 96, battery: 82, drain: 2.0, ssid: 'Carlos_2G' },
  { serial: 'EW-0003', name: 'Helena Ferreira', hrBase: 69, spo2Base: 98, battery: 14, drain: 3.0, ssid: 'Ferreira_Net' },
];

/** Queda da Maria como no slide 6: impacto 3,8 g, queda livre de 180 ms, orientação 72°. */
export const MARIA_FALL = { impactG: 3.8, freeFallMs: 180, orientationDeg: 72 } as const;

export interface PresentationOptions {
  api: string;
  /** Token de cada pulseira, por número de série. */
  tokens: Record<string, string>;
  log: LogSink;
  speed?: number;
  fastWindow?: boolean;
  dataDir?: string | null;
  logTelemetry?: boolean;
  fetchImpl?: BraceletOptions['fetchImpl'];
}

export function createPresentationBracelets(opts: PresentationOptions): VirtualBracelet[] {
  return PRESENTATION_CAST.map((c) => {
    const token = opts.tokens[c.serial];
    if (!token) throw new Error(`Falta o token da pulseira ${c.serial} (${c.name})`);
    return new VirtualBracelet({
      api: opts.api,
      token,
      serial: c.serial,
      name: c.name,
      hrBase: c.hrBase,
      spo2Base: c.spo2Base,
      battery: c.battery,
      drainPerHour: c.drain,
      ssid: c.ssid,
      rssi: -58,
      exercise: false,
      speed: opts.speed,
      fastWindow: opts.fastWindow,
      dataDir: opts.dataDir === undefined ? '.sim-data/apresentacao' : opts.dataDir,
      log: opts.log,
      logTelemetry: opts.logTelemetry,
      fetchImpl: opts.fetchImpl,
    });
  });
}

export const PRESENTATION_HELP = [
  'Cenário da apresentação (27/09):',
  '  q  Maria cai (impacto 3,8 g) e não cancela — o alerta chega ao painel em ~15 s',
  '  m  Maria se mexe / volta a ficar parada',
  '  j  José aperta o SOS e cancela em 4 s (ninguém é chamado)',
  '  w  Helena tira / recoloca a pulseira',
  '  b  bateria da Helena em 18% (aviso de bateria baixa)',
  '  o  Wi-Fi da Maria desliga / volta (alertas ficam na fila)',
  '  t  telemetria agora (as três)',
  '  h  ajuda    x  sair',
].join('\n');

/**
 * Executa a ação de uma tecla do cenário. Retorna a descrição da ação ou null se a tecla
 * não pertence ao cenário.
 */
export function presentationAction(key: string, bracelets: VirtualBracelet[]): string | null {
  const [maria, jose, helena] = bracelets;
  if (!maria || !jose || !helena) return null;
  switch (key) {
    case 'q':
      return maria.triggerFall(MARIA_FALL) ? 'Maria caiu (impacto de 3,8 g); ela não vai cancelar' : 'Queda ignorada (já há um alerta em andamento)';
    case 'm':
      maria.toggleMoving();
      return maria.snapshot().moving ? 'Maria voltou a se mexer' : 'Maria está parada';
    case 'j': {
      // cancela 4 s depois de a janela abrir (segurar o botão leva ~1 s antes disso)
      const onWindow = () => setTimeout(() => jose.tap(), 4000 * jose.windowTimeScale);
      jose.once('alert-window', onWindow);
      const r = jose.holdSos();
      if (r === 'ignored') {
        jose.off('alert-window', onWindow);
        return 'SOS do José ignorado (já há um acionamento em andamento)';
      }
      return 'José apertou o SOS; vai cancelar em 4 s';
    }
    case 'w':
      helena.toggleWrist();
      return helena.snapshot().onWrist ? 'Helena recolocou a pulseira' : 'Helena tirou a pulseira';
    case 'b':
      helena.setBattery(18);
      return 'Bateria da Helena em 18%';
    case 'o':
      maria.toggleNetwork();
      return maria.snapshot().networkUp ? 'Wi-Fi da Maria voltou' : 'Wi-Fi da Maria desligado';
    case 't':
      for (const b of bracelets) void b.sendTelemetryNow();
      return 'Telemetria enviada pelas três pulseiras';
    default:
      return null;
  }
}

/** Agenda os acontecimentos automáticos (`--fall-at`, `--jose-sos-at`), em segundos. */
export function schedulePresentationBeats(
  bracelets: VirtualBracelet[],
  beats: { fallAt?: number | null; joseSosAt?: number | null },
  onBeat: (description: string) => void,
): () => void {
  const timers: NodeJS.Timeout[] = [];
  if (beats.joseSosAt !== undefined && beats.joseSosAt !== null) {
    timers.push(setTimeout(() => onBeat(presentationAction('j', bracelets) ?? ''), beats.joseSosAt * 1000));
  }
  if (beats.fallAt !== undefined && beats.fallAt !== null) {
    timers.push(setTimeout(() => onBeat(presentationAction('q', bracelets) ?? ''), beats.fallAt * 1000));
  }
  return () => {
    for (const t of timers) clearTimeout(t);
  };
}
