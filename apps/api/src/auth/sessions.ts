/**
 * Sessões no servidor: o cookie guarda um token aleatório; o banco guarda só o SHA-256 dele.
 * Expiração absoluta de 30 dias e por ociosidade de 7 dias (renovada a cada uso).
 */
import { and, eq, lt, ne, or } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { sessions, users } from '../db/schema.js';
import { randomToken, sha256Hex } from '../lib/crypto.js';
import { DAY, MINUTE } from '../lib/time.js';
import type { AuthUser } from './access.js';

export const SESSION_COOKIE = 'ew_session';
export const SESSION_ABSOLUTE_MS = 30 * DAY;
export const SESSION_IDLE_MS = 7 * DAY;
const TOUCH_EVERY_MS = 5 * MINUTE;

export async function createSession(
  ctx: AppContext,
  userId: string,
  meta: { userAgent?: string | undefined; ip?: string | undefined },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  await ctx.db.insert(sessions).values({
    id: sha256Hex(token),
    userId,
    createdAt: now,
    expiresAt,
    lastSeenAt: now,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    ip: meta.ip ?? null,
  });
  return { token, expiresAt };
}

export async function findSessionUser(ctx: AppContext, token: string): Promise<{ user: AuthUser; sessionId: string } | null> {
  if (!token || token.length > 100) return null;
  const id = sha256Hex(token);
  const [row] = await ctx.db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;
  const now = ctx.clock.now();
  const { session, user } = row;
  if (!user.active || session.expiresAt <= now || now.getTime() - session.lastSeenAt.getTime() > SESSION_IDLE_MS) {
    await ctx.db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await ctx.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id));
  }
  return {
    sessionId: id,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
  };
}

export async function deleteSession(ctx: AppContext, token: string): Promise<void> {
  await ctx.db.delete(sessions).where(eq(sessions.id, sha256Hex(token)));
}

/** Encerra todas as sessões de um usuário (opcionalmente mantendo a atual). */
export async function deleteUserSessions(ctx: AppContext, userId: string, keepSessionId?: string): Promise<void> {
  await ctx.db
    .delete(sessions)
    .where(keepSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)) : eq(sessions.userId, userId));
}

/** Remove sessões expiradas (tarefa de retenção). */
export async function purgeExpiredSessions(ctx: AppContext): Promise<number> {
  const now = ctx.clock.now();
  const rows = await ctx.db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, now), lt(sessions.lastSeenAt, new Date(now.getTime() - SESSION_IDLE_MS))))
    .returning({ id: sessions.id });
  return rows.length;
}
