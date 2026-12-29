import { getDb } from '../connection/index.js';
import { iso } from '../../utils/serialize.js';

export interface KnowledgeRow {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  published: boolean;
  updated_at: string;
}

type RawArticle = Omit<KnowledgeRow, 'updated_at'> & { updated_at: Date | string };

function map(r: RawArticle): KnowledgeRow {
  return { ...r, updated_at: iso(r.updated_at) as string };
}

export async function listArticles(publishedOnly: boolean): Promise<KnowledgeRow[]> {
  const r = await getDb().query<RawArticle>(
    `SELECT * FROM knowledge_articles ${publishedOnly ? 'WHERE published = TRUE' : ''} ORDER BY updated_at DESC`,
  );
  return r.rows.map(map);
}

export async function getArticleBySlug(slug: string, publishedOnly: boolean): Promise<KnowledgeRow | null> {
  const raw = await getDb().one<RawArticle>(
    `SELECT * FROM knowledge_articles WHERE slug = $1 ${publishedOnly ? 'AND published = TRUE' : ''}`,
    [slug],
  );
  return raw ? map(raw) : null;
}

export async function createArticle(p: { id: string; slug: string; title: string; summary: string; body: string; published: boolean }): Promise<KnowledgeRow> {
  const raw = await getDb().one<RawArticle>(
    `INSERT INTO knowledge_articles (id, slug, title, summary, body, published, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,NOW()) RETURNING *`,
    [p.id, p.slug, p.title, p.summary, p.body, p.published],
  );
  return map(raw as RawArticle);
}

export async function updateArticle(
  id: string,
  p: { slug?: string; title?: string; summary?: string; body?: string; published?: boolean },
): Promise<KnowledgeRow | null> {
  const existing = await getDb().one<RawArticle>('SELECT * FROM knowledge_articles WHERE id = $1', [id]);
  if (!existing) return null;
  const raw = await getDb().one<RawArticle>(
    `UPDATE knowledge_articles SET slug=$2, title=$3, summary=$4, body=$5, published=$6, updated_at=NOW() WHERE id=$1 RETURNING *`,
    [id, p.slug ?? existing.slug, p.title ?? existing.title, p.summary ?? existing.summary, p.body ?? existing.body, p.published ?? existing.published],
  );
  return raw ? map(raw) : null;
}

export async function deleteArticle(id: string): Promise<boolean> {
  const r = await getDb().query('DELETE FROM knowledge_articles WHERE id = $1', [id]);
  return r.rowCount > 0;
}
