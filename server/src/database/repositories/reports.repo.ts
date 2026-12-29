import crypto from 'node:crypto';
import { getDb } from '../connection/index.js';
import { iso } from '../../utils/serialize.js';

export async function insertShare(checkId: string, tokenHash: string, expiresAt: Date): Promise<void> {
  await getDb().query('INSERT INTO reports (id, check_id, share_token_hash, expires_at) VALUES ($1,$2,$3,$4)', [
    `shr_${crypto.randomBytes(8).toString('hex')}`,
    checkId,
    tokenHash,
    expiresAt.toISOString(),
  ]);
}

export async function findActiveShare(tokenHash: string): Promise<{ id: string; checkId: string; expiresAt: string } | null> {
  const row = await getDb().one<{ id: string; check_id: string; expires_at: Date | string }>(
    `SELECT id, check_id, expires_at FROM reports
     WHERE share_token_hash = $1 AND revoked = FALSE AND expires_at > NOW()`,
    [tokenHash],
  );
  if (!row) return null;
  return { id: row.id, checkId: row.check_id, expiresAt: iso(row.expires_at) as string };
}

export async function revokeSharesForCheck(checkId: string): Promise<void> {
  await getDb().query('UPDATE reports SET revoked = TRUE WHERE check_id = $1 AND revoked = FALSE', [checkId]);
}

export async function insertUserReport(p: { id: string; checkId: string; userId: string | null; reason: string; details: string }): Promise<void> {
  await getDb().query('INSERT INTO user_reports (id, check_id, user_id, reason, details) VALUES ($1,$2,$3,$4,$5)', [
    p.id,
    p.checkId,
    p.userId,
    p.reason,
    p.details,
  ]);
}

export async function listUserReports(): Promise<
  Array<{ id: string; checkId: string; reason: string; details: string | null; status: string; adminNote: string | null; createdAt: string; reviewedAt: string | null; checkSummary: string | null; userEmail: string | null }>
> {
  const r = await getDb().query<{
    id: string;
    check_id: string;
    reason: string;
    details: string | null;
    status: string;
    admin_note: string | null;
    created_at: Date | string;
    reviewed_at: Date | string | null;
    check_summary: string | null;
    email: string | null;
  }>(
    `SELECT r.id, r.check_id, r.reason, r.details, r.status, r.admin_note, r.created_at, r.reviewed_at,
            c.summary AS check_summary, p.email
     FROM user_reports r
     LEFT JOIN checks c ON c.id = r.check_id
     LEFT JOIN profiles p ON p.id = r.user_id
     ORDER BY r.created_at DESC LIMIT 200`,
  );
  return r.rows.map((x) => ({
    id: x.id,
    checkId: x.check_id,
    reason: x.reason,
    details: x.details,
    status: x.status,
    adminNote: x.admin_note,
    createdAt: iso(x.created_at) as string,
    reviewedAt: iso(x.reviewed_at),
    checkSummary: x.check_summary,
    userEmail: x.email,
  }));
}

export async function updateUserReport(id: string, status: string, adminNote: string | null): Promise<boolean> {
  const r = await getDb().query(
    'UPDATE user_reports SET status = $2, admin_note = $3, reviewed_at = NOW() WHERE id = $1',
    [id, status, adminNote],
  );
  return r.rowCount > 0;
}

export async function countOpenReports(): Promise<number> {
  const r = await getDb().one<{ c: string }>("SELECT COUNT(*) AS c FROM user_reports WHERE status IN ('open','reviewing')");
  return Number(r?.c || 0);
}
