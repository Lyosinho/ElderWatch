import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let dir: string;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-web-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ElderWatch</title>');
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'sw.js'), 'self.addEventListener("push",()=>{})');
  env = await makeEnv({ env: { WEB_DIST: dir } });
});
afterAll(async () => {
  await env.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('painel servido pela API em produção (WEB_DIST)', () => {
  it('serve o index nas rotas do React e cacheia os arquivos com hash', async () => {
    const page = await env.app.inject({ method: 'GET', url: '/pessoas/123' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['content-security-policy']).toContain("default-src 'self'");
    const asset = await env.app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const gone = await env.app.inject({ method: 'GET', url: '/assets/PersonPage-versaoAntiga.js' });
    expect(gone.statusCode).toBe(404);
    expect(gone.headers['content-type']).not.toContain('text/html');
    const sw = await env.app.inject({ method: 'GET', url: '/sw.js' });
    expect(sw.headers['cache-control']).toBe('no-cache');
    const api = await env.app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(api.statusCode).toBe(401); // rotas da API continuam exigindo sessão
    const apiPublic = await env.app.inject({ method: 'GET', url: '/api/health' });
    expect(apiPublic.statusCode).toBe(200);
  });
});
