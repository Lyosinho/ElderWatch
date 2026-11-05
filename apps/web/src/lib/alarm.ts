/**
 * Alarme sonoro do painel: toca em ciclo enquanto houver alerta não visto. Usa Web Audio
 * (sem arquivos de som). Navegadores só liberam áudio depois de um gesto do usuário; por isso
 * o contexto é criado/retomado no primeiro clique ou tecla.
 */
import { useEffect, useSyncExternalStore } from 'react';

const MUTE_KEY = 'ew-alarm-muted';

class AlarmController {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private muted = false;
  private readonly listeners = new Set<() => void>();

  constructor() {
    try {
      this.muted = window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  /** Cria/retoma o AudioContext (chamado em gestos do usuário). */
  unlock = (): void => {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx ??= new Ctor();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      // sem áudio disponível: o alerta continua visual (título e ícone piscando)
    }
  };

  isPlaying = (): boolean => this.timer !== null;
  isMuted = (): boolean => this.muted;

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      window.localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      /* ignora */
    }
    if (m) this.stop();
    this.emit();
  }

  start(): void {
    if (this.timer !== null || this.muted) return;
    this.beepPattern();
    this.timer = window.setInterval(() => this.beepPattern(), 1600);
    this.emit();
  }

  stop(): void {
    if (this.timer === null) return;
    window.clearInterval(this.timer);
    this.timer = null;
    this.emit();
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  private beepPattern(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.tone(ctx, 880, now, 0.18);
    this.tone(ctx, 660, now + 0.26, 0.18);
    this.tone(ctx, 880, now + 0.52, 0.28);
  }

  private tone(ctx: AudioContext, freq: number, at: number, dur: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
}

let controller: AlarmController | null = null;
export function getAlarm(): AlarmController {
  controller ??= new AlarmController();
  return controller;
}

/** Libera o áudio no primeiro gesto do usuário (chamado uma vez pelo app). */
export function useAudioUnlock(): void {
  useEffect(() => {
    const alarm = getAlarm();
    const handler = () => alarm.unlock();
    window.addEventListener('pointerdown', handler, { capture: true });
    window.addEventListener('keydown', handler, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', handler, { capture: true });
      window.removeEventListener('keydown', handler, { capture: true });
    };
  }, []);
}

/**
 * Toca o alarme enquanto `active` for verdadeiro (ex.: existe alerta aberto que este usuário
 * ainda não viu). Devolve o estado e o controle de silenciar.
 */
export function useAlarm(active: boolean) {
  const alarm = getAlarm();
  const playing = useSyncExternalStore(alarm.subscribe, alarm.isPlaying, () => false);
  const muted = useSyncExternalStore(alarm.subscribe, alarm.isMuted, () => false);
  useEffect(() => {
    if (active) alarm.start();
    else alarm.stop();
    return () => alarm.stop();
  }, [active, alarm]);
  return {
    playing,
    muted,
    setMuted: (m: boolean) => alarm.setMuted(m),
    stop: () => alarm.stop(),
  };
}
