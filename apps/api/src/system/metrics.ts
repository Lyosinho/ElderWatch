/**
 * Medidas desta instância para a tela "Saúde do sistema": tempo das requisições HTTP (janela de
 * 15 min), tarefas periódicas e eventos repetidos descartados. Ficam em memória porque descrevem o
 * processo; com várias instâncias, cada uma informa as suas.
 */
import { percentile, SystemJob, type LatencyStats } from '@elderwatch/shared';

export enum HttpGroup {
  Device = 'device',
  Panel = 'panel',
}

const WINDOW_MS = 15 * 60_000;
const MAX_SAMPLES = 5_000;

/** Rotas de /api fora das medidas: o tempo real dura a conexão inteira e a tela mede a si mesma. */
const UNMEASURED_ROUTES = new Set(['/api/stream', '/api/admin/system']);

interface HttpSample {
  at: number;
  ms: number;
  error: boolean;
}

export interface JobStats {
  everyS: number;
  runs: number;
  lastRunAt: Date | null;
  lastMs: number | null;
  lastError: string | null;
}

export function httpGroupOf(routeUrl: string | undefined): HttpGroup | null {
  if (!routeUrl?.startsWith('/api/') || UNMEASURED_ROUTES.has(routeUrl)) return null;
  return routeUrl.startsWith('/api/device/') ? HttpGroup.Device : HttpGroup.Panel;
}

function roundMs(v: number | null): number | null {
  return v === null ? null : Math.round(v);
}

function errorMessage(error: unknown): string | null {
  if (error === null || error === undefined) return null;
  return error instanceof Error ? error.message : String(error);
}

export class SystemMetrics {
  readonly startedAt = new Date();
  /** Eventos que a pulseira reenviou e a chave de idempotência descartou. */
  duplicatesIgnored = 0;
  /** Trocado pela eleição de líder quando o banco é PostgreSQL. */
  isLeader: () => boolean = () => true;
  private readonly http: Record<HttpGroup, HttpSample[]> = { [HttpGroup.Device]: [], [HttpGroup.Panel]: [] };
  private readonly jobs = new Map<SystemJob, JobStats>();

  recordHttp(group: HttpGroup, ms: number, statusCode: number, at = Date.now()): void {
    const samples = this.http[group];
    samples.push({ at, ms, error: statusCode >= 500 });
    if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
  }

  httpStats(group: HttpGroup, now = Date.now()): LatencyStats & { errors: number } {
    const recent = this.http[group].filter((s) => now - s.at <= WINDOW_MS);
    const ms = recent.map((s) => s.ms);
    return {
      n: recent.length,
      p50Ms: roundMs(percentile(ms, 50)),
      p95Ms: roundMs(percentile(ms, 95)),
      p99Ms: roundMs(percentile(ms, 99)),
      errors: recent.filter((s) => s.error).length,
    };
  }

  registerJob(name: SystemJob, everyMs: number): void {
    this.jobs.set(name, { everyS: everyMs / 1000, runs: 0, lastRunAt: null, lastMs: null, lastError: null });
  }

  recordJob(name: SystemJob, startedAt: Date, ms: number, error: unknown): void {
    const job = this.jobs.get(name);
    if (!job) return;
    job.runs += 1;
    job.lastRunAt = startedAt;
    job.lastMs = Math.round(ms);
    job.lastError = errorMessage(error);
  }

  jobList(): Array<{ name: SystemJob } & JobStats> {
    return Object.values(SystemJob).flatMap((name) => {
      const job = this.jobs.get(name);
      return job ? [{ name, ...job }] : [];
    });
  }
}
