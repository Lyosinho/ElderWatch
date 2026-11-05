/**
 * Webhook de status do Twilio: confirma a entrega do SMS ("entregue às 14:32:21").
 */
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.js';
import { markSmsDelivery } from '../../notifications/dispatcher.js';
import { validateTwilioSignature } from '../../notifications/sms.js';

export async function webhookRoutes(app: FastifyInstance, { ctx }: { ctx: AppContext }): Promise<void> {
  app.post('/api/webhooks/twilio/status', async (req, reply) => {
    if (ctx.config.SMS_PROVIDER !== 'twilio' || !ctx.config.TWILIO_AUTH_TOKEN) return reply.code(404).send();
    const params = (req.body ?? {}) as Record<string, string>;
    const url = `${ctx.config.apiPublicUrl}/api/webhooks/twilio/status`;
    const signature = req.headers['x-twilio-signature'];
    if (!validateTwilioSignature(ctx.config.TWILIO_AUTH_TOKEN, typeof signature === 'string' ? signature : undefined, url, params)) {
      return reply.code(403).send();
    }
    const sid = params.MessageSid;
    const status = params.MessageStatus;
    if (sid && status) {
      if (status === 'delivered') await markSmsDelivery(ctx, sid, 'delivered');
      else if (status === 'failed' || status === 'undelivered') await markSmsDelivery(ctx, sid, 'failed', `twilio_${status}`);
    }
    return reply.code(204).send();
  });
}
