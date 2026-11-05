/**
 * Máquina de estados do alerta na pulseira (RF01–RF05, RN01, RN02, D02, D08, D09).
 *
 *   ocioso ──queda──────────────► janela (15 s) ──toque──► ocioso  (registro alert_cancelled)
 *     │                              │
 *     └──SOS (segurar 1 s)──► segurando ──► janela ──expirou──► pendente (alerta na fila)
 *                                                                  │ servidor confirmou
 *                                                                  ▼
 *                                                          acompanhamento (alerta aberto)
 *                                                                  │ servidor encerrou
 *                                                                  ▼
 *                                                                ocioso
 *
 * Gatilhos repetidos durante a janela, com alerta pendente ou em acompanhamento são ignorados.
 */
import type { AlertTrigger } from '@elderwatch/shared';
import type { VibrationPattern } from './haptics.js';

export type AlertPhase = 'idle' | 'holding' | 'window' | 'pending' | 'followUp';

export interface Timers {
  /** Relógio monotônico real (ms). */
  now(): number;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

export interface AlertWindow {
  trigger: AlertTrigger;
  /** Início (relógio real, ms). */
  startedAt: number;
  /** Fim previsto (relógio real, ms). */
  deadline: number;
  /** Dados livres do acionamento (ex.: medidas da queda). */
  payload?: Record<string, unknown>;
}

export interface AlertMachineCallbacks {
  vibrate(pattern: VibrationPattern): void;
  windowOpened(w: AlertWindow): void;
  /** O idoso cancelou dentro da janela (gera `alert_cancelled`). */
  cancelled(w: AlertWindow, cancelledAt: number): void;
  /** A janela terminou sem toque (gera o `alert`). */
  expired(w: AlertWindow, endedAt: number): void;
  /** Lembrete durante a janela (segundos restantes, já escalados). */
  reminder?(remainingMs: number): void;
  /** Um acionamento foi ignorado (já havia um em andamento). */
  ignored?(what: 'fall' | 'sos', phase: AlertPhase): void;
  /** O toque não durou o suficiente para acionar o SOS. */
  holdTooShort?(heldMs: number): void;
}

export interface AlertMachineOptions {
  /** Duração da janela de cancelamento (ms, já escalada). */
  windowMs: number;
  /** Tempo de toque necessário para acionar o SOS (ms, já escalado; 0 = imediato). */
  sosHoldMs: number;
  /** Fator de escala aplicado aos lembretes de 10 s e 5 s (1 = tempo real). */
  reminderScale?: number;
  timers?: Timers;
  callbacks: AlertMachineCallbacks;
}

export class AlertStateMachine {
  private _phase: AlertPhase = 'idle';
  private _window: AlertWindow | null = null;
  private _alertId: string | null = null;
  private holdStartedAt = 0;
  private handles: unknown[] = [];
  private holdHandle: unknown = null;
  windowMs: number;
  sosHoldMs: number;
  private readonly reminderScale: number;
  private readonly timers: Timers;
  private readonly cb: AlertMachineCallbacks;

  constructor(opts: AlertMachineOptions) {
    this.windowMs = opts.windowMs;
    this.sosHoldMs = opts.sosHoldMs;
    this.reminderScale = opts.reminderScale ?? 1;
    this.timers = opts.timers ?? realTimers;
    this.cb = opts.callbacks;
  }

  get phase(): AlertPhase {
    return this._phase;
  }

  get window(): AlertWindow | null {
    return this._window;
  }

  /** Alerta aberto no servidor (em acompanhamento). */
  get alertId(): string | null {
    return this._alertId;
  }

  /** Milissegundos restantes da janela (0 fora dela). */
  remainingMs(): number {
    return this._phase === 'window' && this._window ? Math.max(0, this._window.deadline - this.timers.now()) : 0;
  }

  /** Verdadeiro quando não há acionamento em andamento. */
  get isIdle(): boolean {
    return this._phase === 'idle';
  }

  /** Queda detectada pelo acelerômetro. Retorna false se ignorada. */
  triggerFall(payload?: Record<string, unknown>): boolean {
    if (this._phase !== 'idle') {
      this.cb.ignored?.('fall', this._phase);
      return false;
    }
    this.openWindow('fall', payload);
    return true;
  }

  /**
   * O dedo encostou no sensor. Em ocioso começa a contar o tempo para o SOS; durante a
   * janela, o toque cancela (cancelamento acontece já no contato, como no firmware).
   */
  touchDown(): 'holding' | 'triggered' | 'cancelled' | 'ignored' {
    if (this._phase === 'window') {
      this.cancel();
      return 'cancelled';
    }
    if (this._phase !== 'idle') {
      this.cb.ignored?.('sos', this._phase);
      return 'ignored';
    }
    if (this.sosHoldMs <= 0) {
      this.openWindow('sos');
      return 'triggered';
    }
    this._phase = 'holding';
    this.holdStartedAt = this.timers.now();
    this.holdHandle = this.timers.setTimeout(() => {
      this.holdHandle = null;
      if (this._phase === 'holding') this.openWindow('sos');
    }, this.sosHoldMs);
    return 'holding';
  }

  /** O dedo saiu do sensor. Se o SOS ainda não completou o tempo, nada acontece. */
  touchUp(): void {
    if (this._phase === 'holding') {
      const held = this.timers.now() - this.holdStartedAt;
      if (this.holdHandle) this.timers.clearTimeout(this.holdHandle);
      this.holdHandle = null;
      this._phase = 'idle';
      this.cb.holdTooShort?.(held);
    }
  }

  /** Cancela dentro da janela. Retorna false se não havia janela aberta. */
  cancel(): boolean {
    if (this._phase !== 'window' || !this._window) return false;
    const w = this._window;
    this.clearTimers();
    this._phase = 'idle';
    this._window = null;
    this.cb.vibrate('cancelled');
    this.cb.cancelled(w, this.timers.now());
    return true;
  }

  /** O alerta foi registrado pelo servidor (resultado `created` ou `duplicate`). */
  markRegistered(alertId: string | null): void {
    if (this._phase === 'pending' || this._phase === 'idle') {
      this._phase = 'followUp';
      this._alertId = alertId;
    } else if (this._phase === 'followUp' && alertId) {
      this._alertId = alertId;
    }
  }

  /** O servidor ignorou o alerta (pulseira inativa). */
  markIgnored(): void {
    if (this._phase === 'pending') {
      this._phase = 'idle';
      this._alertId = null;
    }
  }

  /** O servidor informa que existe alerta aberto desta pulseira. */
  enterFollowUp(alertId: string): boolean {
    if (this._phase === 'window' || this._phase === 'holding') return false; // novo acionamento em curso
    const changed = this._phase !== 'followUp' || this._alertId !== alertId;
    this._phase = 'followUp';
    this._alertId = alertId;
    return changed;
  }

  /** O servidor não tem mais alerta aberto (encerrado no painel). */
  exitFollowUp(): boolean {
    if (this._phase !== 'followUp') return false;
    this._phase = 'idle';
    this._alertId = null;
    return true;
  }

  /** Volta ao estado inicial (reinicialização da pulseira). */
  reset(): void {
    this.clearTimers();
    if (this.holdHandle) this.timers.clearTimeout(this.holdHandle);
    this.holdHandle = null;
    this._phase = 'idle';
    this._window = null;
    this._alertId = null;
  }

  private openWindow(trigger: AlertTrigger, payload?: Record<string, unknown>): void {
    const now = this.timers.now();
    const w: AlertWindow = { trigger, startedAt: now, deadline: now + this.windowMs, payload };
    this._phase = 'window';
    this._window = w;
    this.cb.vibrate('trigger');
    this.cb.windowOpened(w);
    for (const remainingS of [10_000, 5_000]) {
      const remaining = remainingS * this.reminderScale;
      if (remaining < this.windowMs) {
        this.handles.push(
          this.timers.setTimeout(() => {
            if (this._phase === 'window' && this._window === w) {
              this.cb.vibrate('reminder');
              this.cb.reminder?.(remaining);
            }
          }, this.windowMs - remaining),
        );
      }
    }
    this.handles.push(
      this.timers.setTimeout(() => {
        if (this._phase !== 'window' || this._window !== w) return;
        this.clearTimers();
        this._phase = 'pending';
        this._window = null;
        this.cb.expired(w, this.timers.now());
      }, this.windowMs),
    );
  }

  private clearTimers(): void {
    for (const h of this.handles) this.timers.clearTimeout(h);
    this.handles = [];
  }
}
