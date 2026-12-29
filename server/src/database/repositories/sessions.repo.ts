import { getDb } from '../connection/index.js';
import { iso } from '../../utils/serialize.js';

export interface SessionUserRow {
  id: string;
  email: string;
  display_name: string;
  role: 'user' | 'admin';
  disabled: boolean;
  created_at: string;
}

export async function insertSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
  await getDb().query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, expiresAt.toISOString()]);
}

export async function findSessionUser(tokenHash: string): Promise<{ user: SessionUserRow; expiresAt: string } | null> {
  const row = await getDb().one<{
    id: string;
    email: string;
    display_name: string;
    role: 'user' | 'admin';
    disabled: boolean;
    created_at: Date | string;
    expires_at: Date | string;
  }>(
    `SELECT p.id, p.email, p.display_name, p.role, p.disabled, p.created_at, s.expires_at
     FROM sessions s JOIN profiles p ON p.id = s.user_id
     WHERE s.token_hash = $1`,
    [tokenHash],
  );
  if (!row) return null;
  return {
    user: {
      id: row.id,
      email: row.email,
      display_name: row.display_name,
      role: row.role,
      disabled: row.disabled,
      created_at: iso(row.created_at) as string,
    },
    expiresAt: iso(row.expires_at) as string,
  };
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await getDb().query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export async function deleteExpiredSessions(): Promise<void> {
  await getDb().query('DELETE FROM sessions WHERE expires_at < NOW()');
}
