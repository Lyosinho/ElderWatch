/**
 * Assinaturas de Web Push de cada aparelho do usuário.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { testPushText, type PushSubscriptionInput } from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import { pushSubscriptions } from '../../db/schema.js';
import { badRequest, conflict } from '../../errors.js';
import type { AuthUser } from '../../auth/access.js';
import { pushToUser } from '../../notifications/dispatcher.js';

/** Serviços de push dos navegadores (Chrome/Android, Firefox, Safari, Edge). */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
/** Aparelhos por conta: a assinatura mais antiga sai quando entra uma nova. */
const MAX_SUBSCRIPTIONS = 5;

function isPushService(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  return PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}

export async function subscribe(ctx: AppContext, user: AuthUser, input: PushSubscriptionInput, userAgent?: string): Promise<void> {
  // O servidor faz POST no endpoint a cada alerta: só os serviços de push dos navegadores, para que
  // uma conta não aponte o envio para endereços internos nem trave o escalonamento com endereços mudos.
  if (!isPushService(input.endpoint)) {
    throw badRequest('invalid_endpoint', 'Endereço de notificação inválido.');
  }
  const now = ctx.clock.now();
  await ctx.db
    .insert(pushSubscriptions)
    .values({
      id: ctx.newId(),
      userId: user.id,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: (input.userAgent ?? userAgent ?? null)?.slice(0, 300) ?? null,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      // o mesmo navegador pode trocar de conta: a assinatura passa para quem entrou agora
      set: { userId: user.id, p256dh: input.keys.p256dh, auth: input.keys.auth, failureCount: 0 },
    });
  const extra = await ctx.db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, user.id))
    .orderBy(desc(pushSubscriptions.createdAt))
    .offset(MAX_SUBSCRIPTIONS);
  if (extra.length) await ctx.db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra.map((e) => e.id)));
}

export async function unsubscribe(ctx: AppContext, user: AuthUser, endpoint: string): Promise<void> {
  await ctx.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
}

export async function sendTest(ctx: AppContext, user: AuthUser): Promise<void> {
  if (!ctx.push.enabled) throw conflict('push_not_configured', 'As notificações no celular não estão configuradas no servidor.');
  const { title, body } = testPushText();
  const res = await pushToUser(
    ctx,
    user.id,
    { kind: 'test', title, body, url: `${ctx.config.APP_URL.replace(/\/+$/, '')}/ajustes`, tag: 'test', critical: false, sentAt: ctx.clock.nowMs() },
    { urgency: 'normal', ttlS: 300 },
  );
  if (res.noSubscriptions) throw conflict('no_subscriptions', 'Ative as notificações neste aparelho primeiro.');
  if (res.sent === 0) throw conflict('push_failed', 'Não foi possível entregar a notificação de teste.');
}
