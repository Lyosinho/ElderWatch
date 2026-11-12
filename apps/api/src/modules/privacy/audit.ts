/**
 * Auditoria (LGPD): login, acesso administrativo a dados de saúde, exportação e exclusão.
 */
import type { AppContext } from '../../context.js';
import type { DbOrTx } from '../../db/client.js';
import { auditLogs } from '../../db/schema.js';

export type AuditAction =
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'password_changed'
  | 'view_health_data'
  | 'export_elder'
  | 'delete_elder'
  | 'consent_recorded'
  | 'consent_revoked'
  | 'user_created'
  | 'user_updated'
  | 'user_deactivated'
  | 'device_created'
  | 'device_token_rotated'
  | 'device_deleted'
  | 'firmware_uploaded'
  | 'firmware_published'
  | 'ota_requested';

export async function audit(
  ctx: Pick<AppContext, 'clock'>,
  db: DbOrTx,
  entry: {
    userId: string | null;
    action: AuditAction;
    entity?: string;
    entityId?: string;
    ip?: string | null;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(auditLogs).values({
    at: ctx.clock.now(),
    userId: entry.userId,
    action: entry.action,
    entity: entry.entity ?? null,
    entityId: entry.entityId ?? null,
    ip: entry.ip ?? null,
    data: entry.data ?? {},
  });
}

/**
 * Registra acesso de administrador a dados de saúde de um idoso, no máximo uma vez a cada
 * 10 minutos por par (administrador, idoso), para não inflar a tabela.
 */
const lastHealthView = new Map<string, number>();
export async function auditHealthView(
  ctx: Pick<AppContext, 'clock' | 'db'>,
  user: { id: string; role: string },
  elderId: string,
  ip?: string | null,
): Promise<void> {
  if (user.role !== 'admin') return;
  const key = `${user.id}:${elderId}`;
  const now = ctx.clock.nowMs();
  const last = lastHealthView.get(key);
  if (last !== undefined && now - last < 10 * 60_000 && now >= last) return;
  lastHealthView.set(key, now);
  await audit(ctx, ctx.db, { userId: user.id, action: 'view_health_data', entity: 'elder', entityId: elderId, ip: ip ?? null });
}
