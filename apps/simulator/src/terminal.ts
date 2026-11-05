/**
 * Interface de terminal: linhas de registro rolando e, embaixo, uma linha de estado por
 * pulseira, redesenhada a cada segundo. Sem TTY (ex.: saída redirecionada) só imprime o registro.
 */
import { formatClock } from '@elderwatch/shared';
import type { BraceletSnapshot } from './bracelet.js';

export const HELP_LINE =
  'Teclas: q queda · s SOS · c cancelar · m mexer/parar · w pulso · o rede · b bateria · l carregador · t telemetria · h ajuda · x sair';

export const HELP_TEXT = [
  'Teclas da pulseira selecionada:',
  '  q  queda detectada (abre a janela de cancelamento)',
  '  s  SOS: segura o botão pelo tempo exigido (1 s padrão)',
  '  c  toque: cancela o alerta dentro da janela',
  '  m  a pessoa se mexe / fica parada (durante o alerta)',
  '  w  tira / coloca a pulseira no pulso',
  '  o  desliga / liga o Wi-Fi (eventos ficam na fila)',
  '  b  bateria: 80% → 40% → 18% → 5%',
  '  l  coloca / tira do carregador',
  '  t  envia a telemetria agora',
  '  1–9 escolhe a pulseira (com várias)',
  '  h  esta ajuda    x  sair (Ctrl+C também)',
].join('\n');

export interface TerminalUiOptions {
  out?: NodeJS.WriteStream;
  /** Desenhar as linhas de estado (padrão: só se a saída for um terminal). */
  status?: boolean;
  color?: boolean;
}

export class TerminalUi {
  private readonly out: NodeJS.WriteStream;
  private readonly statusEnabled: boolean;
  readonly color: boolean;
  private drawn = 0;
  private provider: () => string[] = () => [];
  private timer: NodeJS.Timeout | null = null;

  constructor(opts: TerminalUiOptions = {}) {
    this.out = opts.out ?? process.stdout;
    this.statusEnabled = opts.status ?? !!this.out.isTTY;
    this.color = opts.color ?? (!!this.out.isTTY && !process.env.NO_COLOR);
  }

  setStatusProvider(p: () => string[]): void {
    this.provider = p;
    if (this.statusEnabled && !this.timer) {
      this.timer = setInterval(() => this.redraw(), 1000);
      this.timer.unref?.();
    }
  }

  /** Imprime uma linha acima das linhas de estado. */
  print(line: string): void {
    this.clear();
    this.out.write(`${line}\n`);
    this.draw();
  }

  redraw(): void {
    this.clear();
    this.draw();
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.clear();
  }

  private clear(): void {
    if (!this.statusEnabled || this.drawn === 0) return;
    let seq = '\r';
    if (this.drawn > 1) seq += `\x1b[${this.drawn - 1}A`;
    seq += '\x1b[J';
    this.out.write(seq);
    this.drawn = 0;
  }

  private draw(): void {
    if (!this.statusEnabled) return;
    const width = Math.max(40, (this.out.columns ?? 120) - 1);
    const lines = this.provider().map((l) => truncate(l, width));
    if (lines.length === 0) return;
    const text = this.color ? lines.map((l) => `\x1b[7m${l}\x1b[0m`).join('\n') : lines.join('\n');
    this.out.write(text);
    this.drawn = lines.length;
  }
}

function truncate(s: string, width: number): string {
  return s.length <= width ? s : `${s.slice(0, width - 1)}…`;
}

/** Linha de estado de uma pulseira. */
export function formatStatus(s: BraceletSnapshot, opts: { selected?: boolean; index?: number } = {}): string {
  const parts: string[] = [];
  const marker = opts.selected ? '>' : ' ';
  const idx = opts.index !== undefined ? `${opts.index + 1} ` : '';
  parts.push(`${marker}${idx}${s.serial}${s.name ? ` ${s.name.split(' ')[0]}` : ''} v${s.fw}`);
  if (s.sleeping) {
    parts.push('DORMINDO (bateria crítica, tecla l)');
    return parts.join(' | ');
  }
  parts.push(`bateria ${s.batteryPct}%${s.charging ? ' carregando' : s.plugged ? ' na tomada' : ''}`);
  parts.push(s.networkUp ? `${s.ssid} ${s.rssi} dBm` : 'SEM REDE');
  parts.push(s.onWrist ? `${s.lastHr ?? '--'} bpm ${s.lastSpo2 ?? '--'}%` : 'fora do pulso');
  switch (s.phase) {
    case 'idle':
      parts.push('rotina');
      break;
    case 'holding':
      parts.push('segurando SOS…');
      break;
    case 'window':
      parts.push(
        `JANELA ${s.windowTrigger === 'fall' ? 'queda' : 'SOS'} ${Math.ceil(s.windowRemainingMs / 1000)} s (c cancela)`,
      );
      break;
    case 'pending':
      parts.push('ALERTA na fila');
      break;
    case 'followUp':
      parts.push(`ALERTA aberto${s.moving ? ' · se mexendo' : ` · parada há ${formatClock(s.stillForMs)}`}`);
      break;
  }
  parts.push(`fila ${s.queueSize}`);
  if (!s.clockSynced) parts.push('sem hora');
  if (s.ota) parts.push(`OTA ${s.ota.version} ${s.ota.status}`);
  if (s.connected && s.lastRttMs !== null) parts.push(`servidor ${s.lastRttMs} ms`);
  else if (s.offlineSinceMs !== null) parts.push(`sem servidor há ${formatClock(s.offlineSinceMs)}`);
  else parts.push('conectando…');
  return parts.join(' | ');
}
