/**
 * Relógio da pulseira virtual (D12).
 *
 * - Com SNTP funcionando (padrão), o relógio já nasce sincronizado.
 * - Com `ntp: false`, a pulseira não sabe a hora ao ligar: a telemetria vai com `ts: 0` e as
 *   leituras ficam guardadas até o primeiro `serverTime`, quando o relógio é ajustado e os
 *   horários pendentes são convertidos a partir do tempo desde a inicialização.
 * - Se a diferença para o `serverTime` passar de 2 s e o SNTP não estiver disponível, a
 *   pulseira corrige o relógio pelo servidor.
 */
export interface DeviceClockOptions {
  /** SNTP disponível? (padrão: sim). */
  ntp?: boolean;
  /** Desvio inicial do relógio em ms (só tem efeito sem SNTP depois da primeira sincronização). */
  skewMs?: number;
  /** Fonte de tempo real (injetável nos testes). */
  realNow?: () => number;
}

export class DeviceClock {
  private readonly realNow: () => number;
  private readonly ntp: boolean;
  private offsetMs: number;
  private synced: boolean;
  private bootRealMs: number;

  constructor(opts: DeviceClockOptions = {}) {
    this.realNow = opts.realNow ?? (() => Date.now());
    this.ntp = opts.ntp ?? true;
    this.offsetMs = this.ntp ? 0 : (opts.skewMs ?? 0);
    this.synced = this.ntp;
    this.bootRealMs = this.realNow();
  }

  /** Reinicia a contagem de "tempo desde a inicialização" (reboot). */
  reboot(): void {
    this.bootRealMs = this.realNow();
    if (!this.ntp) this.synced = false;
  }

  get isSynced(): boolean {
    return this.synced;
  }

  get ntpAvailable(): boolean {
    return this.ntp;
  }

  /** Milissegundos desde a inicialização. */
  uptimeMs(): number {
    return this.realNow() - this.bootRealMs;
  }

  /** Horário da pulseira (epoch ms) ou 0 se ainda não sincronizado. */
  now(): number {
    return this.synced ? this.realNow() + this.offsetMs : 0;
  }

  /** Horário "melhor esforço" para cálculos internos (mesmo sem sincronização). */
  nowLocal(): number {
    return this.realNow() + this.offsetMs;
  }

  /** Converte um instante medido em uptime para epoch (só após sincronizar). */
  uptimeToEpoch(uptimeMs: number): number {
    return this.now() - (this.uptimeMs() - uptimeMs);
  }

  /** Uptime correspondente a um instante do relógio real do computador. */
  uptimeAtReal(realMs: number): number {
    return realMs - this.bootRealMs;
  }

  /** Horário da pulseira para um instante real, ou null se ainda não sincronizado. */
  epochAtReal(realMs: number): number | null {
    return this.synced ? realMs + this.offsetMs : null;
  }

  /**
   * Aplica o `serverTime` de uma resposta. `rttMs` é o tempo de ida e volta da requisição;
   * metade dele é somada (o servidor respondeu "no meio" do caminho).
   * Retorna true quando o relógio foi ajustado.
   */
  applyServerTime(serverTime: number, rttMs = 0): boolean {
    const estimated = serverTime + Math.round(rttMs / 2);
    const local = this.realNow() + this.offsetMs;
    if (!this.synced) {
      this.offsetMs = estimated - this.realNow();
      this.synced = true;
      return true;
    }
    if (!this.ntp && Math.abs(local - estimated) > 2000) {
      this.offsetMs = estimated - this.realNow();
      return true;
    }
    return false;
  }
}
