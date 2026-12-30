import crypto from 'node:crypto';
import { getDb } from '../connection/index.js';
import { iso, parseJson } from '../../utils/serialize.js';
import type { CheckReport, OpportunityType } from '../../../../shared/types.js';

export interface CheckRow {
  id: string;
  user_id: string | null;
  is_demo: boolean;
  input_text: string;
  input_url: string | null;
  opportunity_type: OpportunityType;
  status: string;
  summary: string;
  report_json: CheckReport;
  mode: string;
  engine_version: string;
  human_review_note: string | null;
  created_at: string;
  completed_at: string | null;
}

type RawCheck = Omit<CheckRow, 'created_at' | 'completed_at' | 'report_json'> & {
  created_at: Date | string;
  completed_at: Date | string | null;
  report_json: unknown;
};

function map(r: RawCheck): CheckRow {
  return {
    ...r,
    report_json: parseJson<CheckReport>(r.report_json, {} as CheckReport),
    created_at: iso(r.created_at) as string,
    completed_at: iso(r.completed_at),
  };
}

export async function insertCheck(report: CheckReport, userId: string | null, isDemo = false): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO checks (id, user_id, is_demo, input_text, input_url, opportunity_type, status, summary, report_json, research_summary, mode, engine_version, created_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO NOTHING`,
      [
        report.id,
        userId,
        isDemo,
        report.inputText,
        report.inputUrl,
        report.opportunityType,
        report.status,
        report.summary,
        JSON.stringify(report),
        report.research ? JSON.stringify(report.research) : null,
        report.mode,
        report.engineVersion,
        report.createdAt,
        report.completedAt,
      ],
    );
    if (isDemo) return;
    // المصادر أولًا لأن الأدلة تشير إليها بمفتاح أجنبي
    for (const s of report.sources) {
      await tx.query(
        `INSERT INTO sources (id, check_id, title, url, final_url, domain, publisher, source_tier, source_type, fetch_mode, provider, discovery_query, published_at, fetched_at, excerpt, content_hash, relevance_score, relevance_reason, quality_score, quality_reasons, included, exclusion_reason, used_as_evidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [
          s.id, report.id, s.title, s.url, s.finalUrl ?? null, s.domain ?? null, s.publisher, s.tier,
          s.sourceType ?? null, s.fetchMode ?? null, s.provider ?? null, s.query ?? null,
          s.publishedAt, s.fetchedAt, s.excerpt, s.contentHash ?? null,
          s.relevanceScore ?? null, s.relevanceReason ?? null, s.qualityScore ?? null,
          s.qualityReasons ? JSON.stringify(s.qualityReasons) : null,
          s.included !== false, s.exclusionReason ?? null, Boolean(s.usedAsEvidence),
        ],
      );
    }
    for (const claim of report.claims) {
      await tx.query(
        `INSERT INTO claims (id, check_id, claim_text, claim_type, claim_status, original_excerpt, explanation)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [`${report.id}_${claim.id}`, report.id, claim.text, claim.type, claim.status, claim.originalExcerpt, claim.explanation],
      );
      for (const ev of claim.evidence) {
        // بعض الأدلة قد تشير إلى مصدر غير محفوظ في قائمة المصادر (مثل مصدر بلا نص) — نتجاهلها بأمان
        const exists = report.sources.some((s) => s.id === ev.sourceId);
        if (!exists) continue;
        await tx.query(
          `INSERT INTO claim_evidence (id, claim_id, source_id, relation, reason, support_excerpt, match_strength) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [`ev_${crypto.randomBytes(6).toString('hex')}`, `${report.id}_${claim.id}`, ev.sourceId, ev.relation, ev.reason, ev.excerpt ?? null, ev.matchStrength ?? null],
        );
      }
    }
    // سجل استعلامات البحث ونتائجها الخام (بما فيها المكرر والمستبعد)
    const queryIdByText = new Map<string, string>();
    for (const [i, q] of (report.searchQueries || []).entries()) {
      const qid = `sq_${crypto.randomBytes(6).toString('hex')}`;
      queryIdByText.set(q.query, qid);
      await tx.query(
        `INSERT INTO search_queries (id, check_id, query, purpose, claim_ids, round) VALUES ($1,$2,$3,$4,$5,$6)`,
        [qid, report.id, q.query, q.purpose, JSON.stringify(q.claimIds), q.round || i + 1],
      );
    }
    for (const r of report.searchResultsLog || []) {
      const qid = queryIdByText.get(r.query) || null;
      await tx.query(
        `INSERT INTO search_results (id, check_id, query_id, provider, title, url, snippet, domain, duplicate, relevant, relevance_score, exclusion_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          `sr_${crypto.randomBytes(6).toString('hex')}`, report.id, qid, r.provider, r.title, r.url, r.snippet ?? null,
          (() => { try { return new URL(r.url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } })(),
          Boolean(r.duplicate), r.relevant, r.relevanceScore ?? null, r.exclusionReason ?? null,
        ],
      );
    }
  });
}

export async function getCheckById(id: string): Promise<CheckRow | null> {
  const raw = await getDb().one<RawCheck>('SELECT * FROM checks WHERE id = $1', [id]);
  return raw ? map(raw) : null;
}

export async function listChecksByUser(userId: string): Promise<Array<Pick<CheckRow, 'id' | 'input_url' | 'opportunity_type' | 'status' | 'summary' | 'created_at' | 'completed_at' | 'mode'>>> {
  const r = await getDb().query<{
    id: string;
    input_url: string | null;
    opportunity_type: OpportunityType;
    status: string;
    summary: string;
    created_at: Date | string;
    completed_at: Date | string | null;
    mode: string;
  }>(
    `SELECT id, input_url, opportunity_type, status, summary, created_at, completed_at, mode
     FROM checks WHERE user_id = $1 AND is_demo = FALSE ORDER BY created_at DESC LIMIT 100`,
    [userId],
  );
  return r.rows.map((x) => ({ ...x, created_at: iso(x.created_at) as string, completed_at: iso(x.completed_at) }));
}

export async function deleteCheckById(id: string): Promise<boolean> {
  const r = await getDb().query('DELETE FROM checks WHERE id = $1', [id]);
  return r.rowCount > 0;
}

export async function setHumanReviewNote(id: string, note: string | null): Promise<CheckRow | null> {
  const db = getDb();
  const existing = await getCheckById(id);
  if (!existing) return null;
  const report = existing.report_json;
  report.humanReviewNote = note;
  const raw = await db.one<RawCheck>(
    'UPDATE checks SET human_review_note = $2, report_json = $3 WHERE id = $1 RETURNING *',
    [id, note, JSON.stringify(report)],
  );
  return raw ? map(raw) : null;
}

export async function listRecentChecks(limit = 60): Promise<
  Array<{ id: string; status: string; summary: string; createdAt: string; userEmail: string | null; opportunityType: string; mode: string; humanReviewNote: string | null }>
> {
  const r = await getDb().query<{
    id: string;
    status: string;
    summary: string;
    created_at: Date | string;
    email: string | null;
    opportunity_type: string;
    mode: string;
    human_review_note: string | null;
  }>(
    `SELECT c.id, c.status, c.summary, c.created_at, p.email, c.opportunity_type, c.mode, c.human_review_note
     FROM checks c LEFT JOIN profiles p ON p.id = c.user_id
     WHERE c.is_demo = FALSE ORDER BY c.created_at DESC LIMIT $1`,
    [limit],
  );
  return r.rows.map((x) => ({
    id: x.id,
    status: x.status,
    summary: x.summary,
    createdAt: iso(x.created_at) as string,
    userEmail: x.email,
    opportunityType: x.opportunity_type,
    mode: x.mode,
    humanReviewNote: x.human_review_note,
  }));
}

export async function countChecks(): Promise<{ total: number; today: number }> {
  const r = await getDb().one<{ total: string; today: string }>(
    `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) AS today FROM checks WHERE is_demo = FALSE`,
  );
  return { total: Number(r?.total || 0), today: Number(r?.today || 0) };
}
