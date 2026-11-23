/**
 * Rotas da API do painel (docs/API.md). As rotas só validam, chamam o serviço e respondem.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  alertCallSchema,
  alertCloseSchema,
  alertDetailSchema,
  alertSummarySchema,
  consentInputSchema,
  contactInputSchema,
  contactSchema,
  deviceCreateSchema,
  deviceDetailSchema,
  deviceSummarySchema,
  deviceTokenResponseSchema,
  deviceUpdateSchema,
  elderAdminInputSchema,
  elderDetailSchema,
  firmwareReleaseSchema,
  historyQuerySchema,
  historyResponseSchema,
  loginRequestSchema,
  meSchema,
  otaJobSchema,
  otaRequestSchema,
  overviewQuerySchema,
  overviewResponseSchema,
  passwordChangeSchema,
  peopleResponseSchema,
  profileUpdateSchema,
  pushSubscriptionInputSchema,
  readingsQuerySchema,
  readingsResponseSchema,
  systemHealthSchema,
  recipientInputSchema,
  recipientSchema,
  userCreateSchema,
  userRefSchema,
  userSummarySchema,
  userUpdateSchema,
  initials,
  type ReadingPeriod,
} from '@elderwatch/shared';
import { sql } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { requireUser } from '../http/auth-plugin.js';
import { requireAdmin } from '../auth/access.js';
import { ppgRawFor } from './devices/ppg-raw.js';
import { login } from '../auth/service.js';
import { SESSION_ABSOLUTE_MS, SESSION_COOKIE, deleteSession } from '../auth/sessions.js';
import { badRequest } from '../errors.js';
import { audit, auditHealthView } from './privacy/audit.js';
import {
  createElder,
  deleteElder,
  exportElder,
  getElderDetail,
  getOverview,
  getPeople,
  getReadings,
  recordConsent,
  revokeConsent,
  updateElder,
} from './people/service.js';
import {
  createContact,
  createRecipient,
  deleteContact,
  deleteRecipient,
  listContacts,
  updateContact,
  updateRecipient,
  userOptions,
} from './contacts/service.js';
import { closeAlert, logCall, markDisplayed, markSeen, onTheWay } from './alerts/engine.js';
import { getAlertDetail, getHistory, listActiveAlerts } from './alerts/queries.js';
import { buildHistoryCsv, buildHistoryPdf } from './alerts/report.js';
import { createDevice, deleteDevice, getDeviceDetail, listDevices, rotateDeviceToken, updateDevice } from './devices/service.js';
import { cancelOta, deleteRelease, listReleases, publishRelease, requestOta, retireRelease, uploadRelease } from './firmware/service.js';
import { changePassword, createUser, deactivateUser, listUsers, meDto, updateProfile, updateUser } from './users/service.js';
import { sendTest, subscribe, unsubscribe } from './push/service.js';
import { API_VERSION, getSystemHealth } from '../system/service.js';
import { users } from '../db/schema.js';
import { eq } from 'drizzle-orm';

const idParams = z.object({ id: z.uuid() });
const keyParams = z.object({ key: z.string().min(3).max(200) });

export async function panelRoutes(app: FastifyInstance, { ctx }: { ctx: AppContext }): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const ipOf = (req: { ip: string }) => req.ip;

  // -------------------------------------------------------------------------
  // Saúde
  r.get('/api/health', async () => {
    let db = 'ok';
    try {
      await ctx.db.execute(sql`select 1`);
    } catch {
      db = 'error';
    }
    return { ok: db === 'ok', db, version: API_VERSION };
  });

  r.get('/api/admin/system', { schema: { response: { 200: systemHealthSchema } } }, async (req) => {
    requireAdmin(requireUser(req));
    return getSystemHealth(ctx);
  });

  // -------------------------------------------------------------------------
  // Sessão
  r.post(
    '/api/auth/login',
    {
      schema: { body: loginRequestSchema, response: { 200: meSchema } },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { me, token } = await login(ctx, req.body.email, req.body.password, {
        ip: ipOf(req),
        userAgent: req.headers['user-agent'],
      });
      reply.setCookie(SESSION_COOKIE, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: ctx.config.cookieSecure,
        maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
      });
      return me;
    },
  );

  r.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(ctx, token);
    await audit(ctx, ctx.db, { userId: req.user?.id ?? null, action: 'logout', ip: ipOf(req) });
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  r.get('/api/me', { schema: { response: { 200: meSchema } } }, async (req) => {
    const u = requireUser(req);
    const [row] = await ctx.db.select().from(users).where(eq(users.id, u.id));
    return meDto(ctx, row!);
  });

  r.patch('/api/me', { schema: { body: profileUpdateSchema, response: { 200: meSchema } } }, async (req) =>
    updateProfile(ctx, requireUser(req), req.body),
  );

  r.post('/api/me/password', { schema: { body: passwordChangeSchema } }, async (req, reply) => {
    await changePassword(ctx, requireUser(req), req.body.current, req.body.next, req.sessionId!, ipOf(req));
    return reply.code(204).send();
  });

  // -------------------------------------------------------------------------
  // Pessoas e visão geral
  r.get('/api/people', { schema: { response: { 200: peopleResponseSchema } } }, async (req) => getPeople(ctx, requireUser(req)));
  r.get('/api/overview', { schema: { querystring: overviewQuerySchema, response: { 200: overviewResponseSchema } } }, async (req) =>
    getOverview(ctx, requireUser(req), req.query.todayLimit),
  );

  r.get('/api/elders/:id', { schema: { params: idParams, response: { 200: elderDetailSchema } } }, async (req) => {
    const user = requireUser(req);
    const detail = await getElderDetail(ctx, user, req.params.id);
    await auditHealthView(ctx, user, req.params.id, ipOf(req));
    return detail;
  });

  r.get(
    '/api/elders/:id/readings',
    { schema: { params: idParams, querystring: readingsQuerySchema, response: { 200: readingsResponseSchema } } },
    async (req) => {
      const user = requireUser(req);
      const res = await getReadings(ctx, user, req.params.id, req.query.days as ReadingPeriod);
      await auditHealthView(ctx, user, req.params.id, ipOf(req));
      return res;
    },
  );

  r.patch(
    '/api/elders/:id',
    { schema: { params: idParams, body: elderAdminInputSchema.partial(), response: { 200: elderDetailSchema } } },
    async (req) => {
      const user = requireUser(req);
      await updateElder(ctx, user, req.params.id, req.body);
      return getElderDetail(ctx, user, req.params.id);
    },
  );

  r.post('/api/elders', { schema: { body: elderAdminInputSchema, response: { 201: elderDetailSchema } } }, async (req, reply) => {
    const user = requireUser(req);
    const id = await createElder(ctx, user, req.body);
    return reply.code(201).send(await getElderDetail(ctx, user, id));
  });

  r.delete('/api/elders/:id', { schema: { params: idParams } }, async (req, reply) => {
    await deleteElder(ctx, requireUser(req), req.params.id, ipOf(req));
    return reply.code(204).send();
  });

  r.post(
    '/api/elders/:id/consent',
    { schema: { params: idParams, body: consentInputSchema, response: { 200: elderDetailSchema } } },
    async (req) => {
      const user = requireUser(req);
      await recordConsent(ctx, user, req.params.id, req.body.givenBy, req.body.notes, ipOf(req));
      return getElderDetail(ctx, user, req.params.id);
    },
  );

  r.delete('/api/elders/:id/consent', { schema: { params: idParams, response: { 200: elderDetailSchema } } }, async (req) => {
    const user = requireUser(req);
    await revokeConsent(ctx, user, req.params.id, ipOf(req));
    return getElderDetail(ctx, user, req.params.id);
  });

  r.get('/api/elders/:id/export', { schema: { params: idParams } }, async (req, reply) => {
    const data = await exportElder(ctx, requireUser(req), req.params.id, ipOf(req));
    reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="elderwatch-dados-${req.params.id}.json"`);
    return reply.send(JSON.stringify(data, null, 2));
  });

  // -------------------------------------------------------------------------
  // Contatos de emergência
  r.get('/api/elders/:id/contacts', { schema: { params: idParams, response: { 200: z.array(contactSchema) } } }, async (req) =>
    listContacts(ctx, requireUser(req), req.params.id),
  );
  r.post(
    '/api/elders/:id/contacts',
    { schema: { params: idParams, body: contactInputSchema, response: { 201: contactSchema } } },
    async (req, reply) => reply.code(201).send(await createContact(ctx, requireUser(req), req.params.id, req.body)),
  );
  r.patch('/api/contacts/:id', { schema: { params: idParams, body: contactInputSchema, response: { 200: contactSchema } } }, async (req) =>
    updateContact(ctx, requireUser(req), req.params.id, req.body),
  );
  r.delete('/api/contacts/:id', { schema: { params: idParams } }, async (req, reply) => {
    await deleteContact(ctx, requireUser(req), req.params.id);
    return reply.code(204).send();
  });
  r.post('/api/recipients', { schema: { body: recipientInputSchema, response: { 201: recipientSchema } } }, async (req, reply) =>
    reply.code(201).send(await createRecipient(ctx, requireUser(req), req.body)),
  );
  r.patch('/api/recipients/:key', { schema: { params: keyParams, body: contactInputSchema, response: { 200: recipientSchema } } }, async (req) =>
    updateRecipient(ctx, requireUser(req), req.params.key, req.body),
  );
  r.delete('/api/recipients/:key', { schema: { params: keyParams } }, async (req, reply) => {
    await deleteRecipient(ctx, requireUser(req), req.params.key);
    return reply.code(204).send();
  });

  // -------------------------------------------------------------------------
  // Alertas
  r.get('/api/alerts/active', { schema: { response: { 200: z.array(alertSummarySchema) } } }, async (req) =>
    listActiveAlerts(ctx, requireUser(req)),
  );
  r.get('/api/alerts', { schema: { querystring: historyQuerySchema, response: { 200: historyResponseSchema } } }, async (req) =>
    (await getHistory(ctx, requireUser(req), req.query)).response,
  );
  r.get('/api/alerts/report.pdf', { schema: { querystring: historyQuerySchema } }, async (req, reply) => {
    const data = await getHistory(ctx, requireUser(req), req.query);
    const pdf = await buildHistoryPdf(ctx, data, req.query);
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="elderwatch-alertas-${data.response.period}.pdf"`)
      .header('Cache-Control', 'no-store');
    return reply.send(pdf);
  });
  r.get('/api/alerts/export.csv', { schema: { querystring: historyQuerySchema } }, async (req, reply) => {
    const data = await getHistory(ctx, requireUser(req), req.query);
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="elderwatch-alertas-${data.response.period}.csv"`)
      .header('Cache-Control', 'no-store');
    return reply.send(buildHistoryCsv(ctx, data));
  });
  r.get('/api/alerts/:id', { schema: { params: idParams, response: { 200: alertDetailSchema } } }, async (req) => {
    const user = requireUser(req);
    const detail = await getAlertDetail(ctx, user, req.params.id);
    await auditHealthView(ctx, user, detail.elder.id, ipOf(req));
    return detail;
  });
  r.post('/api/alerts/:id/seen', { schema: { params: idParams } }, async (req, reply) => {
    await markSeen(ctx, requireUser(req), req.params.id);
    return reply.code(204).send();
  });
  r.post('/api/alerts/:id/displayed', { schema: { params: idParams } }, async (req, reply) => {
    await markDisplayed(ctx, requireUser(req), req.params.id);
    return reply.code(204).send();
  });
  r.post('/api/alerts/:id/on-the-way', { schema: { params: idParams, response: { 200: alertDetailSchema } } }, async (req) => {
    const user = requireUser(req);
    await onTheWay(ctx, user, req.params.id);
    return getAlertDetail(ctx, user, req.params.id);
  });
  r.post('/api/alerts/:id/call', { schema: { params: idParams, body: alertCallSchema } }, async (req, reply) => {
    await logCall(ctx, requireUser(req), req.params.id, req.body.target);
    return reply.code(204).send();
  });
  r.post(
    '/api/alerts/:id/close',
    { schema: { params: idParams, body: alertCloseSchema, response: { 200: alertDetailSchema } } },
    async (req) => {
      const user = requireUser(req);
      await closeAlert(ctx, user, req.params.id, req.body.outcome, req.body.note);
      return getAlertDetail(ctx, user, req.params.id);
    },
  );

  // -------------------------------------------------------------------------
  // Pulseiras, firmware e OTA
  r.get('/api/devices', { schema: { response: { 200: z.array(deviceSummarySchema) } } }, async (req) =>
    listDevices(ctx, requireUser(req)),
  );
  r.get('/api/devices/:id', { schema: { params: idParams, response: { 200: deviceDetailSchema } } }, async (req) =>
    getDeviceDetail(ctx, requireUser(req), req.params.id),
  );
  // trechos brutos do sensor óptico da pulseira de bancada (calibração), só para a administração
  r.get('/api/devices/:id/ppg-raw', { schema: { params: idParams } }, async (req) => {
    requireAdmin(requireUser(req));
    return { windows: ppgRawFor(req.params.id) };
  });
  r.post('/api/devices', { schema: { body: deviceCreateSchema, response: { 201: deviceTokenResponseSchema } } }, async (req, reply) =>
    reply.code(201).send(await createDevice(ctx, requireUser(req), req.body, ipOf(req))),
  );
  r.patch('/api/devices/:id', { schema: { params: idParams, body: deviceUpdateSchema, response: { 200: deviceSummarySchema } } }, async (req) =>
    updateDevice(ctx, requireUser(req), req.params.id, req.body),
  );
  r.post('/api/devices/:id/token', { schema: { params: idParams, response: { 200: deviceTokenResponseSchema } } }, async (req) =>
    rotateDeviceToken(ctx, requireUser(req), req.params.id, ipOf(req)),
  );
  r.delete('/api/devices/:id', { schema: { params: idParams } }, async (req, reply) => {
    await deleteDevice(ctx, requireUser(req), req.params.id, ipOf(req));
    return reply.code(204).send();
  });
  r.post('/api/devices/:id/ota', { schema: { params: idParams, body: otaRequestSchema, response: { 201: otaJobSchema } } }, async (req, reply) =>
    reply.code(201).send(await requestOta(ctx, requireUser(req), req.params.id, req.body.releaseId, req.body.faultInjection, ipOf(req))),
  );
  r.delete('/api/devices/:id/ota', { schema: { params: idParams } }, async (req, reply) => {
    await cancelOta(ctx, requireUser(req), req.params.id);
    return reply.code(204).send();
  });

  r.get('/api/firmware', { schema: { response: { 200: z.array(firmwareReleaseSchema) } } }, async (req) =>
    listReleases(ctx, requireUser(req)),
  );
  r.post('/api/firmware', { schema: { response: { 201: firmwareReleaseSchema } } }, async (req, reply) => {
    const user = requireUser(req);
    if (!req.isMultipart()) throw badRequest('multipart_required', 'Envie o formulário com o arquivo do firmware.');
    let version = '';
    let notes: string | null = null;
    let data: Buffer | null = null;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file') {
          await part.toBuffer();
          continue;
        }
        data = await part.toBuffer();
        if (part.file.truncated) throw badRequest('file_too_large', 'O arquivo é grande demais (máximo de 2 MB).');
      } else if (part.fieldname === 'version') {
        version = String(part.value ?? '');
      } else if (part.fieldname === 'notes') {
        notes = String(part.value ?? '').slice(0, 2000) || null;
      }
    }
    if (!data) throw badRequest('missing_file', 'Escolha o arquivo .bin do firmware.');
    return reply.code(201).send(await uploadRelease(ctx, user, { version, notes, data }, ipOf(req)));
  });
  r.post('/api/firmware/:id/publish', { schema: { params: idParams, response: { 200: firmwareReleaseSchema } } }, async (req) =>
    publishRelease(ctx, requireUser(req), req.params.id, ipOf(req)),
  );
  r.post('/api/firmware/:id/retire', { schema: { params: idParams, response: { 200: firmwareReleaseSchema } } }, async (req) =>
    retireRelease(ctx, requireUser(req), req.params.id),
  );
  r.delete('/api/firmware/:id', { schema: { params: idParams } }, async (req, reply) => {
    await deleteRelease(ctx, requireUser(req), req.params.id);
    return reply.code(204).send();
  });

  // -------------------------------------------------------------------------
  // Usuários
  r.get('/api/users', { schema: { response: { 200: z.array(userSummarySchema) } } }, async (req) => listUsers(ctx, requireUser(req)));
  r.get('/api/users/options', { schema: { response: { 200: z.array(userRefSchema) } } }, async (req) => {
    const rows = await userOptions(ctx.db, requireUser(req));
    return rows.map((u) => ({ id: u.id, name: u.name, initials: initials(u.name) }));
  });
  r.post('/api/users', { schema: { body: userCreateSchema, response: { 201: userSummarySchema } } }, async (req, reply) =>
    reply.code(201).send(await createUser(ctx, requireUser(req), req.body, ipOf(req))),
  );
  r.patch('/api/users/:id', { schema: { params: idParams, body: userUpdateSchema, response: { 200: userSummarySchema } } }, async (req) =>
    updateUser(ctx, requireUser(req), req.params.id, req.body, ipOf(req)),
  );
  r.delete('/api/users/:id', { schema: { params: idParams } }, async (req, reply) => {
    await deactivateUser(ctx, requireUser(req), req.params.id, ipOf(req));
    return reply.code(204).send();
  });

  // -------------------------------------------------------------------------
  // Push
  r.post('/api/push/subscriptions', { schema: { body: pushSubscriptionInputSchema } }, async (req, reply) => {
    await subscribe(ctx, requireUser(req), req.body, req.headers['user-agent']);
    return reply.code(204).send();
  });
  r.delete('/api/push/subscriptions', { schema: { body: z.object({ endpoint: z.string().max(1000) }) } }, async (req, reply) => {
    await unsubscribe(ctx, requireUser(req), req.body.endpoint);
    return reply.code(204).send();
  });
  r.post('/api/push/test', async (req, reply) => {
    await sendTest(ctx, requireUser(req));
    return reply.code(204).send();
  });
}
