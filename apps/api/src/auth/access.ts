/**
 * Controle de acesso aos dados dos idosos (RN08): cuidadores veem apenas os idosos vinculados;
 * administradores veem todos.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Role } from '@elderwatch/shared';
import type { DbOrTx } from '../db/client.js';
import { devices, elderCaregivers, elders, users, type ElderRow } from '../db/schema.js';
import { conflict, forbidden, notFound } from '../errors.js';
import { lockElders } from '../db/locks.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
}

export const isAdmin = (u: AuthUser): boolean => u.role === 'admin';

export function requireAdmin(u: AuthUser): void {
  if (!isAdmin(u)) throw forbidden('Somente a equipe administradora pode fazer isso.');
}

/** Idosos acessíveis, na ordem de cadastro. */
export async function listAccessibleElders(db: DbOrTx, user: AuthUser): Promise<ElderRow[]> {
  if (isAdmin(user)) {
    return db.select().from(elders).orderBy(asc(elders.createdAt), asc(elders.name));
  }
  const rows = await db
    .select({ elder: elders })
    .from(elders)
    .innerJoin(elderCaregivers, eq(elderCaregivers.elderId, elders.id))
    .where(eq(elderCaregivers.userId, user.id))
    .orderBy(asc(elders.createdAt), asc(elders.name));
  return rows.map((r) => r.elder);
}

/** Ids acessíveis (ou `all` para administradores). */
export async function accessibleElderIds(db: DbOrTx, user: AuthUser): Promise<Set<string> | 'all'> {
  if (isAdmin(user)) return 'all';
  const rows = await db
    .select({ elderId: elderCaregivers.elderId })
    .from(elderCaregivers)
    .where(eq(elderCaregivers.userId, user.id));
  return new Set(rows.map((r) => r.elderId));
}

export async function canAccessElder(db: DbOrTx, user: AuthUser, elderId: string): Promise<boolean> {
  if (isAdmin(user)) return true;
  const rows = await db
    .select({ elderId: elderCaregivers.elderId })
    .from(elderCaregivers)
    .where(and(eq(elderCaregivers.userId, user.id), eq(elderCaregivers.elderId, elderId)))
    .limit(1);
  return rows.length > 0;
}

/** Carrega o idoso se o usuário tiver acesso; senão responde 404 (não revela a existência). */
export async function getAccessibleElder(db: DbOrTx, user: AuthUser, elderId: string): Promise<ElderRow> {
  const [elder] = await db.select().from(elders).where(eq(elders.id, elderId)).limit(1);
  if (!elder || !(await canAccessElder(db, user, elderId))) throw notFound('Pessoa não encontrada.');
  return elder;
}

/** Filtra ids pelo acesso do usuário. */
export async function filterAccessible(db: DbOrTx, user: AuthUser, elderIds: string[]): Promise<string[]> {
  if (isAdmin(user) || elderIds.length === 0) return elderIds;
  const rows = await db
    .select({ elderId: elderCaregivers.elderId })
    .from(elderCaregivers)
    .where(and(eq(elderCaregivers.userId, user.id), inArray(elderCaregivers.elderId, elderIds)));
  const allowed = new Set(rows.map((r) => r.elderId));
  return elderIds.filter((id) => allowed.has(id));
}

export function assertSelfOrAdmin(user: AuthUser, userId: string): void {
  if (!isAdmin(user) && user.id !== userId) throw forbidden();
}

/**
 * RN04: a pessoa com pulseira ativa precisa continuar com pelo menos um cuidador vinculado
 * (conta ativa). Chamado antes de desvincular ou desativar contas.
 * - `withoutUserId`: a conta que deixa de contar (desvinculada ou desativada);
 * - `caregiverIds`: o novo conjunto de vínculos da pessoa (no lugar dos atuais).
 */
export async function assertKeepsCaregiver(
  db: DbOrTx,
  elderIds: string[],
  opts: { withoutUserId?: string; caregiverIds?: string[] },
): Promise<void> {
  const unique = [...new Set(elderIds)];
  if (unique.length === 0) return;
  // trava as pessoas: duas desvinculações/desativações simultâneas não deixam ninguém sem cuidador
  await lockElders(db, unique);
  const withDevice = await db
    .select({ elderId: elders.id, shortName: elders.shortName })
    .from(devices)
    .innerJoin(elders, eq(elders.id, devices.elderId))
    .where(and(inArray(devices.elderId, unique), eq(devices.status, 'active')));
  for (const e of withDevice) {
    let candidates = opts.caregiverIds
      ? [...new Set(opts.caregiverIds)]
      : (await db.select({ userId: elderCaregivers.userId }).from(elderCaregivers).where(eq(elderCaregivers.elderId, e.elderId))).map(
          (l) => l.userId,
        );
    if (opts.withoutUserId) candidates = candidates.filter((id) => id !== opts.withoutUserId);
    const active = candidates.length
      ? await db
          .select({ id: users.id })
          .from(users)
          .where(and(inArray(users.id, candidates), eq(users.active, true)))
          .limit(1)
      : [];
    if (active.length === 0) {
      throw conflict(
        'last_caregiver',
        `A pulseira de ${e.shortName} está ativa e precisa de pelo menos um cuidador vinculado. Vincule outra conta antes de remover esta.`,
      );
    }
  }
}

/**
 * Dentre os usuários informados, os que podem receber dados do idoso agora: contas ativas que
 * são administradoras ou cuidadoras vinculadas (RN08). Usado antes de mandar push/painel.
 */
export async function usersWithAccess(db: DbOrTx, elderId: string, userIds: string[]): Promise<Set<string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Set();
  const rows = await db
    .select({ id: users.id, role: users.role, active: users.active })
    .from(users)
    .where(inArray(users.id, unique));
  const links = await db
    .select({ userId: elderCaregivers.userId })
    .from(elderCaregivers)
    .where(and(eq(elderCaregivers.elderId, elderId), inArray(elderCaregivers.userId, unique)));
  const linked = new Set(links.map((l) => l.userId));
  return new Set(rows.filter((u) => u.active && (u.role === 'admin' || linked.has(u.id))).map((u) => u.id));
}
