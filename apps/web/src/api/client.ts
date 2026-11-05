/**
 * Cliente HTTP da API do painel (`/api`). Envia o cookie de sessão, marca as escritas com
 * `X-Requested-With: elderwatch` (proteção contra CSRF), sincroniza o relógio com o
 * `serverTime` das respostas e converte erros em `ApiError` com mensagem em português.
 */
import { recordServerTime } from './clock';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const DEFAULT_MESSAGES: Record<number, string> = {
  400: 'Confira os dados informados.',
  401: 'Sua sessão terminou. Entre de novo.',
  403: 'Você não tem permissão para fazer isso.',
  404: 'Não encontramos o que você procurou.',
  409: 'Não foi possível concluir por causa de uma regra do sistema.',
  413: 'O arquivo é grande demais.',
  429: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
};

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

/** O app registra aqui o que fazer quando a sessão expira (ir para /entrar). */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Corpo multipart (upload de firmware). */
  form?: FormData;
  signal?: AbortSignal;
  /** Não redirecionar para o login em 401 (usado pela própria tela de login e por /api/me). */
  skipAuthRedirect?: boolean;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-Requested-With'] = 'elderwatch';
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  const sentAt = Date.now();
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body, credentials: 'include', signal: opts.signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network_error', 'Sem conexão com o servidor. Verifique a internet.');
  }
  const receivedAt = Date.now();

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  const data: unknown = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const payload = (data ?? {}) as { error?: string; message?: string; details?: unknown };
    if (res.status === 401 && !opts.skipAuthRedirect) onUnauthorized?.();
    throw new ApiError(
      res.status,
      payload.error ?? `http_${res.status}`,
      payload.message ?? DEFAULT_MESSAGES[res.status] ?? 'Algo deu errado. Tente de novo em instantes.',
      payload.details,
    );
  }

  if (data && typeof data === 'object' && 'serverTime' in data) {
    const st = (data as { serverTime: unknown }).serverTime;
    if (typeof st === 'string' || typeof st === 'number') recordServerTime(st, sentAt, receivedAt);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'method' | 'body'>) => apiRequest<T>(path, { ...opts, method: 'GET' }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'PATCH', body }),
  delete: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'DELETE', body }),
};

/** Monta uma query string ignorando valores vazios. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}
