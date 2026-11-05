/**
 * Cliente HTTP da pulseira (PROTOCOLO.md). Tudo o que sai é validado com os esquemas do
 * pacote compartilhado antes do envio, e tudo o que volta é validado antes de ser usado.
 */
import crypto from 'node:crypto';
import {
  DEVICE_API_PREFIX,
  deviceEventSchema,
  eventsRequestSchema,
  eventsResponseSchema,
  telemetryRequestSchema,
  telemetryResponseSchema,
  type DeviceEvent,
  type EventsResponse,
  type TelemetryRequest,
  type TelemetryResponse,
} from '@elderwatch/shared';

export type FetchLike = typeof fetch;

/** Erro de comunicação com o servidor, com a ação que a pulseira deve tomar. */
export class DeviceApiError extends Error {
  constructor(
    message: string,
    /** Status HTTP (0 = sem resposta: rede, tempo esgotado ou modo sem rede). */
    readonly status: number,
    /** Código do corpo de erro (`invalid_token`, `rate_limited`…), quando houver. */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'DeviceApiError';
  }

  /** Espera sugerida antes da próxima tentativa (PROTOCOLO.md, seção 4); null = espera crescente. */
  get fixedRetryMs(): number | null {
    if (this.status === 401 || this.status === 403) return 5 * 60_000;
    if (this.status === 429) return 30_000;
    return null;
  }
}

export interface DeviceApiClientOptions {
  /** Endereço do backend, ex.: `http://localhost:3000`. */
  baseUrl: string;
  token: string;
  fwVersion: () => string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  /** Quando devolve true, as chamadas falham na hora (Wi-Fi desligado no simulador). */
  isOffline?: () => boolean;
}

export interface Timed<T> {
  data: T;
  rttMs: number;
}

export class DeviceApiClient {
  private readonly base: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(private readonly opts: DeviceApiClientOptions) {
    this.base = opts.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
  }

  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = {
      Authorization: `Bearer ${this.opts.token}`,
      'X-Firmware-Version': this.opts.fwVersion(),
    };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }

  private ensureOnline(): void {
    if (this.opts.isOffline?.()) throw new DeviceApiError('Sem rede Wi-Fi (modo sem rede do simulador)', 0, 'offline');
  }

  private async request(method: string, url: string, body?: unknown): Promise<{ res: Response; rttMs: number }> {
    this.ensureOnline();
    const started = performance.now();
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: this.headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new DeviceApiError(`Falha de rede: ${networkReason(err)}`, 0, 'network');
    }
    const rttMs = Math.round(performance.now() - started);
    if (!res.ok) {
      let code: string | null = null;
      try {
        const j = (await res.json()) as { error?: unknown };
        if (typeof j?.error === 'string') code = j.error;
      } catch {
        /* corpo vazio */
      }
      throw new DeviceApiError(`Servidor respondeu ${res.status}${code ? ` (${code})` : ''}`, res.status, code);
    }
    return { res, rttMs };
  }

  /** `POST /telemetry`. */
  async telemetry(body: TelemetryRequest): Promise<Timed<TelemetryResponse>> {
    const payload = telemetryRequestSchema.parse(body);
    const { res, rttMs } = await this.request('POST', `${this.base}${DEVICE_API_PREFIX}/telemetry`, payload);
    const parsed = telemetryResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new DeviceApiError('Resposta de telemetria fora do protocolo', res.status, 'invalid_response');
    return { data: parsed.data, rttMs };
  }

  /** `POST /events` com até 20 eventos. */
  async events(events: DeviceEvent[]): Promise<Timed<EventsResponse>> {
    for (const e of events) deviceEventSchema.parse(e);
    const payload = eventsRequestSchema.parse({ events });
    const { res, rttMs } = await this.request('POST', `${this.base}${DEVICE_API_PREFIX}/events`, payload);
    const parsed = eventsResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new DeviceApiError('Resposta de eventos fora do protocolo', res.status, 'invalid_response');
    return { data: parsed.data, rttMs };
  }

  /** `GET /firmware/:jobId` — devolve o binário e os cabeçalhos informativos. */
  async downloadFirmware(url: string): Promise<
    Timed<{ bytes: Buffer; sha256Header: string | null; versionHeader: string | null; sha256: string }>
  > {
    const full = /^https?:\/\//.test(url) ? url : `${this.base}${url.startsWith('/') ? '' : '/'}${url}`;
    this.ensureOnline();
    const started = performance.now();
    let res: Response;
    try {
      res = await this.fetchImpl(full, { method: 'GET', headers: this.headers(false), signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      throw new DeviceApiError(`Falha no download: ${networkReason(err)}`, 0, 'network');
    }
    if (!res.ok) throw new DeviceApiError(`Download respondeu ${res.status}`, res.status, null);
    const bytes = Buffer.from(await res.arrayBuffer());
    const rttMs = Math.round(performance.now() - started);
    return {
      data: {
        bytes,
        sha256Header: res.headers.get('x-firmware-sha256'),
        versionHeader: res.headers.get('x-firmware-version'),
        sha256: sha256Hex(bytes),
      },
      rttMs,
    };
  }
}

/** Motivo legível de uma falha do fetch (ECONNREFUSED, tempo esgotado…). */
export function networkReason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'tempo esgotado';
  const code = (err as { cause?: { code?: string } }).cause?.code;
  switch (code) {
    case 'ECONNREFUSED':
      return 'o servidor recusou a conexão (ele está ligado?)';
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'endereço do servidor não encontrado';
    case 'ECONNRESET':
      return 'a conexão caiu';
    case 'UND_ERR_CONNECT_TIMEOUT':
    case 'ETIMEDOUT':
      return 'tempo esgotado ao conectar';
    default:
      return code ? `${err.message} (${code})` : err.message;
  }
}

export function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
