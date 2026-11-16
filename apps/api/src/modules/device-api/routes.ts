/**
 * API usada pela pulseira (docs/PROTOCOLO.md): telemetria, eventos e download de firmware.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  DEVICE_API_PREFIX,
  DEVICE_TOKEN_RE,
  eventsRequestSchema,
  eventsResponseSchema,
  ppgRawRequestSchema,
  telemetryRequestSchema,
  telemetryResponseSchema,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { requireDevice } from '../../http/auth-plugin.js';
import { HttpError } from '../../errors.js';
import { rememberPpgRaw } from '../devices/ppg-raw.js';
import { processTelemetry } from '../devices/telemetry.js';
import { firmwareForDownload } from '../firmware/service.js';
import { processDeviceEvents } from './events.js';

/** Limite por pulseira (o número de série vem no token). */
const byDevice = (req: { headers: Record<string, unknown>; ip: string }) => {
  const auth = String(req.headers.authorization ?? '');
  const m = DEVICE_TOKEN_RE.exec(auth.replace(/^Bearer\s+/, ''));
  return m ? `device:${m[1]}` : `ip:${req.ip}`;
};

export async function deviceRoutes(app: FastifyInstance, { ctx }: { ctx: AppContext }): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const rateLimit = { max: 240, timeWindow: '1 minute', keyGenerator: byDevice };

  r.post(
    `${DEVICE_API_PREFIX}/telemetry`,
    {
      bodyLimit: 64 * 1024,
      schema: { body: telemetryRequestSchema, response: { 200: telemetryResponseSchema } },
      config: { rateLimit },
    },
    async (req) => processTelemetry(ctx, requireDevice(req), req.body),
  );

  r.post(
    `${DEVICE_API_PREFIX}/ppg-raw`,
    { bodyLimit: 64 * 1024, schema: { body: ppgRawRequestSchema }, config: { rateLimit } },
    // 200 com corpo, não 204: o HTTPClient da ESP32 lê o corpo de toda resposta e, sem tamanho e com a
    // conexão mantida, esperava até o servidor fechar (~60 s), estourando o watchdog da tarefa de rede
    async (req) => {
      rememberPpgRaw(requireDevice(req).id, req.body, ctx.clock.now());
      return { ok: true };
    },
  );

  r.post(
    `${DEVICE_API_PREFIX}/events`,
    {
      bodyLimit: 128 * 1024,
      schema: { body: eventsRequestSchema, response: { 200: eventsResponseSchema } },
      config: { rateLimit },
    },
    async (req) => ({
      serverTime: ctx.clock.nowMs(),
      results: await processDeviceEvents(ctx, requireDevice(req), req.body.events),
    }),
  );

  r.get(
    `${DEVICE_API_PREFIX}/firmware/:jobId`,
    { schema: { params: z.object({ jobId: z.uuid() }) }, config: { rateLimit: { ...rateLimit, max: 20 } } },
    async (req, reply) => {
      const fw = await firmwareForDownload(ctx, requireDevice(req), req.params.jobId);
      if (!fw) throw new HttpError(404, 'not_found', 'Atualização não encontrada.');
      reply
        .header('Content-Type', 'application/octet-stream')
        .header('Content-Length', String(fw.data.length))
        .header('X-Firmware-Sha256', fw.sha256)
        .header('X-Firmware-Version', fw.version)
        .header('Cache-Control', 'no-store');
      return reply.send(fw.data);
    },
  );
}
