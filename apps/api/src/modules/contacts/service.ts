/**
 * Contatos de emergência / "Quem recebe os alertas" (RF16, RN05, D05).
 */
import { and, asc, eq, inArray, max, ne } from 'drizzle-orm';
import {
  normalizePhone,
  type Contact,
  type ContactInput,
  type Recipient,
  type RecipientInput,
} from '@elderwatch/shared';
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import { contacts, devices, elderCaregivers, elders, users, type ContactRow } from '../../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../../errors.js';
import { filterAccessible, getAccessibleElder, isAdmin, listAccessibleElders, type AuthUser } from '../../auth/access.js';
import { lockElders } from '../../db/locks.js';

export function contactDto(c: ContactRow, me: Pick<AuthUser, 'id'>, readOnly = false): Contact {
  return {
    id: c.id,
    elderId: c.elderId,
    userId: c.userId,
    isMe: !!c.userId && c.userId === me.id,
    name: c.name,
    phone: c.phone,
    relationship: c.relationship,
    channels: c.channels,
    delaySeconds: c.delaySeconds,
    triggerFilter: c.triggerFilter,
    scheduleStart: c.scheduleStart,
    scheduleEnd: c.scheduleEnd,
    active: c.active,
    position: c.position,
    readOnly,
  };
}

export function recipientKey(c: Pick<ContactRow, 'id' | 'userId' | 'phone'>): string {
  if (c.userId) return `user:${c.userId}`;
  if (c.phone) return `phone:${c.phone}`;
  return `contact:${c.id}`;
}

/** Valores a gravar a partir da entrada validada. */
function toColumns(input: ContactInput) {
  return {
    name: input.name.trim(),
    phone: input.phone ? normalizePhone(input.phone) : null,
    relationship: input.relationship?.trim() || null,
    userId: input.userId,
    channels: [...new Set(input.channels)],
    delaySeconds: input.delaySeconds,
    triggerFilter: input.triggerFilter,
    scheduleStart: input.scheduleStart,
    scheduleEnd: input.scheduleEnd,
    active: input.active,
  };
}

/**
 * A conta ligada ao contato precisa existir, estar ativa e acompanhar o idoso (ou ser administradora).
 * Só a administração liga um contato à conta de um administrador (D26).
 */
async function assertLinkedUser(db: DbOrTx, actor: AuthUser, userId: string | null, elderId: string): Promise<void> {
  if (!userId) return;
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u || !u.active) throw badRequest('invalid_user', 'A conta escolhida não existe ou está desativada.');
  if (u.role === 'admin' && !isAdmin(actor)) {
    throw forbidden('Só a administração liga um contato à conta de um administrador.');
  }
  if (u.role === 'admin') return;
  const link = await db
    .select()
    .from(elderCaregivers)
    .where(and(eq(elderCaregivers.elderId, elderId), eq(elderCaregivers.userId, userId)))
    .limit(1);
  if (link.length === 0) throw badRequest('invalid_user', `${u.name} não acompanha esta pessoa no painel.`);
}

/**
 * D26: o cuidador vê os contatos ligados à conta de um administrador, mas só a administração os
 * altera ou remove. Devolve o teste a aplicar em cada contato da lista.
 */
async function readOnlyFor(
  db: DbOrTx,
  user: AuthUser,
  rows: Pick<ContactRow, 'userId'>[],
): Promise<(c: Pick<ContactRow, 'userId'>) => boolean> {
  const linked = [...new Set(rows.flatMap((c) => (c.userId ? [c.userId] : [])))];
  if (isAdmin(user) || linked.length === 0) return () => false;
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, linked), eq(users.role, 'admin')));
  const adminIds = new Set(admins.map((u) => u.id));
  return (c) => !!c.userId && adminIds.has(c.userId);
}

async function assertCanChange(db: DbOrTx, user: AuthUser, rows: ContactRow[]): Promise<void> {
  const readOnly = await readOnlyFor(db, user, rows);
  if (rows.some(readOnly)) throw forbidden('Só a administração altera este contato.');
}

/**
 * RN05: com a pulseira ativa, o idoso precisa manter pelo menos um contato ativo.
 * `remainingActive` = quantos contatos ativos sobram depois da mudança.
 */
async function assertKeepsActiveContact(db: DbOrTx, elderId: string, remainingActive: number): Promise<void> {
  if (remainingActive > 0) return;
  const [device] = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.elderId, elderId), eq(devices.status, 'active')))
    .limit(1);
  if (device) {
    const [e] = await db.select({ shortName: elders.shortName }).from(elders).where(eq(elders.id, elderId));
    throw conflict(
      'last_contact',
      `A pulseira de ${e?.shortName ?? 'esta pessoa'} está ativa e precisa de pelo menos um contato de emergência ativo.`,
    );
  }
}

async function countActive(db: DbOrTx, elderId: string, excludingIds: string[] = []): Promise<number> {
  const rows = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.elderId, elderId), eq(contacts.active, true)));
  return rows.filter((r) => !excludingIds.includes(r.id)).length;
}

async function nextPosition(db: DbOrTx, elderId: string): Promise<number> {
  const [r] = await db.select({ m: max(contacts.position) }).from(contacts).where(eq(contacts.elderId, elderId));
  return r?.m === null || r?.m === undefined ? 0 : r.m + 1;
}

export async function listContacts(ctx: AppContext, user: AuthUser, elderId: string): Promise<Contact[]> {
  await getAccessibleElder(ctx.db, user, elderId);
  const rows = await ctx.db
    .select()
    .from(contacts)
    .where(eq(contacts.elderId, elderId))
    .orderBy(asc(contacts.position), asc(contacts.createdAt));
  const readOnly = await readOnlyFor(ctx.db, user, rows);
  return rows.map((c) => contactDto(c, user, readOnly(c)));
}

export async function createContact(ctx: AppContext, user: AuthUser, elderId: string, input: ContactInput): Promise<Contact> {
  await getAccessibleElder(ctx.db, user, elderId);
  const row = await ctx.db.transaction(async (tx) => {
    await assertLinkedUser(tx, user, input.userId, elderId);
    const now = ctx.clock.now();
    const [c] = await tx
      .insert(contacts)
      .values({
        id: ctx.newId(),
        elderId,
        ...toColumns(input),
        position: await nextPosition(tx, elderId),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return c!;
  });
  ctx.bus.publish({ type: 'contacts', elderId }, elderId);
  return contactDto(row, user);
}

async function loadContactForUser(ctx: AppContext, db: DbOrTx, user: AuthUser, contactId: string): Promise<ContactRow> {
  const [c] = await db.select().from(contacts).where(eq(contacts.id, contactId)).limit(1);
  if (!c) throw notFound('Contato não encontrado.');
  await getAccessibleElder(db, user, c.elderId);
  return c;
}

export async function updateContact(ctx: AppContext, user: AuthUser, contactId: string, input: ContactInput): Promise<Contact> {
  const row = await ctx.db.transaction(async (tx) => {
    const c = await loadContactForUser(ctx, tx, user, contactId);
    await assertCanChange(tx, user, [c]);
    await lockElders(tx, [c.elderId]); // RN05: conta os contatos ativos sem outra mudança no meio
    await assertLinkedUser(tx, user, input.userId, c.elderId);
    if (c.active && !input.active) {
      await assertKeepsActiveContact(tx, c.elderId, await countActive(tx, c.elderId, [c.id]));
    }
    const [u] = await tx
      .update(contacts)
      .set({ ...toColumns(input), updatedAt: ctx.clock.now() })
      .where(eq(contacts.id, c.id))
      .returning();
    return u!;
  });
  ctx.bus.publish({ type: 'contacts', elderId: row.elderId }, row.elderId);
  return contactDto(row, user);
}

export async function deleteContact(ctx: AppContext, user: AuthUser, contactId: string): Promise<void> {
  const elderId = await ctx.db.transaction(async (tx) => {
    const c = await loadContactForUser(ctx, tx, user, contactId);
    await assertCanChange(tx, user, [c]);
    await lockElders(tx, [c.elderId]); // RN05
    if (c.active) await assertKeepsActiveContact(tx, c.elderId, await countActive(tx, c.elderId, [c.id]));
    await tx.delete(contacts).where(eq(contacts.id, c.id));
    return c.elderId;
  });
  ctx.bus.publish({ type: 'contacts', elderId }, elderId);
}

// ---------------------------------------------------------------------------
// Agrupamento para a visão geral
// ---------------------------------------------------------------------------

export async function aggregateRecipients(db: DbOrTx, elderIds: string[], me: AuthUser): Promise<Recipient[]> {
  if (elderIds.length === 0) return [];
  const rows = await db
    .select({ c: contacts, elderCreated: elders.createdAt })
    .from(contacts)
    .innerJoin(elders, eq(elders.id, contacts.elderId))
    .where(inArray(contacts.elderId, elderIds))
    .orderBy(asc(contacts.position), asc(elders.createdAt), asc(contacts.createdAt));
  const groups = new Map<string, ContactRow[]>();
  for (const { c } of rows) {
    const key = recipientKey(c);
    const g = groups.get(key);
    if (g) g.push(c);
    else groups.set(key, [c]);
  }
  const readOnly = await readOnlyFor(db, me, rows.map((r) => r.c));
  return [...groups.entries()].map(([key, list]) => {
    const first = list[0]!;
    return {
      key,
      name: first.name,
      isMe: !!first.userId && first.userId === me.id,
      userId: first.userId,
      phone: first.phone,
      relationship: first.relationship,
      channels: first.channels,
      delaySeconds: first.delaySeconds,
      triggerFilter: first.triggerFilter,
      scheduleStart: first.scheduleStart,
      scheduleEnd: first.scheduleEnd,
      active: list.some((c) => c.active),
      contactIds: list.map((c) => c.id),
      elderIds: [...new Set(list.map((c) => c.elderId))],
      readOnly: readOnly(first),
    };
  });
}

async function groupContacts(db: DbOrTx, user: AuthUser, key: string): Promise<ContactRow[]> {
  const accessible = (await listAccessibleElders(db, user)).map((e) => e.id);
  if (accessible.length === 0) return [];
  const rows = await db.select().from(contacts).where(inArray(contacts.elderId, accessible));
  return rows.filter((c) => recipientKey(c) === key);
}

export async function createRecipient(ctx: AppContext, user: AuthUser, input: RecipientInput): Promise<Recipient> {
  const elderIds = [...new Set(input.elderIds)];
  const allowed = await filterAccessible(ctx.db, user, elderIds);
  if (allowed.length !== elderIds.length) throw notFound('Pessoa não encontrada.');
  const created = await ctx.db.transaction(async (tx) => {
    const out: ContactRow[] = [];
    const now = ctx.clock.now();
    for (const elderId of elderIds) {
      await assertLinkedUser(tx, user, input.contact.userId, elderId);
      const [c] = await tx
        .insert(contacts)
        .values({
          id: ctx.newId(),
          elderId,
          ...toColumns(input.contact),
          position: await nextPosition(tx, elderId),
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      out.push(c!);
    }
    return out;
  });
  for (const id of elderIds) ctx.bus.publish({ type: 'contacts', elderId: id }, id);
  const key = recipientKey(created[0]!);
  const all = await aggregateRecipients(ctx.db, (await listAccessibleElders(ctx.db, user)).map((e) => e.id), user);
  return all.find((r) => r.key === key)!;
}

export async function updateRecipient(ctx: AppContext, user: AuthUser, key: string, input: ContactInput): Promise<Recipient> {
  const changed = await ctx.db.transaction(async (tx) => {
    const group = await groupContacts(tx, user, key);
    if (group.length === 0) throw notFound('Contato não encontrado.');
    await assertCanChange(tx, user, group);
    await lockElders(tx, group.map((c) => c.elderId)); // RN05
    for (const c of group) {
      await assertLinkedUser(tx, user, input.userId, c.elderId);
      if (c.active && !input.active) {
        await assertKeepsActiveContact(tx, c.elderId, await countActive(tx, c.elderId, [c.id]));
      }
    }
    const ids = group.map((c) => c.id);
    await tx.update(contacts).set({ ...toColumns(input), updatedAt: ctx.clock.now() }).where(inArray(contacts.id, ids));
    const [first] = await tx.select().from(contacts).where(eq(contacts.id, ids[0]!));
    return { newKey: recipientKey(first!), elderIds: [...new Set(group.map((c) => c.elderId))] };
  });
  for (const id of changed.elderIds) ctx.bus.publish({ type: 'contacts', elderId: id }, id);
  const all = await aggregateRecipients(ctx.db, (await listAccessibleElders(ctx.db, user)).map((e) => e.id), user);
  const found = all.find((r) => r.key === changed.newKey);
  if (!found) throw notFound('Contato não encontrado.');
  return found;
}

export async function deleteRecipient(ctx: AppContext, user: AuthUser, key: string): Promise<void> {
  const elderIds = await ctx.db.transaction(async (tx) => {
    const group = await groupContacts(tx, user, key);
    if (group.length === 0) throw notFound('Contato não encontrado.');
    await assertCanChange(tx, user, group);
    await lockElders(tx, group.map((c) => c.elderId)); // RN05
    for (const c of group) {
      if (c.active) await assertKeepsActiveContact(tx, c.elderId, await countActive(tx, c.elderId, [c.id]));
    }
    await tx.delete(contacts).where(inArray(contacts.id, group.map((c) => c.id)));
    return [...new Set(group.map((c) => c.elderId))];
  });
  for (const id of elderIds) ctx.bus.publish({ type: 'contacts', elderId: id }, id);
}

/** Contatos ativos de um idoso (motor de alertas). */
export async function activeContactsOf(db: DbOrTx, elderId: string): Promise<ContactRow[]> {
  return db
    .select()
    .from(contacts)
    .where(and(eq(contacts.elderId, elderId), eq(contacts.active, true)))
    .orderBy(asc(contacts.position), asc(contacts.createdAt));
}

/**
 * Usuários do painel que podem ser ligados a contatos. Para o cuidador, as contas de cuidador que
 * acompanham as mesmas pessoas (D26).
 */
export async function userOptions(db: DbOrTx, user: AuthUser) {
  if (isAdmin(user)) {
    return db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.active, true))
      .orderBy(asc(users.name));
  }
  const mine = await db.select({ elderId: elderCaregivers.elderId }).from(elderCaregivers).where(eq(elderCaregivers.userId, user.id));
  const ids = mine.map((m) => m.elderId);
  if (ids.length === 0) return [{ id: user.id, name: user.name }];
  return db
    .selectDistinct({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(elderCaregivers, eq(elderCaregivers.userId, users.id))
    .where(and(inArray(elderCaregivers.elderId, ids), eq(users.active, true), ne(users.role, 'admin')))
    .orderBy(asc(users.name));
}
