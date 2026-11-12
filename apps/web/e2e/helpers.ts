/**
 * Utilitários dos testes de fidelidade visual: atendem /api com os fixtures (JSON) e comparam
 * a captura com a tela de referência dos slides.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(here, 'fixtures');
export const REFERENCE_DIR = path.resolve(here, '..', '..', '..', 'tools', 'pixel', 'reference');

export interface Fixture {
  name: string;
  reference?: string;
  time: string;
  path: string;
  viewport?: { width: number; height: number; dpr: number };
  /** Limite de diferença (%) aceito no teste visual. */
  maxMismatchPct?: number;
  /** Por que o limite do fixture é maior que o padrão. */
  maxMismatchWhy?: string;
  routes: Record<string, unknown>;
}

export function loadFixtures(): Fixture[] {
  return fs
    .readdirSync(FIXTURES_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, f), 'utf8')) as Fixture);
}

/** Responde as chamadas a /api com o fixture; o SSE recebe só o evento "hello". */
export async function routeFixture(target: BrowserContext | Page, fx: Fixture): Promise<Set<string>> {
  const missing = new Set<string>();
  await target.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `retry: 3600000\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.parse(fx.time) })}\n\n`,
      });
    }
    const withQuery = `${req.method()} ${url.pathname}${url.search}`;
    const plain = `${req.method()} ${url.pathname}`;
    const body = withQuery in fx.routes ? fx.routes[withQuery] : fx.routes[plain];
    if (body === undefined) {
      missing.add(withQuery);
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: 'Sem fixture' }) });
    }
    if (body === null) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return missing;
}

export interface CompareResult {
  mismatchPct: number;
  mismatched: number;
  diffPng: Buffer;
}

/** Compara com a referência ignorando a moldura de apresentação (3 px e cantos transparentes). */
export function compareWithReference(shot: Buffer, referenceName: string, frame = 3, threshold = 0.1): CompareResult {
  const ref = PNG.sync.read(fs.readFileSync(path.join(REFERENCE_DIR, referenceName)));
  const img = PNG.sync.read(shot);
  if (img.width !== ref.width || img.height !== ref.height) {
    throw new Error(`Tamanho da captura ${img.width}x${img.height} ≠ referência ${ref.width}x${ref.height}`);
  }
  const { width, height } = ref;
  const a = Buffer.from(ref.data);
  const b = Buffer.from(img.data);
  let masked = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (x < frame || y < frame || x >= width - frame || y >= height - frame || a[i + 3]! < 255) {
        a[i + 3] = 255;
        b[i] = a[i]!;
        b[i + 1] = a[i + 1]!;
        b[i + 2] = a[i + 2]!;
        b[i + 3] = 255;
        masked++;
      }
    }
  }
  const diff = new PNG({ width, height });
  const mismatched = pixelmatch(a, b, diff.data, width, height, { threshold, includeAA: false, alpha: 0.25 });
  return { mismatched, mismatchPct: (mismatched / (width * height - masked)) * 100, diffPng: PNG.sync.write(diff) };
}
