/**
 * Login e logout (RF19). Limite de tentativas em memória por e-mail e por IP, além do limite
 * por rota do @fastify/rate-limit.
 */
import { eq } from 'drizzle-orm';
import type { Me } from '@elderwatch/shared';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { DUMMY_PASSWORD_HASH, verifyPassword } from '../lib/crypto.js';
import { audit } from '../modules/privacy/audit.js';
import { meDto } from '../modules/users/service.js';
import { createSession } from './sessions.js';

const WINDOW_MS = 15 * 60_000;
// O bloqueio da conta conta por e-mail E IP: contado só por e-mail, qualquer pessoa travaria a conta
// de uma cuidadora errando a senha 8 vezes de outro lugar. O teto por e-mail segura ataques espalhados.
const MAX_PER_EMAIL_IP = 8;
const MAX_PER_IP = 30;
const MAX_PER_EMAIL = 100;
const failures = new Map<string, number[]>();

function recent(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

function tooMany(email: string, ip: string, now: number): boolean {
  return (
    recent(`ei:${email}|${ip}`, now).length >= MAX_PER_EMAIL_IP ||
    recent(`i:${ip}`, now).length >= MAX_PER_IP ||
    recent(`e:${email}`, now).length >= MAX_PER_EMAIL
  );
}

function registerFailure(email: string, ip: string, now: number): void {
  for (const key of [`ei:${email}|${ip}`, `i:${ip}`, `e:${email}`]) failures.set(key, [...recent(key, now), now]);
}

/** Usado nos testes para começar com contadores zerados. */
export function resetLoginThrottle(): void {
  failures.clear();
}

export async function login(
  ctx: AppContext,
  emailRaw: string,
  password: string,
  meta: { ip: string; userAgent?: string | undefined },
): Promise<{ me: Me; token: string; expiresAt: Date }> {
  const email = emailRaw.trim().toLowerCase();
  const nowMs = Date.now();
  if (tooMany(email, meta.ip, nowMs)) {
    throw new HttpError(429, 'rate_limited', 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.');
  }
  const [user] = await ctx.db.select().from(users).where(eq(users.email, email)).limit(1);
  // compara mesmo quando o e-mail não existe, para não revelar quais contas existem pelo tempo de resposta
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !ok || !user.active) {
    registerFailure(email, meta.ip, nowMs);
    await audit(ctx, ctx.db, { userId: user?.id ?? null, action: 'login_failed', ip: meta.ip, data: { email } });
    throw new HttpError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
  }
  const session = await createSession(ctx, user.id, { ip: meta.ip, userAgent: meta.userAgent });
  await ctx.db.update(users).set({ lastLoginAt: ctx.clock.now() }).where(eq(users.id, user.id));
  await audit(ctx, ctx.db, { userId: user.id, action: 'login', ip: meta.ip });
  return { me: meDto(ctx, user), token: session.token, expiresAt: session.expiresAt };
}
