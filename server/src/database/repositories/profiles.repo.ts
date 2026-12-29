import { getDb } from '../connection/index.js';
import { iso } from '../../utils/serialize.js';

export interface ProfileRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: 'user' | 'admin';
  disabled: boolean;
  created_at: string;
}

type RawProfile = Omit<ProfileRow, 'created_at'> & { created_at: Date | string };

function map(r: RawProfile): ProfileRow {
  return { ...r, created_at: iso(r.created_at) as string };
}

export async function findProfileByEmail(email: string): Promise<ProfileRow | null> {
  const raw = await getDb().one<RawProfile>('SELECT * FROM profiles WHERE email = $1', [email.toLowerCase()]);
  return raw ? map(raw) : null;
}

export async function findProfileById(id: string): Promise<ProfileRow | null> {
  const raw = await getDb().one<RawProfile>('SELECT * FROM profiles WHERE id = $1', [id]);
  return raw ? map(raw) : null;
}

export async function findProfileRole(id: string): Promise<{ role: string; disabled: boolean } | null> {
  return getDb().one('SELECT role, disabled FROM profiles WHERE id = $1', [id]);
}

export async function createProfile(p: { id: string; email: string; passwordHash: string; displayName: string; role?: 'user' | 'admin' }): Promise<ProfileRow> {
  const raw = await getDb().one<RawProfile>(
    `INSERT INTO profiles (id, email, password_hash, display_name, role)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [p.id, p.email.toLowerCase(), p.passwordHash, p.displayName, p.role || 'user'],
  );
  return map(raw as RawProfile);
}

export async function updateDisplayName(id: string, displayName: string): Promise<void> {
  await getDb().query('UPDATE profiles SET display_name = $2 WHERE id = $1', [id, displayName]);
}

export async function setProfileDisabled(id: string, disabled: boolean): Promise<void> {
  await getDb().query('UPDATE profiles SET disabled = $2 WHERE id = $1', [id, disabled]);
  if (disabled) await getDb().query('DELETE FROM sessions WHERE user_id = $1', [id]);
}

export async function setProfileRole(id: string, role: 'user' | 'admin'): Promise<void> {
  await getDb().query('UPDATE profiles SET role = $2 WHERE id = $1', [id, role]);
}

export async function deleteProfileCascade(id: string): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM checks WHERE user_id = $1', [id]);
    await tx.query('DELETE FROM profiles WHERE id = $1', [id]);
  });
}

export async function countActiveAdmins(): Promise<number> {
  const r = await getDb().one<{ c: string }>("SELECT COUNT(*) AS c FROM profiles WHERE role = 'admin' AND disabled = FALSE");
  return Number(r?.c || 0);
}

export async function countProfiles(): Promise<number> {
  const r = await getDb().one<{ c: string }>('SELECT COUNT(*) AS c FROM profiles');
  return Number(r?.c || 0);
}

export async function listProfilesWithStats(): Promise<
  Array<{ id: string; email: string; displayName: string; role: string; disabled: boolean; createdAt: string; checksCount: number }>
> {
  const r = await getDb().query<{
    id: string;
    email: string;
    display_name: string;
    role: string;
    disabled: boolean;
    created_at: Date | string;
    checks_count: string;
  }>(`
    SELECT p.id, p.email, p.display_name, p.role, p.disabled, p.created_at,
           COUNT(c.id) FILTER (WHERE c.is_demo = FALSE) AS checks_count
    FROM profiles p
    LEFT JOIN checks c ON c.user_id = p.id
    GROUP BY p.id
    ORDER BY p.created_at DESC
    LIMIT 200
  `);
  return r.rows.map((x) => ({
    id: x.id,
    email: x.email,
    displayName: x.display_name,
    role: x.role,
    disabled: x.disabled,
    createdAt: iso(x.created_at) as string,
    checksCount: Number(x.checks_count || 0),
  }));
}
