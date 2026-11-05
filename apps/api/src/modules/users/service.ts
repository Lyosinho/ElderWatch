/**
 * Usuários do painel (administração), perfil próprio e senha.
 */
import { asc, eq, inArray } from 'drizzle-orm';
import {
  initials,
  normalizePhone,
  type Me,
  type ProfileUpdate,
  type UserCreate,
  type UserSummary,
  type UserUpdate,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import { elderCaregivers, elders, pushSubscriptions, users, type UserRow } from '../../db/schema.js';
import { badRequest, conflict, notFound } from '../../errors.js';
import { assertKeepsCaregiver, requireAdmin, type AuthUser } from '../../auth/access.js';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import { deleteUserSessions } from '../../auth/sessions.js';
import { audit } from '../privacy/audit.js';

export function meDto(ctx: AppContext, u: Pick<UserRow, 'id' | 'name' | 'email' | 'phone' | 'role'>): Me {
  return {
    user: { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, initials: initials(u.name) },
    timezone: ctx.config.APP_TIMEZONE,
    serverTime: ctx.clock.now().toISOString(),
    pushPublicKey: ctx.push.enabled ? ctx.push.publicKey : null,
  };
}

async function elderIdsByUser(db: DbOrTx, userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: elderCaregivers.userId, elderId: elderCaregivers.elderId })
    .from(elderCaregivers)
    .where(inArray(elderCaregivers.userId, userIds));
  for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), r.elderId]);
  return map;
}

function summary(u: UserRow, elderIds: string[]): UserSummary {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    active: u.active,
    elderIds,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

export async function listUsers(ctx: AppContext, user: AuthUser): Promise<UserSummary[]> {
  requireAdmin(user);
  const rows = await ctx.db.select().from(users).orderBy(asc(users.name));
  const links = await elderIdsByUser(ctx.db, rows.map((r) => r.id));
  return rows.map((r) => summary(r, links.get(r.id) ?? []));
}

async function setLinks(db: DbOrTx, userId: string, elderIds: string[], now: Date): Promise<void> {
  const unique = [...new Set(elderIds)];
  if (unique.length) {
    const found = await db.select({ id: elders.id }).from(elders).where(inArray(elders.id, unique));
    if (found.length !== unique.length) throw badRequest('invalid_elder', 'Uma das pessoas escolhidas não existe.');
  }
  await db.delete(elderCaregivers).where(eq(elderCaregivers.userId, userId));
  if (unique.length) await db.insert(elderCaregivers).values(unique.map((elderId) => ({ elderId, userId, createdAt: now })));
}

export async function createUser(ctx: AppContext, admin: AuthUser, input: UserCreate, ip?: string): Promise<UserSummary> {
  requireAdmin(admin);
  const email = input.email.trim().toLowerCase();
  const [dup] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (dup) throw conflict('email_exists', 'Já existe uma conta com este e-mail.');
  const now = ctx.clock.now();
  const id = ctx.newId();
  const passwordHash = await hashPassword(input.password);
  await ctx.db.transaction(async (tx) => {
    await tx.insert(users).values({
      id,
      name: input.name.trim(),
      email,
      phone: input.phone ? normalizePhone(input.phone) : null,
      passwordHash,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    });
    await setLinks(tx, id, input.elderIds, now);
    await audit(ctx, tx, { userId: admin.id, action: 'user_created', entity: 'user', entityId: id, ip: ip ?? null, data: { email, role: input.role } });
  });
  ctx.bus.accessChanged();
  const [row] = await ctx.db.select().from(users).where(eq(users.id, id));
  return summary(row!, [...new Set(input.elderIds)]);
}

export async function updateUser(ctx: AppContext, admin: AuthUser, id: string, input: UserUpdate, ip?: string): Promise<UserSummary> {
  requireAdmin(admin);
  const [u] = await ctx.db.select().from(users).where(eq(users.id, id));
  if (!u) throw notFound('Conta não encontrada.');
  if (id === admin.id && (input.active === false || (input.role && input.role !== 'admin'))) {
    throw conflict('cannot_demote_self', 'Você não pode desativar nem rebaixar a própria conta.');
  }
  const now = ctx.clock.now();
  const set: Partial<typeof users.$inferInsert> = { updatedAt: now };
  if (input.name !== undefined) set.name = input.name.trim();
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (email !== u.email) {
      const [dup] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (dup) throw conflict('email_exists', 'Já existe uma conta com este e-mail.');
    }
    set.email = email;
  }
  if (input.phone !== undefined) set.phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.role !== undefined) set.role = input.role;
  if (input.active !== undefined) set.active = input.active;
  if (input.password !== undefined) set.passwordHash = await hashPassword(input.password);
  await ctx.db.transaction(async (tx) => {
    // RN04: pessoas com pulseira ativa não podem ficar sem cuidador
    const currentLinks = (await elderIdsByUser(tx, [id])).get(id) ?? [];
    if (input.active === false && u.active) {
      await assertKeepsCaregiver(tx, [...currentLinks, ...(input.elderIds ?? [])], { withoutUserId: id });
    } else if (input.elderIds !== undefined) {
      const keep = new Set(input.elderIds);
      await assertKeepsCaregiver(tx, currentLinks.filter((e) => !keep.has(e)), { withoutUserId: id });
    }
    await tx.update(users).set(set).where(eq(users.id, id));
    if (input.elderIds !== undefined) await setLinks(tx, id, input.elderIds, now);
    await audit(ctx, tx, { userId: admin.id, action: 'user_updated', entity: 'user', entityId: id, ip: ip ?? null, data: { fields: Object.keys(input) } });
  });
  if (input.active === false || input.password !== undefined) await deleteUserSessions(ctx, id);
  if (input.active === false) await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, id));
  if (input.elderIds !== undefined || input.role !== undefined || input.active !== undefined) ctx.bus.accessChanged();
  const [row] = await ctx.db.select().from(users).where(eq(users.id, id));
  const links = await elderIdsByUser(ctx.db, [id]);
  return summary(row!, links.get(id) ?? []);
}

/** "Excluir" desativa a conta (o histórico de quem respondeu é preservado). */
export async function deactivateUser(ctx: AppContext, admin: AuthUser, id: string, ip?: string): Promise<void> {
  requireAdmin(admin);
  if (id === admin.id) throw conflict('cannot_delete_self', 'Você não pode desativar a própria conta.');
  const [u] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.id, id));
  if (!u) throw notFound('Conta não encontrada.');
  await ctx.db.transaction(async (tx) => {
    // RN04: pessoas com pulseira ativa não podem ficar sem cuidador
    await assertKeepsCaregiver(tx, (await elderIdsByUser(tx, [id])).get(id) ?? [], { withoutUserId: id });
    await tx.update(users).set({ active: false, updatedAt: ctx.clock.now() }).where(eq(users.id, id));
  });
  await deleteUserSessions(ctx, id);
  // conta desativada não recebe mais push com dados de saúde
  await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, id));
  await audit(ctx, ctx.db, { userId: admin.id, action: 'user_deactivated', entity: 'user', entityId: id, ip: ip ?? null });
  ctx.bus.accessChanged();
}

export async function updateProfile(ctx: AppContext, user: AuthUser, input: ProfileUpdate): Promise<Me> {
  const [row] = await ctx.db
    .update(users)
    .set({ name: input.name.trim(), phone: input.phone ? normalizePhone(input.phone) : null, updatedAt: ctx.clock.now() })
    .where(eq(users.id, user.id))
    .returning();
  return meDto(ctx, row!);
}

export async function changePassword(
  ctx: AppContext,
  user: AuthUser,
  current: string,
  next: string,
  keepSessionId: string,
  ip?: string,
): Promise<void> {
  const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
  if (!row || !(await verifyPassword(current, row.passwordHash))) {
    throw badRequest('wrong_password', 'A senha atual não confere.');
  }
  await ctx.db.update(users).set({ passwordHash: await hashPassword(next), updatedAt: ctx.clock.now() }).where(eq(users.id, user.id));
  await deleteUserSessions(ctx, user.id, keepSessionId);
  await audit(ctx, ctx.db, { userId: user.id, action: 'password_changed', entity: 'user', entityId: user.id, ip: ip ?? null });
}
