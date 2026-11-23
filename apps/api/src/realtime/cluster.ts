/**
 * Várias instâncias da API no mesmo PostgreSQL (docs/ARQUITETURA.md, "Várias instâncias"):
 * - tópico `ew_stream`: o evento publicado numa instância sai por NOTIFY, e as outras o entregam
 *   aos seus clientes de tempo real (painel e app Android);
 * - líder: uma conexão dedicada segura um advisory lock, e só o líder roda as tarefas de
 *   manutenção. Se a instância cair, a conexão fecha, o banco solta o lock e outra assume.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { streamEventSchema } from '@elderwatch/shared';
import type { Logger } from '../context.js';
import type { EventBus } from './bus.js';

export const STREAM_CHANNEL = 'ew_stream';
/** Chave do advisory lock da liderança ("EW" + 1). */
export const LEADER_LOCK_KEY = 0x4557_0001;
const CAMPAIGN_MS = 5_000;
const RECONNECT_MS = 3_000;

enum RelayKind {
  Event = 'event',
  Access = 'access',
}

const relayMessageSchema = z.discriminatedUnion('kind', [
  z.object({
    origin: z.string(),
    kind: z.literal(RelayKind.Event),
    event: streamEventSchema,
    elderId: z.string().nullable(),
    adminOnly: z.boolean().optional(),
  }),
  z.object({ origin: z.string(), kind: z.literal(RelayKind.Access) }),
]);

export interface ClusterOptions {
  url: string;
  bus: EventBus;
  log: Logger;
  /** Intervalo da tentativa de virar líder (menor nos testes). */
  campaignMs?: number;
  reconnectMs?: number;
}

export class PgCluster {
  /** Identifica as mensagens desta instância (as próprias não voltam para ela). */
  readonly origin = randomUUID();
  private client: pg.Client | null = null;
  private leader = false;
  private stopped = false;
  private campaignTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: ClusterOptions) {}

  isLeader(): boolean {
    return this.leader;
  }

  async start(): Promise<void> {
    this.opts.bus.relay = {
      event: (msg) => this.notify({ kind: RelayKind.Event, event: msg.event, elderId: msg.elderId, ...(msg.adminOnly ? { adminOnly: true } : {}) }),
      accessChanged: () => this.notify({ kind: RelayKind.Access }),
    };
    this.campaignTimer = setInterval(() => void this.campaign(), this.opts.campaignMs ?? CAMPAIGN_MS);
    this.campaignTimer.unref();
    await this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.campaignTimer) clearInterval(this.campaignTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.opts.bus.relay = null;
    const client = this.client;
    this.client = null;
    this.leader = false;
    // encerrar a sessão solta o advisory lock
    await client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    const client = new pg.Client({ connectionString: this.opts.url, keepAlive: true });
    client.on('notification', (n) => this.receive(n.payload));
    client.on('error', (err) => this.lost(client, err));
    client.on('end', () => this.lost(client, null));
    try {
      await client.connect();
      // conexão morta sem aviso (rede) é derrubada pelo banco em ~25 s, soltando a liderança
      await client.query('set tcp_keepalives_idle = 10; set tcp_keepalives_interval = 5; set tcp_keepalives_count = 3');
      await client.query(`listen ${STREAM_CHANNEL}`);
      this.client = client;
      await this.campaign();
    } catch (err) {
      this.lost(client, err);
      await client.end().catch(() => undefined);
    }
  }

  private lost(client: pg.Client, err: unknown): void {
    // avisos de uma conexão antiga, já substituída, não interessam
    if (this.client !== null && this.client !== client) return;
    if (err) this.opts.log.warn({ err }, 'Conexão de tempo real com o PostgreSQL caiu; tentando de novo');
    this.client = null;
    this.leader = false;
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, this.opts.reconnectMs ?? RECONNECT_MS);
    this.reconnectTimer.unref();
  }

  private async campaign(): Promise<void> {
    const client = this.client;
    if (this.leader || !client) return;
    try {
      const res = await client.query<{ ok: boolean }>('select pg_try_advisory_lock($1) as ok', [LEADER_LOCK_KEY]);
      if (res.rows[0]?.ok && this.client === client) {
        this.leader = true;
        this.opts.log.info({ origin: this.origin }, 'Esta instância passou a liderar as tarefas periódicas');
      }
    } catch (err) {
      this.opts.log.warn({ err }, 'Falha ao disputar a liderança');
    }
  }

  private notify(body: Record<string, unknown>): void {
    const client = this.client;
    if (!client) return;
    const payload = JSON.stringify({ origin: this.origin, ...body });
    client.query('select pg_notify($1, $2)', [STREAM_CHANNEL, payload]).catch((err: unknown) => {
      this.opts.log.warn({ err }, 'Falha ao repassar evento às outras instâncias');
    });
  }

  private receive(payload: string | undefined): void {
    if (!payload) return;
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      return;
    }
    const parsed = relayMessageSchema.safeParse(raw);
    if (!parsed.success || parsed.data.origin === this.origin) return;
    const m = parsed.data;
    if (m.kind === RelayKind.Access) {
      this.opts.bus.remoteAccessChanged();
      return;
    }
    this.opts.bus.deliver({ event: m.event, elderId: m.elderId, ...(m.adminOnly ? { adminOnly: true } : {}) });
  }
}
