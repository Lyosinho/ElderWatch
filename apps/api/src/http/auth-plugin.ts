/**
 * Autenticação do painel (cookie de sessão), proteção CSRF e autenticação da pulseira (token).
 */
import fp from 'fastify-plugin';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DEVICE_API_PREFIX, DEVICE_TOKEN_RE } from '@elderwatch/shared';
import { eq } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { devices, type DeviceRow } from '../db/schema.js';
import { HttpError, unauthorized } from '../errors.js';
import { safeEqualHex, sha256Hex } from '../lib/crypto.js';
import type { AuthUser } from '../auth/access.js';
import { SESSION_COOKIE, findSessionUser } from '../auth/sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
    sessionId: string | null;
    device: DeviceRow | null;
  }
}

/** Rotas abertas (sem sessão). */
const PUBLIC_API = new Set(['/api/auth/login', '/api/health']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const isDeviceRoute = (url: string): boolean => url.startsWith(DEVICE_API_PREFIX + '/');
const isWebhook = (url: string): boolean => url.startsWith('/api/webhooks/');
const pathOf = (url: string): string => url.split('?')[0] ?? url;

/**
 * Caminho da API pela rota que o Fastify casou ou, sem rota, pela URL decodificada. A URL crua não
 * serve: o roteador decodifica `%61pi` para `api` e o pedido pulava a checagem de CSRF e de sessão.
 */
function apiPath(req: FastifyRequest): string | null {
  const route = req.routeOptions.url;
  if (route?.startsWith('/api/')) return route;
  const raw = pathOf(req.url);
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // sequência % inválida: o roteador também não casa nenhuma rota
  }
  return decoded.startsWith('/api/') ? decoded : null;
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function requireDevice(req: FastifyRequest): DeviceRow {
  if (!req.device) throw new HttpError(401, 'invalid_token', 'Token da pulseira inválido.');
  return req.device;
}

export const authPlugin = fp<{ ctx: AppContext }>(async (app, { ctx }) => {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);
  app.decorateRequest('device', null);

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const path = apiPath(req);
    if (path === null) return;

    if (isDeviceRoute(path)) {
      const header = req.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      const m = DEVICE_TOKEN_RE.exec(token);
      if (!m) throw new HttpError(401, 'invalid_token', 'Token da pulseira inválido.');
      const [, serial, secret] = m as unknown as [string, string, string];
      const [device] = await ctx.db.select().from(devices).where(eq(devices.serial, serial)).limit(1);
      if (!device || !safeEqualHex(sha256Hex(secret), device.tokenHash)) {
        throw new HttpError(401, 'invalid_token', 'Token da pulseira inválido.');
      }
      req.device = device;
      return;
    }
    if (isWebhook(path)) return;

    // CSRF: escrita só com o cabeçalho próprio do painel (formulários de outros sites não conseguem enviá-lo)
    if (!SAFE_METHODS.has(req.method) && req.headers['x-requested-with'] !== 'elderwatch') {
      throw new HttpError(403, 'csrf', 'Requisição bloqueada por segurança. Recarregue a página e tente de novo.');
    }

    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      const found = await findSessionUser(ctx, token);
      if (found) {
        req.user = found.user;
        req.sessionId = found.sessionId;
      } else {
        reply.clearCookie(SESSION_COOKIE, { path: '/' });
      }
    }
    if (!req.user && !PUBLIC_API.has(path)) throw unauthorized();
  });
});
