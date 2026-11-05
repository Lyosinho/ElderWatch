/**
 * Pulseira virtual do ElderWatch. Reproduz o comportamento do firmware (docs/ARQUITETURA.md,
 * docs/PROTOCOLO.md, docs/DECISOES.md D02, D07–D09, D12, D17, D20) falando o mesmo protocolo
 * com o backend: telemetria, leituras, alertas com janela de cancelamento, fila persistente,
 * acompanhamento durante o alerta, relógio, configuração remota e atualização OTA.
 */
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {
  DEFAULT_DEVICE_CONFIG,
  DEFAULTS,
  DEVICE_TOKEN_RE,
  deviceConfigSchema,
  deviceEventSchema,
  type AlertTrigger,
  type DeviceConfig,
  type DeviceEvent,
  type EventResult,
  type OtaOffer,
  type TelemetryRequest,
  type TelemetryResponse,
} from '@elderwatch/shared';
import { AlertStateMachine, realTimers, type AlertPhase, type AlertWindow, type Timers } from './alert-machine.js';
import { DeviceApiClient, DeviceApiError, sha256Hex, type FetchLike } from './api-client.js';
import { DeviceClock } from './clock.js';
import { backoffDelayMs, EventQueue, readJson, writeJsonAtomic } from './event-queue.js';
import { describeVibration, type VibrationPattern } from './haptics.js';
import { silentSink, type LogEntry, type LogKind, type LogLevel, type LogSink } from './log.js';
import { BatteryModel, clamp, PhysiologyModel, WifiModel } from './models.js';
import { createRng, seedFrom, type Rng } from './random.js';

export type OtaFailMode = 'none' | 'self-test' | 'download' | 'corrupt';
export type Partition = 'ota_0' | 'ota_1';
type ResetReason = 'poweron' | 'software' | 'panic' | 'watchdog' | 'brownout' | 'deepsleep' | 'other';

export interface BraceletOptions {
  /** Endereço do backend (ex.: `http://localhost:3000`). */
  api: string;
  /** Token `ewd.<serial>.<segredo>` gerado no cadastro da pulseira. */
  token: string;
  /** Número de série (padrão: o que está no token). */
  serial?: string;
  /** Nome da pessoa (só para exibição no terminal). */
  name?: string;
  /** Força a versão de firmware (padrão: a gravada no estado ou 1.0.3). */
  fw?: string;
  /** Pasta dos arquivos de estado e fila; null = só memória. Padrão `.sim-data`. */
  dataDir?: string | null;
  hrBase?: number;
  spo2Base?: number;
  battery?: number;
  /** Descarga em %/h (padrão 2,2). */
  drainPerHour?: number;
  charging?: boolean;
  /** O pino de carga do TP4056 está ligado (padrão sim)? */
  chargePin?: boolean;
  ssid?: string;
  rssi?: number;
  onWrist?: boolean;
  /** Acelera intervalos de telemetria e leituras e o modelo da bateria (padrão 1). */
  speed?: number;
  /** Aplica a aceleração também à janela de 15 s e ao tempo de segurar o SOS. */
  fastWindow?: boolean;
  /** SNTP disponível (padrão sim). Sem SNTP, a hora vem do `serverTime`. */
  ntp?: boolean;
  /** Desvio inicial do relógio quando não há SNTP (ms). */
  clockSkewMs?: number;
  /** Falha simulada na atualização remota. */
  otaFail?: OtaFailMode;
  seed?: number;
  /** Caminhadas ocasionais nas curvas (padrão sim). */
  exercise?: boolean;
  tz?: string;
  log?: LogSink;
  /** Mostrar cada telemetria no registro (padrão sim). */
  logTelemetry?: boolean;
  fetchImpl?: FetchLike;
  timers?: Timers;
  /** Configuração inicial (antes da primeira resposta do servidor). */
  initialConfig?: Partial<Omit<DeviceConfig, 'fall'>> & { fall?: Partial<DeviceConfig['fall']> };
  /** Tempo limite das requisições (ms). */
  requestTimeoutMs?: number;
}

interface PersistedState {
  version: 1;
  serial: string;
  bootCount: number;
  fw: string;
  partition: Partition;
  cfg: DeviceConfig;
  pendingOta: { jobId: string; version: string; previousVersion: string; previousPartition: Partition } | null;
  failedOtaJobs: string[];
}

export interface BufferedReading {
  uptimeMs: number;
  epochMs: number | null;
  hr: number | null;
  spo2: number | null;
  q: number;
  mode: 'routine' | 'alert';
}

export interface BraceletSnapshot {
  serial: string;
  name: string | null;
  fw: string;
  partition: Partition;
  bootCount: number;
  running: boolean;
  sleeping: boolean;
  batteryPct: number;
  batteryMv: number;
  charging: boolean | null;
  plugged: boolean;
  onWrist: boolean;
  moving: boolean;
  stillForMs: number;
  ssid: string;
  rssi: number;
  networkUp: boolean;
  connected: boolean;
  lastContactAt: number | null;
  lastRttMs: number | null;
  offlineSinceMs: number | null;
  queueSize: number;
  pendingReadings: number;
  phase: AlertPhase;
  windowTrigger: AlertTrigger | null;
  windowRemainingMs: number;
  alertId: string | null;
  cfgVersion: number;
  clockSynced: boolean;
  lastHr: number | null;
  lastSpo2: number | null;
  ota: { jobId: string; version: string; status: string } | null;
  lastError: string | null;
}

const DEFAULT_FW = '1.0.3';
const BATTERY_CYCLE = [80, 40, 18, 5];

/** Mescla parcial de configuração com a padrão. */
function mergeConfig(base: DeviceConfig, over?: BraceletOptions['initialConfig']): DeviceConfig {
  if (!over) return base;
  return deviceConfigSchema.parse({ ...base, ...over, fall: { ...base.fall, ...(over.fall ?? {}) } });
}

export function serialFromToken(token: string): string | null {
  const m = DEVICE_TOKEN_RE.exec(token);
  return m ? m[1]! : null;
}

export function newEventId(): string {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Pulseira virtual. Eventos emitidos (para testes, E2E e interface do terminal):
 * `log`, `state`, `vibration`, `telemetry`, `telemetry-error`, `events-sent`, `alert-window`,
 * `alert-cancelled`, `alert-queued`, `alert-registered`, `alert-ignored`, `follow-up`,
 * `follow-up-ended`, `config`, `ota`, `reboot`, `sleep`, `clock-synced`.
 */
export class VirtualBracelet extends EventEmitter {
  readonly serial: string;
  readonly name: string | null;
  readonly speed: number;
  private readonly opts: BraceletOptions;
  private readonly sink: LogSink;
  private readonly timers: Timers;
  private readonly rng: Rng;
  private readonly clock: DeviceClock;
  private readonly battery: BatteryModel;
  private readonly wifi: WifiModel;
  private readonly physio: PhysiologyModel;
  private readonly queue: EventQueue;
  private readonly api: DeviceApiClient;
  private readonly machine: AlertStateMachine;
  private readonly stateFile: string | null;
  private state: PersistedState;
  private readonly windowScale: number;

  private running = false;
  private sleeping = false;
  private networkUp = true;
  private onWristFlag: boolean;
  private moving = true;
  private stillSinceReal = Date.now();
  private connected = false;
  private lastContactAt: number | null = null;
  private lastRttMs: number | null = null;
  private offlineSince: number | null = null;
  private lastOfflineVibration: number | null = null;
  private lastError: string | null = null;
  private lastTelemetryFailureLog = 0;
  private lastModelAt = Date.now();
  private lastPhysioAt = Date.now();
  private lastHr: number | null = null;
  private lastSpo2: number | null = null;
  private readings: BufferedReading[] = [];
  private deferredEvents: Array<() => DeviceEvent> = [];
  private batteryCycleIdx = -1;

  private telemetryTimer: unknown = null;
  private readingTimer: unknown = null;
  private flushTimer: unknown = null;
  private housekeepingTimer: NodeJS.Timeout | null = null;
  private telemetryInFlight: Promise<void> | null = null;
  private flushInFlight: Promise<void> | null = null;
  private flushAgain = false;
  private flushFailures = 0;
  private followUpSince = 0;
  private notSentWarned = new Set<string>();
  private otaBusy = false;
  private otaStatus: BraceletSnapshot['ota'] = null;
  private otaHandled = new Set<string>();
  private otaPostponed = new Set<string>();
  private selfTestTimer: unknown = null;
  private awaitingSelfTest = false;

  constructor(opts: BraceletOptions) {
    super();
    this.opts = opts;
    const serial = opts.serial ?? serialFromToken(opts.token);
    if (!serial) throw new Error('Informe o número de série (--serial) ou um token no formato ewd.<serial>.<segredo>');
    this.serial = serial;
    this.name = opts.name ?? null;
    this.speed = Math.max(0.01, opts.speed ?? 1);
    this.windowScale = opts.fastWindow ? 1 / this.speed : 1;
    this.sink = opts.log ?? silentSink;
    this.timers = opts.timers ?? realTimers;
    this.rng = createRng(opts.seed ?? seedFrom(serial));
    this.clock = new DeviceClock({ ntp: opts.ntp ?? true, skewMs: opts.clockSkewMs });
    this.battery = new BatteryModel({
      pct: opts.battery ?? 80,
      dischargePerHour: opts.drainPerHour ?? 2.2,
      plugged: opts.charging ?? false,
      chargePinWired: opts.chargePin ?? true,
    });
    this.wifi = new WifiModel(opts.ssid ?? 'Casa_WiFi', opts.rssi ?? -58, this.rng);
    this.physio = new PhysiologyModel(this.rng, {
      hrBase: opts.hrBase,
      spo2Base: opts.spo2Base,
      exercise: opts.exercise ?? true,
      tz: opts.tz ?? DEFAULTS.timezone,
    });
    this.onWristFlag = opts.onWrist ?? true;

    const dir = opts.dataDir === null ? null : path.resolve(opts.dataDir ?? '.sim-data', serial);
    this.stateFile = dir ? path.join(dir, 'state.json') : null;
    this.queue = new EventQueue(dir ? path.join(dir, 'queue.json') : null);
    this.state = this.loadState();

    this.api = new DeviceApiClient({
      baseUrl: opts.api,
      token: opts.token,
      fwVersion: () => this.state.fw,
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.requestTimeoutMs ?? 10_000,
      isOffline: () => !this.networkUp,
    });

    this.machine = new AlertStateMachine({
      windowMs: this.state.cfg.cancelWindowS * 1000 * this.windowScale,
      sosHoldMs: this.state.cfg.sosHoldMs * this.windowScale,
      reminderScale: this.windowScale,
      timers: this.timers,
      callbacks: {
        vibrate: (p) => this.vibrate(p),
        windowOpened: (w) => this.onWindowOpened(w),
        cancelled: (w, at) => this.onCancelled(w, at),
        expired: (w, at) => this.onExpired(w, at),
        reminder: (remaining) =>
          this.log('info', 'alert', `Lembrete: faltam ${Math.round(remaining / 1000 / this.windowScale)} s para cancelar`),
        ignored: (what, phase) =>
          this.log(
            'warn',
            'alert',
            `${what === 'fall' ? 'Queda' : 'SOS'} ignorado: já há um acionamento em andamento (${phaseLabel(phase)})`,
          ),
        holdTooShort: (held) =>
          this.log('info', 'alert', `Toque curto (${Math.round(held)} ms): o SOS exige segurar o botão`),
      },
    });
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida
  // -------------------------------------------------------------------------

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    // ligar a pulseira: RAM vazia e relógio contando do zero (a fila e o estado ficam na flash)
    this.clock.reboot();
    this.readings = [];
    this.connected = false;
    this.offlineSince = null;
    this.lastOfflineVibration = null;
    const afterOta = !!this.state.pendingOta && this.state.pendingOta.version === this.state.fw;
    this.state.bootCount += 1;
    this.saveState();
    this.log(
      'info',
      'boot',
      `Pulseira ligada (firmware ${this.state.fw}, partição ${this.state.partition}, inicialização nº ${this.state.bootCount})`,
      { fw: this.state.fw, boot: this.state.bootCount },
    );
    const leftover = this.queue.size;
    if (leftover > 0) this.log('info', 'queue', `${leftover} evento(s) na fila desde a última vez`);
    this.pushBootEvent(afterOta ? 'software' : 'poweron');
    this.startLoops();
    if (afterOta) this.beginSelfTest();
    this.emitState();
  }

  /** Para todos os temporizadores e espera as requisições em andamento. */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.stopLoops();
    this.machine.reset();
    if (this.selfTestTimer) this.timers.clearTimeout(this.selfTestTimer);
    this.selfTestTimer = null;
    await Promise.allSettled([this.telemetryInFlight, this.flushInFlight].filter(Boolean) as Promise<void>[]);
    this.log('info', 'system', 'Pulseira desligada');
    this.emitState();
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Fator aplicado à janela de cancelamento e ao SOS (1 = tempo real; 1/velocidade com `fastWindow`). */
  get windowTimeScale(): number {
    return this.windowScale;
  }

  private startLoops(): void {
    this.lastModelAt = Date.now();
    this.lastPhysioAt = Date.now();
    this.measure('routine');
    this.scheduleTelemetry(0);
    this.scheduleReading();
    if (this.queue.size > 0) void this.flushQueue();
    if (!this.housekeepingTimer) {
      this.housekeepingTimer = setInterval(() => this.housekeeping(), 1000);
      this.housekeepingTimer.unref?.();
    }
  }

  private stopLoops(): void {
    for (const t of [this.telemetryTimer, this.readingTimer, this.flushTimer]) if (t) this.timers.clearTimeout(t);
    this.telemetryTimer = this.readingTimer = this.flushTimer = null;
    if (this.housekeepingTimer) clearInterval(this.housekeepingTimer);
    this.housekeepingTimer = null;
  }

  // -------------------------------------------------------------------------
  // Ações (teclado, roteiro, testes)
  // -------------------------------------------------------------------------

  /** Simula uma queda detectada pelo acelerômetro. */
  triggerFall(f: { impactG?: number; freeFallMs?: number; orientationDeg?: number } = {}): boolean {
    if (!this.running || this.sleeping) return false;
    if (!this.onWristFlag) {
      this.log('warn', 'alert', 'Fora do pulso: a detecção de queda fica desligada (D17)');
      return false;
    }
    const impactG = round1(f.impactG ?? this.rng.range(3.0, 4.0));
    const payload = {
      impactG,
      freeFallMs: Math.round(f.freeFallMs ?? this.rng.int(120, 260)),
      orientationDeg: Math.round(f.orientationDeg ?? this.rng.int(45, 85)),
      thresholdG: this.state.cfg.fall.impactG,
    };
    if (impactG < this.state.cfg.fall.impactG) {
      this.log('info', 'alert', `Impacto de ${fmt1(impactG)} g abaixo do limite de ${fmt1(payload.thresholdG)} g: não é queda`);
      return false;
    }
    const ok = this.machine.triggerFall(payload);
    if (ok) {
      this.moving = false;
      this.stillSinceReal = this.timers.now();
      this.physio.startStress('fall');
    }
    return ok;
  }

  /**
   * Segura o botão de SOS por `holdMs` milissegundos (padrão: um pouco mais que o tempo
   * exigido pela configuração). Um toque mais curto que o exigido não aciona (D08). Com
   * `fastWindow`, o tempo informado é acelerado como a janela.
   */
  holdSos(holdMs?: number): 'holding' | 'triggered' | 'cancelled' | 'ignored' {
    if (!this.running || this.sleeping) return 'ignored';
    const r = this.machine.touchDown();
    if (r === 'holding') {
      const holdSim = holdMs ?? this.state.cfg.sosHoldMs + 50;
      this.log('info', 'alert', `Segurando o botão de SOS (${Math.round(holdSim)} ms)…`);
      this.timers.setTimeout(() => this.machine.touchUp(), holdSim * this.windowScale);
    }
    return r;
  }

  /** Toque simples no sensor: cancela se a janela estiver aberta. */
  tap(): 'cancelled' | 'ignored' {
    if (!this.running) return 'ignored';
    if (this.machine.phase === 'window') {
      this.machine.cancel();
      return 'cancelled';
    }
    this.log('info', 'alert', 'Toque registrado (nada a cancelar)');
    return 'ignored';
  }

  setMoving(moving: boolean): void {
    if (moving === this.moving) return;
    this.moving = moving;
    if (!moving) this.stillSinceReal = this.timers.now();
    this.log('info', 'motion', moving ? 'A pessoa voltou a se mexer' : 'A pessoa está parada');
    if (moving && this.machine.phase === 'followUp') void this.sendTelemetryNow();
    this.emitState();
  }

  toggleMoving(): void {
    this.setMoving(!this.moving);
  }

  setOnWrist(on: boolean): void {
    if (on === this.onWristFlag) return;
    this.onWristFlag = on;
    this.log('info', 'wrist', on ? 'Pulseira colocada no pulso' : 'Pulseira retirada do pulso');
    void this.sendTelemetryNow();
    this.emitState();
  }

  toggleWrist(): void {
    this.setOnWrist(!this.onWristFlag);
  }

  /** Liga/desliga a rede (modo sem Wi-Fi). */
  setNetwork(up: boolean): void {
    if (up === this.networkUp) return;
    this.networkUp = up;
    this.log(up ? 'info' : 'warn', 'net', up ? 'Wi-Fi de volta' : 'Wi-Fi desligado (modo sem rede)');
    if (up) {
      void this.sendTelemetryNow();
      void this.flushQueue();
    }
    this.emitState();
  }

  toggleNetwork(): void {
    this.setNetwork(!this.networkUp);
  }

  setBattery(pct: number): void {
    this.battery.set(pct);
    this.log('info', 'battery', `Bateria ajustada para ${this.battery.pct}%`);
    this.checkBatteryCritical();
    void this.sendTelemetryNow();
    this.emitState();
  }

  /** Cicla a bateria entre 80, 40, 18 e 5%. */
  cycleBattery(): void {
    this.batteryCycleIdx = (this.batteryCycleIdx + 1) % BATTERY_CYCLE.length;
    this.setBattery(BATTERY_CYCLE[this.batteryCycleIdx]!);
  }

  setCharging(plugged: boolean): void {
    if (plugged === this.battery.plugged) return;
    this.battery.plugged = plugged;
    this.log('info', 'battery', plugged ? 'Pulseira no carregador' : 'Pulseira fora do carregador');
    if (plugged && this.sleeping) {
      this.sleeping = false;
      this.log('info', 'battery', 'Energia restabelecida: acordando do sono profundo');
      this.reboot('deepsleep');
      return;
    }
    void this.sendTelemetryNow();
    this.emitState();
  }

  toggleCharging(): void {
    this.setCharging(!this.battery.plugged);
  }

  /** Inicia uma caminhada (aumento temporário dos batimentos). */
  startExercise(minutes = 25): void {
    this.physio.startExercise(minutes);
    this.log('info', 'reading', `Caminhada de ${minutes} min (batimentos sobem um pouco)`);
  }

  /** Envia a telemetria imediatamente (e reprograma a próxima). */
  async sendTelemetryNow(): Promise<void> {
    if (!this.running || this.sleeping) return;
    if (this.telemetryInFlight) {
      await this.telemetryInFlight;
    }
    if (this.telemetryTimer) this.timers.clearTimeout(this.telemetryTimer);
    this.telemetryTimer = null;
    await this.runTelemetry();
  }

  snapshot(): BraceletSnapshot {
    return {
      serial: this.serial,
      name: this.name,
      fw: this.state.fw,
      partition: this.state.partition,
      bootCount: this.state.bootCount,
      running: this.running,
      sleeping: this.sleeping,
      batteryPct: this.battery.pct,
      batteryMv: this.battery.mv,
      charging: this.battery.charging,
      plugged: this.battery.plugged,
      onWrist: this.onWristFlag,
      moving: this.moving,
      stillForMs: this.moving ? 0 : this.timers.now() - this.stillSinceReal,
      ssid: this.wifi.ssid,
      rssi: this.wifi.rssi,
      networkUp: this.networkUp,
      connected: this.connected,
      lastContactAt: this.lastContactAt,
      lastRttMs: this.lastRttMs,
      offlineSinceMs: this.offlineSince === null ? null : Date.now() - this.offlineSince,
      queueSize: this.queue.size + this.deferredEvents.length,
      pendingReadings: this.readings.length,
      phase: this.machine.phase,
      windowTrigger: this.machine.window?.trigger ?? null,
      windowRemainingMs: this.machine.remainingMs(),
      alertId: this.machine.alertId,
      cfgVersion: this.state.cfg.version,
      clockSynced: this.clock.isSynced,
      lastHr: this.lastHr,
      lastSpo2: this.lastSpo2,
      ota: this.otaStatus,
      lastError: this.lastError,
    };
  }

  /** Configuração em uso (cópia). */
  get config(): DeviceConfig {
    return structuredClone(this.state.cfg);
  }

  /** Eventos ainda na fila (cópia). */
  queuedEvents(): DeviceEvent[] {
    return this.queue.list().map((q) => q.event);
  }

  /**
   * Espera um evento emitido pela pulseira (opcionalmente filtrado), com tempo limite.
   * Útil em testes ponta a ponta: `await b.waitFor('alert-registered')`.
   */
  waitFor<T = unknown>(event: string, predicate?: (arg: T) => boolean, timeoutMs = 15_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const onEvent = (arg: T) => {
        if (predicate && !predicate(arg)) return;
        cleanup();
        resolve(arg);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Tempo esgotado esperando "${event}" na pulseira ${this.serial}`));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.off(event, onEvent);
      };
      this.on(event, onEvent);
    });
  }

  // -------------------------------------------------------------------------
  // Alerta
  // -------------------------------------------------------------------------

  private onWindowOpened(w: AlertWindow): void {
    const secs = Math.round(this.machine.windowMs / 1000 / this.windowScale);
    const what = w.trigger === 'fall' ? `Queda detectada (impacto de ${fmt1(Number(w.payload?.impactG ?? 0))} g)` : 'Botão SOS acionado';
    this.log('warn', 'alert', `${what}: ${secs} s para cancelar (tecla c)`, { trigger: w.trigger });
    if (w.trigger === 'sos') this.physio.startStress('sos');
    this.emit('alert-window', { trigger: w.trigger, deadline: w.deadline, payload: w.payload });
    this.emitState();
  }

  private onCancelled(w: AlertWindow, cancelledAtReal: number): void {
    const afterMs = cancelledAtReal - w.startedAt;
    this.log('info', 'alert', `Alerta cancelado pelo idoso em ${fmt1(afterMs / 1000 / this.windowScale)} s: ninguém será chamado`);
    this.physio.releaseStress();
    this.moving = true;
    const fall = w.trigger === 'fall' ? this.fallFeatures(w, cancelledAtReal) : undefined;
    const startedUptime = this.clock.uptimeAtReal(w.startedAt);
    const cancelUptime = this.clock.uptimeAtReal(cancelledAtReal);
    this.pushEvent(() => ({
      id: newEventId(),
      type: 'alert_cancelled',
      trigger: w.trigger,
      triggeredAt: this.epochFromUptime(startedUptime),
      cancelledAt: this.epochFromUptime(cancelUptime),
      fw: this.state.fw,
      ...(fall ? { fall } : {}),
    }));
    this.emit('alert-cancelled', { trigger: w.trigger, afterMs });
    this.emitState();
  }

  private onExpired(w: AlertWindow, endedAtReal: number): void {
    this.log('warn', 'alert', 'Janela encerrada sem toque: enviando o alerta ao servidor');
    const fall = w.trigger === 'fall' ? this.fallFeatures(w, endedAtReal) : undefined;
    const startedUptime = this.clock.uptimeAtReal(w.startedAt);
    const endUptime = this.clock.uptimeAtReal(endedAtReal);
    const battery = this.battery.pct;
    const hr = this.lastHr;
    const spo2 = this.lastSpo2;
    let createdId: string | null = null;
    this.pushEvent(() => {
      const ev: DeviceEvent = {
        id: newEventId(),
        type: 'alert',
        trigger: w.trigger,
        triggeredAt: this.epochFromUptime(startedUptime),
        windowEndedAt: this.epochFromUptime(endUptime),
        fw: this.state.fw,
        battery,
        hr,
        spo2,
        ...(fall ? { fall } : {}),
      };
      createdId = ev.id;
      return ev;
    });
    this.emit('alert-queued', { trigger: w.trigger, eventId: createdId });
    // a partir daqui as leituras passam para o ritmo do alerta
    this.rescheduleCadence();
    this.emitState();
  }

  private fallFeatures(w: AlertWindow, atReal: number) {
    const p = w.payload ?? {};
    const stillS = this.moving ? 0 : Math.min(600, Math.max(0, (atReal - this.stillSinceReal) / 1000));
    return {
      impactG: Number(p.impactG ?? 3.5),
      freeFallMs: Number(p.freeFallMs ?? 180),
      stillS: round1(stillS),
      orientationDeg: Number(p.orientationDeg ?? 70),
      thresholdG: Number(p.thresholdG ?? this.state.cfg.fall.impactG),
    };
  }

  private inAlertCadence(): boolean {
    const ph = this.machine.phase;
    return ph === 'pending' || ph === 'followUp';
  }

  // -------------------------------------------------------------------------
  // Eventos e fila
  // -------------------------------------------------------------------------

  private epochFromUptime(uptimeMs: number): number {
    return this.clock.uptimeToEpoch(uptimeMs);
  }

  /** Coloca um evento na fila (ou adia até haver hora válida) e tenta enviar. */
  private pushEvent(build: () => DeviceEvent): void {
    if (!this.clock.isSynced) {
      this.deferredEvents.push(build);
      this.log('info', 'clock', 'Evento guardado até a pulseira acertar o relógio');
      this.emitState();
      return;
    }
    const ev = deviceEventSchema.parse(build());
    this.queue.enqueue(ev);
    this.log('debug', 'queue', `Evento ${ev.type} na fila (${ev.id.slice(0, 8)})`, { id: ev.id, type: ev.type });
    void this.flushQueue();
  }

  private pushBootEvent(reset: ResetReason): void {
    const uptime = this.clock.uptimeMs();
    const fw = this.state.fw;
    const partition = this.state.partition;
    this.pushEvent(() => ({ id: newEventId(), type: 'boot', at: this.epochFromUptime(uptime), fw, reset, partition }));
  }

  private pushOtaEvent(
    jobId: string,
    status: 'downloading' | 'installed' | 'succeeded' | 'failed' | 'rolled_back' | 'postponed',
    version: string,
    error?: 'download_failed' | 'sha256_mismatch' | 'image_invalid' | 'write_failed' | 'low_battery' | 'alert_pending' | 'self_test_failed',
  ): void {
    const uptime = this.clock.uptimeMs();
    this.pushEvent(() => ({
      id: newEventId(),
      type: 'ota',
      at: this.epochFromUptime(uptime),
      jobId,
      status,
      version,
      ...(error ? { error } : {}),
    }));
    this.otaStatus = { jobId, version, status: error ? `${status} (${error})` : status };
    this.emit('ota', { jobId, status, version, error: error ?? null });
    this.emitState();
  }

  /** Envia a fila em lotes de até 20 até esvaziar ou falhar (espera crescente). */
  flushQueue(): Promise<void> {
    if (this.flushInFlight) {
      this.flushAgain = true;
      return this.flushInFlight;
    }
    if (this.flushTimer) {
      this.timers.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushInFlight = this.doFlush().finally(() => {
      this.flushInFlight = null;
      if (this.flushAgain && this.running) {
        this.flushAgain = false;
        void this.flushQueue();
      }
    });
    return this.flushInFlight;
  }

  private async doFlush(): Promise<void> {
    while (this.running && this.queue.size > 0) {
      const batch = this.queue.batch();
      this.queue.markAttempt(batch.map((e) => e.id));
      try {
        const { data, rttMs } = await this.api.events(batch);
        if (!this.running) return;
        this.markContact(rttMs, data.serverTime);
        this.flushFailures = 0;
        const resolved = this.queue.applyResults(data.results);
        this.handleEventResults(batch, resolved);
        this.emit('events-sent', { events: batch, results: data.results, rttMs });
        if (resolved.length === 0) {
          // o servidor não resolveu nada do lote: tenta de novo com espera crescente
          this.flushFailures += 1;
          this.scheduleFlushRetry(backoffDelayMs(this.flushFailures));
          return;
        }
      } catch (err) {
        if (!this.running) return;
        const e = err instanceof DeviceApiError ? err : new DeviceApiError(String(err), 0);
        this.markFailure(e);
        if (e.status === 400) {
          this.log('error', 'queue', 'Servidor recusou o lote inteiro (400): eventos descartados', {
            ids: batch.map((b) => b.id),
          });
          this.queue.drop(batch.map((b) => b.id));
          if (batch.some((b) => b.type === 'alert') && this.machine.phase === 'pending') {
            // o alerta descartado não vai ser confirmado: libera a pulseira para novos acionamentos
            this.machine.markIgnored();
            this.physio.releaseStress();
            this.moving = true;
            this.emit('alert-ignored', { eventId: null, status: 'invalid', reason: 'bad_request' });
            this.rescheduleCadence();
          }
          continue;
        }
        this.flushFailures += 1;
        for (const ev of batch) {
          if (ev.type === 'alert' && !this.notSentWarned.has(ev.id)) {
            this.notSentWarned.add(ev.id);
            this.vibrate('notSent');
            this.log('warn', 'alert', 'Alerta ainda não chegou ao servidor: fica na fila e será reenviado');
          }
        }
        const waitMs = e.fixedRetryMs ?? backoffDelayMs(this.flushFailures);
        this.log('warn', 'queue', `${e.message}. Nova tentativa em ${Math.round(waitMs / 1000)} s (${this.queue.size} na fila)`);
        this.scheduleFlushRetry(waitMs);
        return;
      } finally {
        this.emitState();
      }
    }
  }

  private scheduleFlushRetry(delayMs: number): void {
    if (!this.running) return;
    if (this.flushTimer) this.timers.clearTimeout(this.flushTimer);
    this.flushTimer = this.timers.setTimeout(() => {
      this.flushTimer = null;
      void this.flushQueue();
    }, delayMs);
  }

  private handleEventResults(batch: DeviceEvent[], results: EventResult[]): void {
    const byId = new Map(batch.map((e) => [e.id, e]));
    for (const r of results) {
      const ev = byId.get(r.id);
      if (!ev) continue;
      if (ev.type === 'alert') {
        if (r.status === 'created' || r.status === 'duplicate') {
          this.machine.markRegistered(r.alertId ?? null);
          this.followUpSince = Date.now();
          this.vibrate('registered');
          this.log(
            'info',
            'alert',
            `Alerta registrado no servidor${r.status === 'duplicate' ? ' (reenvio reconhecido)' : ''}: leituras a cada ${this.state.cfg.alertReadingS} s`,
            { alertId: r.alertId ?? null },
          );
          this.emit('alert-registered', { eventId: r.id, alertId: r.alertId ?? null, status: r.status });
          this.rescheduleCadence(true);
        } else {
          this.machine.markIgnored();
          this.physio.releaseStress();
          this.moving = true;
          this.log('error', 'alert', `Servidor não aceitou o alerta (${r.status}${r.reason ? `: ${r.reason}` : ''})`);
          this.emit('alert-ignored', { eventId: r.id, status: r.status, reason: r.reason ?? null });
          this.rescheduleCadence();
        }
      } else if (r.status === 'invalid' || r.status === 'ignored') {
        this.log('warn', 'queue', `Evento ${ev.type} ${r.status === 'invalid' ? 'inválido' : 'ignorado'} pelo servidor${r.reason ? ` (${r.reason})` : ''}`);
      } else {
        this.log('debug', 'queue', `Evento ${ev.type} ${r.status === 'created' ? 'registrado' : 'já registrado'}`);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Telemetria e leituras
  // -------------------------------------------------------------------------

  private scaled(seconds: number): number {
    return (seconds * 1000) / this.speed;
  }

  private telemetryIntervalMs(): number {
    return this.scaled(this.inAlertCadence() ? this.state.cfg.alertReadingS : this.state.cfg.telemetryS);
  }

  private scheduleTelemetry(delayMs = this.telemetryIntervalMs()): void {
    if (!this.running || this.sleeping) return;
    if (this.telemetryTimer) this.timers.clearTimeout(this.telemetryTimer);
    this.telemetryTimer = this.timers.setTimeout(() => {
      this.telemetryTimer = null;
      void this.runTelemetry();
    }, delayMs);
  }

  private scheduleReading(): void {
    if (!this.running || this.sleeping) return;
    if (this.readingTimer) this.timers.clearTimeout(this.readingTimer);
    this.readingTimer = this.timers.setTimeout(() => {
      this.readingTimer = null;
      if (!this.inAlertCadence()) this.measure('routine');
      this.scheduleReading();
    }, this.scaled(this.state.cfg.readingEveryS));
  }

  /** Reprograma os ritmos quando o modo (rotina/alerta) ou a configuração mudam. */
  private rescheduleCadence(sendNow = false): void {
    if (!this.running || this.sleeping) return;
    if (sendNow) void this.sendTelemetryNow();
    else this.scheduleTelemetry();
  }

  private advanceModels(): void {
    const now = Date.now();
    const simMs = (now - this.lastModelAt) * this.speed;
    this.lastModelAt = now;
    if (simMs > 0) this.battery.advance(simMs, this.inAlertCadence());
    this.wifi.step();
  }

  /** Faz uma medição (janela do MAX30102) e guarda a leitura para a próxima telemetria. */
  private measure(mode: 'routine' | 'alert'): void {
    if (!this.onWristFlag) {
      this.log('debug', 'reading', 'Fora do pulso: sem medição');
      return;
    }
    const now = Date.now();
    const simMs = Math.max(1000, (now - this.lastPhysioAt) * this.speed);
    this.lastPhysioAt = now;
    const s = this.physio.sample(this.clock.nowLocal(), simMs, this.moving);
    this.lastHr = s.hr;
    this.lastSpo2 = s.spo2;
    const uptimeMs = this.clock.uptimeMs();
    this.readings.push({
      uptimeMs,
      epochMs: this.clock.isSynced ? this.clock.now() : null,
      hr: s.hr,
      spo2: s.spo2,
      q: s.q,
      mode,
    });
    if (this.readings.length > 500) this.readings.splice(0, this.readings.length - 500);
    this.log('debug', 'reading', `Leitura ${mode === 'alert' ? 'do alerta' : 'de rotina'}: ${s.hr} bpm, ${s.spo2}%`);
  }

  buildTelemetry(): { body: TelemetryRequest; sentReadings: BufferedReading[] } {
    const ready = this.readings.filter((r) => r.epochMs !== null).slice(0, 30);
    const still = !this.moving;
    const body: TelemetryRequest = {
      fw: this.state.fw,
      boot: this.state.bootCount,
      uptime: Math.floor(this.clock.uptimeMs() / 1000),
      ts: this.clock.now(),
      battery: { pct: this.battery.pct, mv: this.battery.mv, charging: this.battery.charging },
      wifi: { ssid: this.wifi.ssid, rssi: this.wifi.rssi },
      onWrist: this.onWristFlag,
      ...(this.inAlertCadence()
        ? { motion: { still, stillMs: still ? Math.max(0, Math.round(this.timers.now() - this.stillSinceReal)) : 0 } }
        : {}),
      queue: this.queue.size + this.deferredEvents.length,
      heap: 150_000 + Math.round(this.rng.gauss(0, 1500)),
      cfg: this.state.cfg.version,
      readings: ready.map((r) => ({ ts: r.epochMs!, hr: r.hr, spo2: r.spo2, q: r.q, mode: r.mode })),
    };
    return { body, sentReadings: ready };
  }

  private runTelemetry(): Promise<void> {
    if (this.telemetryInFlight) return this.telemetryInFlight;
    this.telemetryInFlight = this.doTelemetry().finally(() => {
      this.telemetryInFlight = null;
      if (this.running && !this.sleeping && !this.telemetryTimer) this.scheduleTelemetry();
    });
    return this.telemetryInFlight;
  }

  private async doTelemetry(): Promise<void> {
    if (!this.running || this.sleeping) return;
    this.advanceModels();
    if (this.checkBatteryCritical()) return;
    if (this.inAlertCadence()) this.measure('alert');
    const { body, sentReadings } = this.buildTelemetry();
    const sentAt = Date.now();
    const bootAtSend = this.state.bootCount;
    try {
      const { data, rttMs } = await this.api.telemetry(body);
      if (!this.running) return;
      this.markContact(rttMs, data.serverTime);
      // leituras entregues saem do buffer
      const sent = new Set(sentReadings);
      this.readings = this.readings.filter((r) => !sent.has(r));
      if (this.opts.logTelemetry !== false) {
        this.log(
          'info',
          'telemetry',
          `Telemetria ok (${rttMs} ms): bateria ${body.battery.pct}%, ${body.readings.length} leitura(s)${
            body.motion ? `, ${body.motion.still ? `parada há ${Math.round(body.motion.stillMs / 1000)} s` : 'se mexendo'}` : ''
          }`,
          { rttMs, readings: body.readings.length },
        );
      }
      this.emit('telemetry', { request: body, response: data, rttMs });
      this.handleTelemetryResponse(data, sentAt);
      if (this.awaitingSelfTest && bootAtSend === this.state.bootCount) this.completeSelfTest();
    } catch (err) {
      if (!this.running) return;
      const e = err instanceof DeviceApiError ? err : new DeviceApiError(String(err), 0);
      const firstFailure = this.connected || this.offlineSince === null;
      this.markFailure(e);
      // primeira falha em destaque; as seguintes só de minuto em minuto (a linha de estado mostra o resto)
      const now = Date.now();
      if (firstFailure || now - this.lastTelemetryFailureLog >= 60_000) {
        this.lastTelemetryFailureLog = now;
        this.log('warn', 'telemetry', `Telemetria falhou: ${e.message}`);
      } else {
        this.log('debug', 'telemetry', `Telemetria falhou: ${e.message}`);
      }
      this.emit('telemetry-error', { error: e.message, status: e.status });
    } finally {
      this.emitState();
    }
  }

  private handleTelemetryResponse(res: TelemetryResponse, sentAt: number): void {
    // configuração remota
    if (res.cfg && res.cfg.version !== this.state.cfg.version) this.applyConfig(res.cfg);
    // acompanhamento do alerta
    if (res.followUp) {
      if (this.machine.enterFollowUp(res.followUp.alertId)) {
        this.followUpSince = Date.now();
        this.log('warn', 'alert', `Alerta aberto no servidor: leituras a cada ${this.state.cfg.alertReadingS} s`, {
          alertId: res.followUp.alertId,
        });
        this.emit('follow-up', { alertId: res.followUp.alertId });
        this.rescheduleCadence();
      }
    } else if (this.machine.phase === 'followUp' && sentAt >= this.followUpSince) {
      const id = this.machine.alertId;
      this.machine.exitFollowUp();
      this.physio.releaseStress();
      this.moving = true;
      this.log('info', 'alert', 'Alerta encerrado no painel: voltando à rotina');
      this.emit('follow-up-ended', { alertId: id });
      this.rescheduleCadence();
    }
    // atualização remota
    if (res.ota) void this.handleOtaOffer(res.ota);
  }

  private applyConfig(cfg: DeviceConfig): void {
    const parsed = deviceConfigSchema.safeParse(cfg);
    if (!parsed.success) {
      this.log('error', 'config', 'Configuração recebida é inválida e foi ignorada');
      return;
    }
    this.state.cfg = parsed.data;
    this.saveState();
    this.machine.windowMs = parsed.data.cancelWindowS * 1000 * this.windowScale;
    this.machine.sosHoldMs = parsed.data.sosHoldMs * this.windowScale;
    this.log(
      'info',
      'config',
      `Configuração ${parsed.data.version} aplicada: telemetria a cada ${parsed.data.telemetryS} s, leituras a cada ${parsed.data.readingEveryS} s, janela de ${parsed.data.cancelWindowS} s, impacto ≥ ${fmt1(parsed.data.fall.impactG)} g`,
    );
    this.emit('config', parsed.data);
    this.scheduleReading();
    this.scheduleTelemetry();
  }

  private markContact(rttMs: number, serverTime: number): void {
    const wasConnected = this.connected;
    this.connected = true;
    this.lastContactAt = Date.now();
    this.lastRttMs = rttMs;
    this.lastError = null;
    if (!wasConnected && this.offlineSince !== null) {
      this.log('info', 'net', `Conexão restabelecida depois de ${Math.round((Date.now() - this.offlineSince) / 1000)} s`);
    }
    this.offlineSince = null;
    this.lastOfflineVibration = null;
    if (this.clock.applyServerTime(serverTime, rttMs)) this.onClockSynced();
  }

  private markFailure(e: DeviceApiError): void {
    this.connected = false;
    this.lastError = e.message;
    if (this.offlineSince === null) this.offlineSince = Date.now();
    if (e.status === 401 || e.status === 403) {
      this.log('error', 'net', `Token recusado (${e.code ?? e.status}). Confira o token da pulseira; nova tentativa em 5 min`);
    }
  }

  private onClockSynced(): void {
    this.log('info', 'clock', 'Relógio acertado pelo horário do servidor');
    for (const r of this.readings) if (r.epochMs === null) r.epochMs = this.clock.uptimeToEpoch(r.uptimeMs);
    const deferred = this.deferredEvents;
    this.deferredEvents = [];
    for (const build of deferred) this.pushEvent(build);
    this.emit('clock-synced', {});
  }

  // -------------------------------------------------------------------------
  // Manutenção periódica: bateria crítica, aviso de sem conexão
  // -------------------------------------------------------------------------

  private housekeeping(): void {
    if (!this.running) return;
    if (!this.sleeping) {
      this.advanceModels();
      this.checkBatteryCritical();
      this.checkOfflineVibration();
    }
    this.emitState();
  }

  private checkOfflineVibration(): void {
    if (this.connected || this.offlineSince === null) return;
    const now = Date.now();
    const threshold = (2 * 60_000) / this.speed;
    if (now - this.offlineSince < threshold) return;
    const repeatMin = this.state.cfg.offlineVibrateMin;
    if (this.lastOfflineVibration === null || (repeatMin > 0 && now - this.lastOfflineVibration >= (repeatMin * 60_000) / this.speed)) {
      this.lastOfflineVibration = now;
      this.vibrate('offline');
      this.log('warn', 'net', 'Sem conexão com a rede há mais de 2 min (RF08)');
    }
  }

  /** Bateria crítica sem carregador: sono profundo de proteção (D07). Retorna true se dormiu. */
  private checkBatteryCritical(): boolean {
    if (this.sleeping || this.battery.plugged || this.battery.exact > 1) return false;
    this.sleeping = true;
    this.stopLoops();
    this.housekeepingTimer = setInterval(() => this.housekeeping(), 1000);
    this.housekeepingTimer.unref?.();
    this.machine.reset();
    this.log('error', 'battery', 'Bateria crítica: entrando em sono profundo até ir para o carregador (tecla l)');
    this.emit('sleep', {});
    this.emitState();
    return true;
  }

  // -------------------------------------------------------------------------
  // Reinicialização e OTA
  // -------------------------------------------------------------------------

  /** Reinicia a pulseira virtual (RAM perdida; fila e estado preservados). */
  reboot(reason: ResetReason, fw?: string, partition?: Partition): void {
    this.stopLoops();
    this.machine.reset();
    this.readings = [];
    this.clock.reboot();
    if (fw) this.state.fw = fw;
    if (partition) this.state.partition = partition;
    this.state.bootCount += 1;
    this.saveState();
    this.moving = true;
    this.log('info', 'boot', `Reinicializando (${reason}) → firmware ${this.state.fw} na partição ${this.state.partition}`);
    this.emit('reboot', { reason, fw: this.state.fw, partition: this.state.partition });
    this.pushBootEvent(reason);
    this.startLoops();
    this.emitState();
  }

  private async handleOtaOffer(offer: OtaOffer): Promise<void> {
    if (this.otaBusy || this.otaHandled.has(offer.jobId) || this.state.failedOtaJobs.includes(offer.jobId)) return;
    if (this.state.pendingOta) return; // já instalada, aguardando autoteste
    if (offer.version === this.state.fw) {
      this.log('info', 'ota', `Versão ${offer.version} já instalada: confirmando`);
      this.otaHandled.add(offer.jobId);
      this.pushOtaEvent(offer.jobId, 'succeeded', offer.version);
      return;
    }
    // pré-condições na própria pulseira (RN06, RNF09)
    let blocker: 'low_battery' | 'alert_pending' | null = null;
    if (this.battery.pct < DEFAULTS.otaMinBatteryPct) blocker = 'low_battery';
    else if (!this.machine.isIdle) blocker = 'alert_pending';
    if (blocker) {
      const key = `${offer.jobId}:${blocker}`;
      if (!this.otaPostponed.has(key)) {
        this.otaPostponed.add(key);
        this.log(
          'warn',
          'ota',
          `Atualização ${offer.version} adiada: ${blocker === 'low_battery' ? `bateria em ${this.battery.pct}% (mínimo ${DEFAULTS.otaMinBatteryPct}%)` : 'há alerta em andamento'}`,
        );
        this.pushOtaEvent(offer.jobId, 'postponed', offer.version, blocker);
      }
      return;
    }

    this.otaBusy = true;
    this.otaHandled.add(offer.jobId);
    const failMode = this.opts.otaFail ?? 'none';
    try {
      this.log('info', 'ota', `Baixando o firmware ${offer.version} (${Math.round(offer.size / 1024)} KB)…`);
      this.pushOtaEvent(offer.jobId, 'downloading', offer.version);
      let bytes: Buffer;
      try {
        if (failMode === 'download') throw new DeviceApiError('Conexão caiu no meio do download (simulado)', 0);
        bytes = (await this.api.downloadFirmware(offer.url)).data.bytes;
      } catch (err) {
        this.log('error', 'ota', `Download falhou: ${err instanceof Error ? err.message : String(err)}`);
        this.failOta(offer, 'download_failed');
        return;
      }
      if (failMode === 'corrupt' && bytes.length > 0) {
        bytes = Buffer.from(bytes);
        const mid = Math.floor(bytes.length / 2);
        bytes[mid] = (bytes[mid] ?? 0) ^ 0xff;
        this.log('warn', 'ota', 'Simulando corrupção local do arquivo baixado');
      }
      const sha = sha256Hex(bytes);
      if (sha !== offer.sha256) {
        this.log('error', 'ota', `Integridade reprovada: SHA-256 ${sha.slice(0, 12)}… difere de ${offer.sha256.slice(0, 12)}… — imagem descartada`);
        this.failOta(offer, 'sha256_mismatch');
        return;
      }
      const invalid = validateImage(bytes, offer);
      if (invalid) {
        this.log('error', 'ota', `Imagem inválida: ${invalid}`);
        this.failOta(offer, 'image_invalid');
        return;
      }
      // gravação na partição livre (simulada) e troca da partição de boot
      const target: Partition = this.state.partition === 'ota_0' ? 'ota_1' : 'ota_0';
      this.state.pendingOta = {
        jobId: offer.jobId,
        version: offer.version,
        previousVersion: this.state.fw,
        previousPartition: this.state.partition,
      };
      this.saveState();
      this.log('info', 'ota', `Imagem ${offer.version} verificada e gravada em ${target}; reiniciando`);
      this.pushOtaEvent(offer.jobId, 'installed', offer.version);
      await Promise.race([this.flushQueue(), delay(3000)]);
      this.otaBusy = false;
      if (!this.running) return; // desligada durante a gravação: o autoteste roda na próxima vez
      this.reboot('software', offer.version, target);
      this.beginSelfTest();
    } finally {
      this.otaBusy = false;
    }
  }

  private failOta(offer: OtaOffer, error: 'download_failed' | 'sha256_mismatch' | 'image_invalid'): void {
    this.state.failedOtaJobs = [...this.state.failedOtaJobs.slice(-19), offer.jobId];
    this.saveState();
    this.pushOtaEvent(offer.jobId, 'failed', offer.version, error);
    this.log('info', 'ota', `Continuando na versão ${this.state.fw}`);
  }

  /** Autoteste da versão nova (sensores, Wi-Fi e telemetria aceita) — RF10, UC04 6a. */
  private beginSelfTest(): void {
    const p = this.state.pendingOta;
    if (!p) return;
    if ((this.opts.otaFail ?? 'none') === 'self-test') {
      this.log('error', 'ota', `Autoteste da versão ${p.version} falhou (sensor não respondeu — simulado): voltando para ${p.previousVersion}`);
      this.state.failedOtaJobs = [...this.state.failedOtaJobs.slice(-19), p.jobId];
      this.state.pendingOta = null;
      this.saveState();
      this.reboot('software', p.previousVersion, p.previousPartition);
      this.pushOtaEvent(p.jobId, 'rolled_back', p.version, 'self_test_failed');
      return;
    }
    this.log('info', 'ota', `Autoteste da versão ${p.version}: aguardando a primeira telemetria aceita`);
    this.awaitingSelfTest = true;
    if (this.selfTestTimer) this.timers.clearTimeout(this.selfTestTimer);
    this.selfTestTimer = this.timers.setTimeout(() => {
      this.selfTestTimer = null;
      if (!this.awaitingSelfTest || !this.state.pendingOta) return;
      const pending = this.state.pendingOta;
      this.awaitingSelfTest = false;
      this.log('error', 'ota', `Autoteste da versão ${pending.version} não terminou em 120 s: voltando para ${pending.previousVersion}`);
      this.state.failedOtaJobs = [...this.state.failedOtaJobs.slice(-19), pending.jobId];
      this.state.pendingOta = null;
      this.saveState();
      this.reboot('software', pending.previousVersion, pending.previousPartition);
      this.pushOtaEvent(pending.jobId, 'rolled_back', pending.version, 'self_test_failed');
    }, Math.max(1000, 120_000 / this.speed));
  }

  private completeSelfTest(): void {
    const p = this.state.pendingOta;
    this.awaitingSelfTest = false;
    if (this.selfTestTimer) this.timers.clearTimeout(this.selfTestTimer);
    this.selfTestTimer = null;
    if (!p) return;
    this.state.pendingOta = null;
    this.saveState();
    this.vibrate('otaDone');
    this.log('info', 'ota', `Versão ${p.version} confirmada (autoteste ok)`);
    this.pushOtaEvent(p.jobId, 'succeeded', p.version);
  }

  // -------------------------------------------------------------------------
  // Estado persistido
  // -------------------------------------------------------------------------

  private loadState(): PersistedState {
    const base = mergeConfig(deviceConfigSchema.parse(DEFAULT_DEVICE_CONFIG), this.opts.initialConfig);
    const fresh: PersistedState = {
      version: 1,
      serial: this.serial,
      bootCount: 0,
      fw: this.opts.fw ?? DEFAULT_FW,
      partition: 'ota_0',
      cfg: base,
      pendingOta: null,
      failedOtaJobs: [],
    };
    if (!this.stateFile) return fresh;
    const saved = readJson<PersistedState>(this.stateFile);
    if (!saved || saved.serial !== this.serial) return fresh;
    const cfg = deviceConfigSchema.safeParse(saved.cfg);
    const state: PersistedState = {
      ...fresh,
      bootCount: Number.isInteger(saved.bootCount) ? saved.bootCount : 0,
      fw: typeof saved.fw === 'string' ? saved.fw : fresh.fw,
      partition: saved.partition === 'ota_1' ? 'ota_1' : 'ota_0',
      cfg: this.opts.initialConfig ? base : cfg.success ? cfg.data : base,
      pendingOta: saved.pendingOta ?? null,
      failedOtaJobs: Array.isArray(saved.failedOtaJobs) ? saved.failedOtaJobs : [],
    };
    if (this.opts.fw && this.opts.fw !== state.fw && !state.pendingOta) state.fw = this.opts.fw;
    return state;
  }

  private saveState(): void {
    if (this.stateFile) writeJsonAtomic(this.stateFile, this.state);
  }

  /** Apaga estado e fila desta pulseira (como gravar o firmware do zero). */
  static wipe(dataDir: string, serial: string): void {
    fs.rmSync(path.resolve(dataDir, serial), { recursive: true, force: true });
  }

  // -------------------------------------------------------------------------
  // Utilidades
  // -------------------------------------------------------------------------

  private vibrate(p: VibrationPattern): void {
    this.log('info', 'vibration', describeVibration(p), { pattern: p });
    this.emit('vibration', p);
  }

  private log(level: LogLevel, kind: LogKind, msg: string, data?: Record<string, unknown>): void {
    const entry: LogEntry = { ts: Date.now(), serial: this.serial, level, kind, msg, ...(data ? { data } : {}) };
    try {
      this.sink(entry);
    } catch {
      /* o registro nunca derruba a pulseira */
    }
    this.emit('log', entry);
  }

  private emitState(): void {
    this.emit('state', this.snapshot());
  }
}

/** Confere a imagem como o ESP-IDF faria: byte mágico 0xE9 e versão embutida coerente. */
export function validateImage(bytes: Buffer, offer: OtaOffer): string | null {
  if (bytes.length !== offer.size) return `tamanho ${bytes.length} difere do anunciado (${offer.size})`;
  if (bytes[0] !== 0xe9) return 'byte mágico da imagem ESP32 ausente (0xE9)';
  const marker = 'ELDERWATCH_FW_VERSION=';
  const idx = bytes.indexOf(marker);
  if (idx >= 0) {
    const tail = bytes.subarray(idx + marker.length, idx + marker.length + 16).toString('latin1');
    const m = /^(\d+\.\d+\.\d+)/.exec(tail);
    if (m && m[1] !== offer.version) return `a imagem diz ser a versão ${m[1]}, mas a oferta é ${offer.version}`;
  }
  return null;
}

export function phaseLabel(p: AlertPhase): string {
  switch (p) {
    case 'idle':
      return 'rotina';
    case 'holding':
      return 'segurando o SOS';
    case 'window':
      return 'janela de cancelamento';
    case 'pending':
      return 'alerta na fila';
    case 'followUp':
      return 'alerta aberto';
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function fmt1(n: number): string {
  return round1(n).toFixed(1).replace('.', ',');
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export { clamp };
