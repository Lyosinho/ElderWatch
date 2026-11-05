/**
 * Cadastro de pulseiras pelo painel (API do administrador), para obter o token sem abrir o
 * navegador: entra como administrador, cria a pulseira (`POST /api/devices`) e devolve o token.
 * Com `rotate`, se a pulseira já existir, gera um token novo (`POST /api/devices/:id/token`).
 */
import { z } from 'zod';
import { DEVICE_TOKEN_RE } from '@elderwatch/shared';
import { networkReason, type FetchLike } from './api-client.js';

export interface ProvisionOptions {
  api: string;
  email: string;
  password: string;
  serial: string;
  label?: string | null;
  /** Se a pulseira já existir, gerar um token novo em vez de falhar. */
  rotate?: boolean;
  fetchImpl?: FetchLike;
}

export interface ProvisionResult {
  serial: string;
  deviceId: string | null;
  token: string;
  rotated: boolean;
}

const tokenResponse = z.looseObject({
  device: z.looseObject({ id: z.string(), serial: z.string() }),
  token: z.string().regex(DEVICE_TOKEN_RE),
});

const errorBody = z.looseObject({ error: z.string().optional(), message: z.string().optional() });

export class ProvisionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ProvisionError';
  }
}

/** Sessão autenticada no painel (cookie `ew_session`). */
export class PanelSession {
  private cookie: string | null = null;
  private readonly base: string;
  private readonly fetchImpl: FetchLike;

  constructor(api: string, fetchImpl?: FetchLike) {
    this.base = api.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async login(email: string, password: string): Promise<void> {
    const res = await this.call('POST', '/api/auth/login', { email, password }, false);
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const raw = setCookies.length ? setCookies : [res.headers.get('set-cookie') ?? ''];
    const session = raw
      .flatMap((c) => c.split(/,(?=\s*\w+=)/))
      .map((c) => c.split(';')[0]!.trim())
      .filter((c) => c.startsWith('ew_session='));
    if (session.length === 0) throw new ProvisionError('Login aceito, mas o servidor não devolveu o cookie de sessão', res.status);
    this.cookie = session[0]!;
  }

  async call(method: string, path: string, body?: unknown, auth = true): Promise<Response> {
    const headers: Record<string, string> = { 'X-Requested-With': 'elderwatch' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && this.cookie) headers.Cookie = this.cookie;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ProvisionError(`Não foi possível falar com o servidor em ${this.base}: ${networkReason(err)}`, 0);
    }
    if (!res.ok) {
      const parsed = errorBody.safeParse(await res.json().catch(() => ({})));
      const detail = parsed.success ? (parsed.data.message ?? parsed.data.error ?? '') : '';
      const hint =
        res.status === 401
          ? 'e-mail ou senha incorretos, ou sessão expirada'
          : res.status === 403
            ? 'esta conta não é de administrador'
            : res.status === 409
              ? 'já existe uma pulseira com esse número de série'
              : '';
      throw new ProvisionError(
        `${method} ${path} respondeu ${res.status}${detail ? `: ${detail}` : ''}${hint ? ` (${hint})` : ''}`,
        res.status,
      );
    }
    return res;
  }
}

export async function provisionDevice(opts: ProvisionOptions): Promise<ProvisionResult> {
  const session = new PanelSession(opts.api, opts.fetchImpl);
  await session.login(opts.email, opts.password);
  try {
    const res = await session.call('POST', '/api/devices', { serial: opts.serial, label: opts.label ?? null });
    const data = tokenResponse.parse(await res.json());
    return { serial: data.device.serial, deviceId: data.device.id, token: data.token, rotated: false };
  } catch (err) {
    if (!(err instanceof ProvisionError) || err.status !== 409 || !opts.rotate) throw err;
  }
  // já existe: gera um token novo
  const list = z
    .array(z.looseObject({ id: z.string(), serial: z.string() }))
    .parse(await (await session.call('GET', '/api/devices')).json());
  const found = list.find((d) => d.serial === opts.serial);
  if (!found) throw new ProvisionError(`Pulseira ${opts.serial} não encontrada para gerar novo token`, 404);
  const res = await session.call('POST', `/api/devices/${found.id}/token`);
  const data = tokenResponse.parse(await res.json());
  return { serial: data.device.serial, deviceId: data.device.id, token: data.token, rotated: true };
}
