/**
 * Servidor falso (node:http) que implementa o mínimo do protocolo da pulseira para os testes
 * do simulador. Ele valida cada requisição com os esquemas compartilhados e registra o que
 * recebeu, para que os testes confiram exatamente o que a pulseira virtual enviou.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_DEVICE_CONFIG,
  deviceConfigSchema,
  deviceEventSchema,
  eventsRequestSchema,
  telemetryRequestSchema,
  type DeviceConfig,
  type DeviceEvent,
  type EventResult,
  type OtaOffer,
  type TelemetryRequest,
} from '@elderwatch/shared';

export const TEST_TOKEN = `ewd.EW-0001.${'A'.repeat(43)}`;

export interface OtaSetup {
  offer: OtaOffer;
  binary: Buffer;
  /** Corrompe bytes no envio (o SHA anunciado continua o original). */
  corruptDownload?: boolean;
}

export class FakeDeviceServer {
  url = '';
  readonly telemetry: TelemetryRequest[] = [];
  /** Eventos válidos recebidos, inclusive repetições. */
  readonly events: DeviceEvent[] = [];
  /** Erros de validação do que a pulseira enviou (deve ficar vazio). */
  readonly protocolErrors: string[] = [];
  readonly alertIds = new Map<string, string>();
  readonly seen = new Set<string>();
  /** Alerta aberto informado em `followUp`. */
  followUp: string | null = null;
  /** Ao criar um alerta, já o deixa aberto em `followUp`. */
  autoFollowUp = true;
  cfg: DeviceConfig = deviceConfigSchema.parse(DEFAULT_DEVICE_CONFIG);
  /** Responde 503 em tudo (servidor fora do ar). */
  down = false;
  /** Pulseira inativa: alertas e cancelamentos voltam `ignored`. */
  inactive = false;
  /** Processa os eventos mas responde 500 (resposta perdida) nas próximas N chamadas de /events. */
  dropEventResponses = 0;
  /** Responde 400 nas próximas N chamadas de /events. */
  rejectEventBatches = 0;
  /** Permite forçar o resultado de um evento. */
  resultOverride: ((ev: DeviceEvent) => EventResult | null) | null = null;
  /** Deslocamento do `serverTime` (simula relógio da pulseira errado). */
  serverTimeOffsetMs = 0;
  ota: OtaSetup | null = null;
  otaFinished = false;
  downloads = 0;
  private server: http.Server | null = null;
  private waiters: Array<() => void> = [];

  constructor(readonly token: string = TEST_TOKEN) {}

  async start(): Promise<this> {
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    const { port } = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    this.server.closeAllConnections?.();
    await new Promise<void>((r) => this.server!.close(() => r()));
    this.server = null;
  }

  eventsOfType<T extends DeviceEvent['type']>(type: T): Extract<DeviceEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<DeviceEvent, { type: T }> => e.type === type);
  }

  /** Espera até `predicate` ficar verdadeiro (reavaliado a cada requisição). */
  waitUntil(predicate: () => boolean, timeoutMs = 8000, what = 'condição'): Promise<void> {
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== check);
        reject(new Error(`Tempo esgotado esperando ${what}`));
      }, timeoutMs);
      const check = () => {
        if (predicate()) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== check);
          resolve();
        }
      };
      this.waiters.push(check);
    });
  }

  private notify(): void {
    for (const w of [...this.waiters]) w();
  }

  private json(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private async body(req: http.IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    return text ? JSON.parse(text) : null;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      if (this.down) return this.json(res, 503, { error: 'unavailable' });
      if (req.headers.authorization !== `Bearer ${this.token}`) return this.json(res, 401, { error: 'invalid_token' });
      if (!/^\d+\.\d+\.\d+$/.test(String(req.headers['x-firmware-version'] ?? ''))) {
        this.protocolErrors.push(`X-Firmware-Version ausente em ${req.url}`);
      }
      const url = req.url ?? '';
      if (req.method === 'POST' && url === '/api/device/v1/telemetry') return await this.telemetryRoute(req, res);
      if (req.method === 'POST' && url === '/api/device/v1/events') return await this.eventsRoute(req, res);
      const fw = /^\/api\/device\/v1\/firmware\/([0-9a-f-]+)$/.exec(url);
      if (req.method === 'GET' && fw) return this.firmwareRoute(fw[1]!, res);
      return this.json(res, 404, { error: 'not_found' });
    } finally {
      setImmediate(() => this.notify());
    }
  }

  private async telemetryRoute(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const raw = await this.body(req);
    const parsed = telemetryRequestSchema.safeParse(raw);
    if (!parsed.success) {
      this.protocolErrors.push(`telemetria: ${parsed.error.message}`);
      return this.json(res, 400, { error: 'bad_request' });
    }
    this.telemetry.push(parsed.data);
    this.json(res, 200, {
      serverTime: Date.now() + this.serverTimeOffsetMs,
      ...(parsed.data.cfg !== this.cfg.version ? { cfg: this.cfg } : {}),
      followUp: this.followUp ? { alertId: this.followUp } : null,
      ota: this.ota && !this.otaFinished ? this.ota.offer : null,
    });
  }

  private async eventsRoute(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const raw = await this.body(req);
    const batch = eventsRequestSchema.safeParse(raw);
    if (!batch.success) {
      this.protocolErrors.push(`lote: ${batch.error.message}`);
      return this.json(res, 400, { error: 'bad_request' });
    }
    if (this.rejectEventBatches > 0) {
      this.rejectEventBatches -= 1;
      return this.json(res, 400, { error: 'bad_request' });
    }
    const results: EventResult[] = [];
    for (const item of batch.data.events) {
      const ev = deviceEventSchema.safeParse(item);
      if (!ev.success) {
        this.protocolErrors.push(`evento: ${ev.error.message}`);
        results.push({ id: String((item as { id?: unknown }).id ?? ''), status: 'invalid' });
        continue;
      }
      const e = ev.data;
      this.events.push(e);
      const forced = this.resultOverride?.(e);
      if (forced) {
        results.push(forced);
        continue;
      }
      if (this.seen.has(e.id)) {
        results.push({ id: e.id, status: 'duplicate', ...(this.alertIds.has(e.id) ? { alertId: this.alertIds.get(e.id)! } : {}) });
        continue;
      }
      this.seen.add(e.id);
      if (this.inactive && (e.type === 'alert' || e.type === 'alert_cancelled')) {
        results.push({ id: e.id, status: 'ignored', reason: 'device_inactive' });
        continue;
      }
      if (e.type === 'alert') {
        const alertId = crypto.randomUUID();
        this.alertIds.set(e.id, alertId);
        if (this.autoFollowUp) this.followUp = alertId;
        results.push({ id: e.id, status: 'created', alertId });
        continue;
      }
      if (e.type === 'ota' && ['succeeded', 'failed', 'rolled_back'].includes(e.status)) this.otaFinished = true;
      results.push({ id: e.id, status: 'created' });
    }
    if (this.dropEventResponses > 0) {
      this.dropEventResponses -= 1;
      return this.json(res, 500, { error: 'internal' });
    }
    this.json(res, 200, { serverTime: Date.now() + this.serverTimeOffsetMs, results });
  }

  private firmwareRoute(jobId: string, res: http.ServerResponse): void {
    if (!this.ota || this.ota.offer.jobId !== jobId) return this.json(res, 404, { error: 'not_found' });
    this.downloads += 1;
    let bytes = this.ota.binary;
    if (this.ota.corruptDownload) {
      bytes = Buffer.from(bytes);
      const i = Math.floor(bytes.length / 3);
      bytes[i] = (bytes[i] ?? 0) ^ 0x5a;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.length),
      'X-Firmware-Sha256': this.ota.offer.sha256,
      'X-Firmware-Version': this.ota.offer.version,
    });
    res.end(bytes);
  }
}

/** Binário de firmware falso: byte mágico 0xE9, marcador de versão e enchimento. */
export function fakeFirmware(version: string, size = 4096, opts: { magic?: number; markerVersion?: string } = {}): Buffer {
  const buf = Buffer.alloc(size, 0x11);
  buf[0] = opts.magic ?? 0xe9;
  Buffer.from(`ELDERWATCH_FW_VERSION=${opts.markerVersion ?? version};`, 'latin1').copy(buf, 64);
  return buf;
}

export function offerFor(binary: Buffer, version: string, jobId: string = crypto.randomUUID()): OtaOffer {
  return {
    jobId,
    version,
    url: `/api/device/v1/firmware/${jobId}`,
    size: binary.length,
    sha256: crypto.createHash('sha256').update(binary).digest('hex'),
  };
}
