/**
 * Registro de acontecimentos da pulseira virtual: texto legível (pt-BR) ou JSON por linha.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogKind =
  | 'boot'
  | 'telemetry'
  | 'reading'
  | 'alert'
  | 'vibration'
  | 'queue'
  | 'net'
  | 'ota'
  | 'config'
  | 'clock'
  | 'battery'
  | 'wrist'
  | 'motion'
  | 'script'
  | 'scenario'
  | 'provision'
  | 'system';

export interface LogEntry {
  /** Horário real do computador (epoch ms). */
  ts: number;
  serial: string;
  level: LogLevel;
  kind: LogKind;
  msg: string;
  data?: Record<string, unknown>;
}

export type LogSink = (entry: LogEntry) => void;

export const silentSink: LogSink = () => {};

/** Guarda tudo em memória (útil em testes). */
export function memorySink(): LogSink & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const sink = ((e: LogEntry) => {
    entries.push(e);
  }) as LogSink & { entries: LogEntry[] };
  sink.entries = entries;
  return sink;
}

const LEVEL_TAG: Record<LogLevel, string> = { debug: '·', info: ' ', warn: '!', error: 'x' };

function hhmmss(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Formata uma entrada para leitura humana: "14:32:05 EW-0001 ! alerta  Queda detectada…". */
export function formatEntry(e: LogEntry, color = false): string {
  const tag = LEVEL_TAG[e.level];
  const kind = e.kind.padEnd(9);
  let line = `${hhmmss(e.ts)} ${e.serial} ${tag} ${kind} ${e.msg}`;
  if (color) {
    const c =
      e.level === 'error'
        ? '\x1b[31m'
        : e.level === 'warn'
          ? '\x1b[33m'
          : e.kind === 'alert' || e.kind === 'vibration'
            ? '\x1b[38;5;208m'
            : e.level === 'debug'
              ? '\x1b[2m'
              : '';
    if (c) line = `${c}${line}\x1b[0m`;
  }
  return line;
}

/** Linha JSON (uma por acontecimento) para `--log json`. */
export function formatJson(e: LogEntry): string {
  return JSON.stringify({ ...e, time: new Date(e.ts).toISOString() });
}
