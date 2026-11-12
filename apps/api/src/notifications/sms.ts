/**
 * Envio de SMS. `console` apenas registra no log (desenvolvimento e demonstração) e considera a
 * mensagem entregue 1 s depois; `twilio` usa a API REST do Twilio, com confirmação de entrega
 * pelo webhook de status.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Logger } from '../context.js';

export interface SmsResult {
  ok: boolean;
  /** Identificador no provedor (para casar o webhook de status). */
  ref?: string;
  error?: string;
  /** Provedor simulado: entrega confirmada após este intervalo. */
  deliveredAfterMs?: number;
  /** Não enviado de propósito (provedor de teste em produção). */
  skipped?: boolean;
}

export interface SmsSender {
  readonly name: string;
  send(to: string, body: string, opts?: { statusCallbackUrl?: string }): Promise<SmsResult>;
}

const maskPhone = (to: string) => to.replace(/\d(?=\d{4})/g, '•');

/**
 * SMS que não sai do servidor. No desenvolvimento simula a entrega e mostra o texto no log; em
 * produção fica como "não enviado" e o log só tem o fim do número, sem nome, endereço ou chave.
 */
export function createConsoleSmsSender(log: Logger, opts: { simulateDelivery: boolean }): SmsSender {
  let n = 0;
  return {
    name: 'console',
    async send(to, body) {
      n += 1;
      const ref = `console-${Date.now().toString(36)}-${n}`;
      if (!opts.simulateDelivery) {
        log.warn({ sms: { to: maskPhone(to) } }, 'SMS não enviado: SMS_PROVIDER=console');
        return { ok: true, ref, skipped: true };
      }
      log.info({ sms: { to, body } }, `SMS (simulado) para ${to}: ${body}`);
      return { ok: true, ref, deliveredAfterMs: 1000 };
    },
  };
}

export function createTwilioSmsSender(cfg: { accountSid: string; authToken: string; from: string }): SmsSender {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`;
  const auth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
  return {
    name: 'twilio',
    async send(to, body, opts) {
      const form = new URLSearchParams({ To: to, From: cfg.from, Body: body });
      if (opts?.statusCallbackUrl) form.set('StatusCallback', opts.statusCallbackUrl);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form,
          signal: AbortSignal.timeout(10_000),
        });
        const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
        if (!res.ok) return { ok: false, error: `twilio_${res.status}${data.code ? `_${data.code}` : ''}` };
        return { ok: true, ...(data.sid ? { ref: data.sid } : {}) };
      } catch (err) {
        return { ok: false, error: `twilio_network: ${(err as Error).message}`.slice(0, 200) };
      }
    },
  };
}

/**
 * Valida a assinatura `X-Twilio-Signature`: HMAC-SHA1 (base64) da URL completa seguida dos
 * parâmetros do formulário ordenados por nome (nome + valor, sem separadores).
 */
export function validateTwilioSignature(
  authToken: string,
  signature: string | undefined,
  url: string,
  params: Record<string, string>,
): boolean {
  if (!signature) return false;
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const expected = createHmac('sha1', authToken).update(Buffer.from(data, 'utf-8')).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Implementação de teste. */
export class FakeSmsSender implements SmsSender {
  readonly name = 'fake';
  readonly sent: Array<{ to: string; body: string }> = [];
  failNext = false;
  async send(to: string, body: string): Promise<SmsResult> {
    if (this.failNext) {
      this.failNext = false;
      return { ok: false, error: 'fake_failure' };
    }
    this.sent.push({ to, body });
    return { ok: true, ref: `fake-${this.sent.length}`, deliveredAfterMs: 1000 };
  }
}
