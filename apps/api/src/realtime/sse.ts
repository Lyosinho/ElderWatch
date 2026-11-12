/**
 * Tempo real por Server-Sent Events (`GET /api/stream`, docs/API.md). Cada mensagem é
 * `data: <JSON>` sem campo `event:`; a primeira é `hello`; um comentário `: ping` a cada 20 s
 * mantém a conexão viva atrás de proxies.
 */
import type { FastifyInstance } from 'fastify';
import type { StreamEvent } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { accessibleElderIds, type AuthUser } from '../auth/access.js';
import { requireUser } from '../http/auth-plugin.js';
import type { BusMessage } from './bus.js';
import { SESSION_COOKIE, findSessionUser } from '../auth/sessions.js';

export const PING_MS = 20_000;

/** Decide se a mensagem deve ir para o usuário (RN08). */
export function canDeliver(user: AuthUser, allowed: Set<string> | 'all', msg: BusMessage): boolean {
  if (msg.adminOnly && user.role !== 'admin') return false;
  if (allowed === 'all') return true;
  if (msg.elderId === null) return user.role === 'admin';
  return allowed.has(msg.elderId);
}

export function formatSse(event: StreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

async function sessionStillValid(ctx: AppContext, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  return (await findSessionUser(ctx, token).catch(() => null)) !== null;
}

export async function sseRoutes(app: FastifyInstance, { ctx }: { ctx: AppContext }): Promise<void> {
  app.get('/api/stream', async (req, reply) => {
    const user = requireUser(req);
    let allowed = await accessibleElderIds(ctx.db, user);
    let version = ctx.bus.accessVersion;
    let refreshing = false;

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 3000\n\n`);
    res.write(formatSse({ type: 'hello', serverTime: ctx.clock.nowMs() }));

    const refreshAccess = () => {
      if (refreshing || version === ctx.bus.accessVersion) return;
      refreshing = true;
      version = ctx.bus.accessVersion;
      accessibleElderIds(ctx.db, user)
        .then((a) => {
          allowed = a;
        })
        .catch((err) => req.log.warn({ err }, 'Falha ao recalcular acesso do SSE'))
        .finally(() => {
          refreshing = false;
        });
    };

    const unsubscribe = ctx.bus.subscribe((msg) => {
      refreshAccess();
      if (!canDeliver(user, allowed, msg)) return;
      res.write(formatSse(msg.event));
    });
    // a sessão é conferida a cada ping: depois de sair da conta ou de ser desativada, a conexão fecha
    const token = req.cookies?.[SESSION_COOKIE];
    const ping = setInterval(() => {
      res.write(': ping\n\n');
      void sessionStillValid(ctx, token).then((ok) => {
        if (ok) return;
        close();
        res.end();
      });
    }, PING_MS);
    const close = () => {
      clearInterval(ping);
      unsubscribe();
    };
    req.raw.on('close', close);
    res.on('error', close);
  });
}
