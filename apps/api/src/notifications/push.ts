/**
 * Envio de Web Push (VAPID). Sem chaves configuradas, o envio é desligado e as notificações de
 * celular ficam como `skipped` (motivo `push_not_configured`).
 */
import webpush from 'web-push';
import type { PushPayload } from '@elderwatch/shared';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushOptions {
  urgency: 'very-low' | 'low' | 'normal' | 'high';
  /** Tempo de vida no serviço de push, em segundos. */
  ttlS: number;
  /** Substitui uma notificação ainda não entregue com o mesmo tópico. */
  topic?: string;
}

export interface PushResult {
  ok: boolean;
  statusCode?: number;
  /** Assinatura expirada ou removida (404/410): deve ser apagada. */
  gone?: boolean;
  error?: string;
}

export interface PushSender {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  send(target: PushTarget, payload: PushPayload, opts: PushOptions): Promise<PushResult>;
}

export function createWebPushSender(cfg: {
  publicKey?: string | undefined;
  privateKey?: string | undefined;
  subject: string;
}): PushSender {
  if (!cfg.publicKey || !cfg.privateKey) {
    return {
      enabled: false,
      publicKey: null,
      send: async () => ({ ok: false, error: 'push_not_configured' }),
    };
  }
  const vapidDetails = { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey };
  return {
    enabled: true,
    publicKey: cfg.publicKey,
    async send(target, payload, opts) {
      try {
        const res = await webpush.sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          JSON.stringify(payload),
          {
            vapidDetails,
            TTL: opts.ttlS,
            urgency: opts.urgency,
            ...(opts.topic ? { topic: opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
            timeout: 10_000,
          },
        );
        return { ok: true, statusCode: res.statusCode };
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        return {
          ok: false,
          statusCode,
          gone: statusCode === 404 || statusCode === 410,
          error: statusCode ? `http_${statusCode}` : (err as Error).message.slice(0, 200),
        };
      }
    },
  };
}

/** Implementação de teste: registra tudo que seria enviado. */
export class FakePushSender implements PushSender {
  readonly sent: Array<{ target: PushTarget; payload: PushPayload; opts: PushOptions }> = [];
  /** Endpoints que respondem 410 (assinatura expirada). */
  readonly goneEndpoints = new Set<string>();
  constructor(
    public enabled = true,
    public publicKey: string | null = 'BFakePublicKeyForTests',
  ) {}
  async send(target: PushTarget, payload: PushPayload, opts: PushOptions): Promise<PushResult> {
    if (!this.enabled) return { ok: false, error: 'push_not_configured' };
    if (this.goneEndpoints.has(target.endpoint)) return { ok: false, statusCode: 410, gone: true, error: 'http_410' };
    this.sent.push({ target, payload, opts });
    return { ok: true, statusCode: 201 };
  }
}
