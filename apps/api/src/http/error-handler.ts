/**
 * Formato único de erro: `{ error, message, details? }` no painel e `{ error }` na API da pulseira.
 */
import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import { HttpError } from '../errors.js';
import { isDeviceRoute } from './auth-plugin.js';

const DEVICE_CODES: Record<number, string> = { 400: 'bad_request', 401: 'invalid_token', 403: 'device_disabled', 404: 'not_found', 429: 'rate_limited' };

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const device = isDeviceRoute(req.url);
    if (hasZodFastifySchemaValidationErrors(err)) {
      if (device) return reply.code(400).send({ error: 'bad_request' });
      return reply.code(400).send({
        error: 'validation',
        message: 'Dados inválidos. Confira os campos e tente de novo.',
        details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
      });
    }
    if (err instanceof HttpError) {
      if (device) return reply.code(err.statusCode).send({ error: DEVICE_CODES[err.statusCode] ?? err.code });
      return reply.code(err.statusCode).send({
        error: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      });
    }
    if (err.statusCode === 429) {
      if (device) return reply.code(429).send({ error: 'rate_limited' });
      return reply.code(429).send({ error: 'rate_limited', message: 'Muitas tentativas. Aguarde um pouco e tente de novo.' });
    }
    if (isResponseSerializationError(err)) {
      req.log.error({ err, cause: err.cause?.issues }, 'Resposta fora do contrato');
      return reply.code(500).send({ error: 'internal', message: 'Algo deu errado no servidor. Tente de novo.' });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      if (device) return reply.code(err.statusCode).send({ error: DEVICE_CODES[err.statusCode] ?? 'bad_request' });
      const messages: Record<number, string> = {
        400: 'Requisição inválida.',
        404: 'Não encontrado.',
        413: 'O arquivo é grande demais.',
        415: 'Formato de envio não suportado.',
      };
      return reply.code(err.statusCode).send({ error: err.code ?? 'bad_request', message: messages[err.statusCode] ?? 'Requisição inválida.' });
    }
    req.log.error({ err }, 'Erro interno');
    if (device) return reply.code(500).send({ error: 'internal' });
    return reply.code(500).send({ error: 'internal', message: 'Algo deu errado no servidor. Tente de novo.' });
  });
}
