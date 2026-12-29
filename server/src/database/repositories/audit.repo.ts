import { getDb } from '../connection/index.js';
import { iso, parseJson } from '../../utils/serialize.js';

export async function insertAudit(p: {
  id: string;
  adminId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  await getDb().query(
    `INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, metadata) VALUES ($1,$2,$3,$4,$5,$6)`,
    [p.id, p.adminId, p.action, p.targetType ?? null, p.targetId ?? null, p.metadata ? JSON.stringify(p.metadata) : null],
  );
}

export async function listAudit(limit = 100): Promise<
  Array<{ id: string; adminEmail: string | null; action: string; targetType: string | null; targetId: string | null; metadata: Record<string, unknown> | null; createdAt: string }>
> {
  const r = await getDb().query<{
    id: string;
    email: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    metadata: unknown;
    created_at: Date | string;
  }>(
    `SELECT l.id, p.email, l.action, l.target_type, l.target_id, l.metadata, l.created_at
     FROM admin_audit_logs l LEFT JOIN profiles p ON p.id = l.admin_id
     ORDER BY l.created_at DESC LIMIT $1`,
    [limit],
  );
  return r.rows.map((x) => ({
    id: x.id,
    adminEmail: x.email,
    action: x.action,
    targetType: x.target_type,
    targetId: x.target_id,
    metadata: parseJson<Record<string, unknown> | null>(x.metadata, null),
    createdAt: iso(x.created_at) as string,
  }));
}
