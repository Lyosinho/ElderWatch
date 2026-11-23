/**
 * Montagem do servidor HTTP. `buildApp` recebe o contexto pronto (banco, relógio, push, SMS),
 * o que permite usar a mesma aplicação no servidor real e nos testes (fastify.inject).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseQuery } from 'node:querystring';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { AppContext } from './context.js';
import { authPlugin } from './http/auth-plugin.js';
import { httpGroupOf } from './system/metrics.js';
import { registerErrorHandler } from './http/error-handler.js';
import { panelRoutes } from './modules/routes-panel.js';
import { deviceRoutes } from './modules/device-api/routes.js';
import { webhookRoutes } from './modules/webhooks/routes.js';
import { sseRoutes } from './realtime/sse.js';

export interface BuildOptions {
  logger?: FastifyServerOptions['logger'];
  /** Usa o logger do Fastify também nos serviços. */
  useAppLogger?: boolean;
}

export async function buildApp(ctx: AppContext, opts: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: ctx.config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
    // conexões SSE ficam abertas: ao desligar, elas são encerradas em vez de segurar o processo
    forceCloseConnections: true,
  });
  if (opts.useAppLogger) ctx.log = app.log;

  app.addHook('onResponse', async (req, reply) => {
    const group = httpGroupOf(req.routeOptions.url);
    if (group) ctx.metrics.recordHttp(group, reply.elapsedTime, reply.statusCode);
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // formulários do webhook do Twilio
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, parseQuery(body as string));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", 'blob:'],
        manifestSrc: ["'self'"],
        mediaSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    // HSTS só faz sentido atrás de HTTPS
    hsts: ctx.config.cookieSecure ? { maxAge: 15552000 } : false,
  });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 10 } });
  await app.register(authPlugin, { ctx });
  registerErrorHandler(app);

  await app.register(panelRoutes, { ctx });
  await app.register(deviceRoutes, { ctx });
  await app.register(webhookRoutes, { ctx });
  await app.register(sseRoutes, { ctx });

  const dist = ctx.config.WEB_DIST ? path.resolve(ctx.config.WEB_DIST) : null;
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: dist,
      wildcard: false,
      index: false,
      cacheControl: false,
      setHeaders(reply, filePath) {
        const name = path.basename(filePath);
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (name === 'index.html' || name === 'sw.js' || name.endsWith('.webmanifest')) {
          reply.header('Cache-Control', 'no-cache');
        } else {
          reply.header('Cache-Control', 'public, max-age=3600');
        }
      },
    });
    const indexHtml = fs.readFileSync(path.join(dist, 'index.html'));
    app.setNotFoundHandler((req, reply) => {
      // arquivo de uma versão anterior que não existe mais: 404, não o index.html, para o import falhar
      // claro e o painel recarregar (RouteError) em vez de tentar rodar HTML como módulo
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/') || req.method !== 'GET') {
        return reply.code(404).send({ error: 'not_found', message: 'Rota não encontrada.' });
      }
      // rotas do painel (React Router) recebem o index.html
      return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(indexHtml);
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found', message: 'Rota não encontrada.' }));
  }

  return app;
}
