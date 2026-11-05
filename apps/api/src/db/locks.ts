/**
 * Travas de linha (`SELECT … FOR UPDATE`) para as regras "o primeiro vence" e para as regras que
 * contam linhas antes de alterar (RN04, RN05). No PostgreSQL, transações concorrentes em conexões
 * diferentes passam a esperar umas pelas outras; no PGlite a trava também é aceita (lá as
 * transações já rodam uma de cada vez). Devem ser chamadas dentro de uma transação.
 */
import { asc, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from './client.js';
import { alerts, elders, type AlertRow } from './schema.js';
import { notFound } from '../errors.js';

/** Trava e relê o alerta: ações simultâneas sobre o mesmo alerta passam a acontecer em fila. */
export async function lockAlert(tx: DbOrTx, alertId: string): Promise<AlertRow> {
  const [a] = await tx.select().from(alerts).where(eq(alerts.id, alertId)).for('update');
  if (!a) throw notFound('Alerta não encontrado.');
  return a;
}

/**
 * Trava as pessoas informadas (sempre na mesma ordem, para evitar impasse entre transações).
 * Usado antes de contar contatos ativos (RN05) ou cuidadores (RN04) e de remover/desativar.
 */
export async function lockElders(tx: DbOrTx, elderIds: string[]): Promise<void> {
  const ids = [...new Set(elderIds)].sort();
  if (ids.length === 0) return;
  await tx.select({ id: elders.id }).from(elders).where(inArray(elders.id, ids)).orderBy(asc(elders.id)).for('update');
}
