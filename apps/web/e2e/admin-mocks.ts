/**
 * API simulada para os testes ponta a ponta das telas de administração e ajustes: parte de um
 * fixture (respostas GET) e aceita escritas (POST/PATCH/DELETE) com status, corpo dinâmico e
 * registro das chamadas, para conferir o que o painel enviou.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { FIXTURES_DIR, type Fixture } from './helpers';

export interface MockRequest {
  method: string;
  path: string;
  search: string;
  body: unknown;
  headers: Record<string, string>;
}

export interface MockResponse {
  status?: number;
  body?: unknown;
}

export type MockHandler = (req: MockRequest) => MockResponse | undefined;

export function loadFixture(name: string): Fixture {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, `${name}.json`), 'utf8')) as Fixture;
}

export interface MockApi {
  calls: MockRequest[];
  /** Chamadas de escrita (POST, PATCH, PUT, DELETE). */
  writes: () => MockRequest[];
}

/**
 * Atende `/api/**`. Ordem: `handlers["MÉTODO /caminho"]` (pode devolver undefined para cair no
 * próximo), depois `routes` (corpo fixo, status 200; `null` = 204), depois o fixture.
 */
export async function mockApi(
  page: Page,
  opts: { fixture?: Fixture; routes?: Record<string, unknown>; handlers?: Record<string, MockHandler> } = {},
): Promise<MockApi> {
  const calls: MockRequest[] = [];
  const routes = { ...(opts.fixture?.routes ?? {}), ...(opts.routes ?? {}) };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `retry: 3600000\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.now() })}\n\n`,
      });
    }
    let body: unknown = null;
    const raw = req.postData();
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const call: MockRequest = { method: req.method(), path: url.pathname, search: url.search, body, headers: req.headers() };
    calls.push(call);
    const keyQuery = `${call.method} ${url.pathname}${url.search}`;
    const key = `${call.method} ${url.pathname}`;
    const handler = opts.handlers?.[keyQuery] ?? opts.handlers?.[key];
    const res = handler?.(call);
    if (res) {
      if (res.body === undefined || res.body === null) return route.fulfill({ status: res.status ?? 204, body: '' });
      return route.fulfill({ status: res.status ?? 200, contentType: 'application/json', body: JSON.stringify(res.body) });
    }
    const fixed = keyQuery in routes ? routes[keyQuery] : routes[key];
    if (fixed === undefined) {
      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'not_found', message: 'Não encontrado.' }),
      });
    }
    if (fixed === null) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixed) });
  });
  return { calls, writes: () => calls.filter((c) => c.method !== 'GET') };
}
