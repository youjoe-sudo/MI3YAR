import { getDb } from '../connection/index.js';
import { iso } from '../../utils/serialize.js';

export interface TrustedSourceRow {
  id: string;
  name: string;
  domain: string;
  category: string;
  official_url: string;
  verification_notes: string | null;
  is_active: boolean;
  updated_at: string;
}

type RawSource = Omit<TrustedSourceRow, 'updated_at'> & { updated_at: Date | string };

function map(r: RawSource): TrustedSourceRow {
  return { ...r, updated_at: iso(r.updated_at) as string };
}

export async function listTrustedSources(activeOnly: boolean): Promise<TrustedSourceRow[]> {
  const r = await getDb().query<RawSource>(
    `SELECT * FROM trusted_sources ${activeOnly ? 'WHERE is_active = TRUE' : ''} ORDER BY category, name`,
  );
  return r.rows.map(map);
}

export async function createTrustedSource(p: {
  id: string;
  name: string;
  domain: string;
  category: string;
  officialUrl: string;
  verificationNotes: string | null;
}): Promise<TrustedSourceRow> {
  const raw = await getDb().one<RawSource>(
    `INSERT INTO trusted_sources (id, name, domain, category, official_url, verification_notes, is_active, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,TRUE,NOW()) RETURNING *`,
    [p.id, p.name, p.domain.toLowerCase(), p.category, p.officialUrl, p.verificationNotes],
  );
  return map(raw as RawSource);
}

export async function updateTrustedSource(
  id: string,
  p: { name?: string; domain?: string; category?: string; officialUrl?: string; verificationNotes?: string | null; isActive?: boolean },
): Promise<TrustedSourceRow | null> {
  const existing = await getDb().one<RawSource>('SELECT * FROM trusted_sources WHERE id = $1', [id]);
  if (!existing) return null;
  const merged = {
    name: p.name ?? existing.name,
    domain: (p.domain ?? existing.domain).toLowerCase(),
    category: p.category ?? existing.category,
    official_url: p.officialUrl ?? existing.official_url,
    verification_notes: p.verificationNotes === undefined ? existing.verification_notes : p.verificationNotes,
    is_active: p.isActive === undefined ? existing.is_active : p.isActive,
  };
  const raw = await getDb().one<RawSource>(
    `UPDATE trusted_sources SET name=$2, domain=$3, category=$4, official_url=$5, verification_notes=$6, is_active=$7, updated_at=NOW()
     WHERE id=$1 RETURNING *`,
    [id, merged.name, merged.domain, merged.category, merged.official_url, merged.verification_notes, merged.is_active],
  );
  return raw ? map(raw) : null;
}

export async function deleteTrustedSource(id: string): Promise<boolean> {
  const r = await getDb().query('DELETE FROM trusted_sources WHERE id = $1', [id]);
  return r.rowCount > 0;
}

export async function countActiveTrustedSources(): Promise<number> {
  const r = await getDb().one<{ c: string }>('SELECT COUNT(*) AS c FROM trusted_sources WHERE is_active = TRUE');
  return Number(r?.c || 0);
}
