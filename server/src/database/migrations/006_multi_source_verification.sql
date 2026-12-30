-- 006: محرك التحقق متعدد المصادر — حالات ادعاء موسعة، حقول المصادر والأدلة، سجل الاستعلامات والنتائج
-- ترحيل إضافي فقط: لا يعدّل بيانات موجودة ولا يغيّر ترحيلات سابقة.

-- حالات ادعاء جديدة (مع الحفاظ على الحالات القديمة)
ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_claim_status_check;
ALTER TABLE claims
  ADD CONSTRAINT claims_claim_status_check CHECK (claim_status IN (
    'SUPPORTED','PARTIALLY_SUPPORTED','CONTRADICTED','CONFLICTING_EVIDENCE','OUTDATED','UNVERIFIED','NOT_APPLICABLE','NOT_CHECKED'
  ));

-- ملخص البحث على مستوى الفحص
ALTER TABLE checks ADD COLUMN IF NOT EXISTS research_summary JSONB;

-- بيانات إضافية لكل مصدر: التصنيف، طريقة الجلب، المزود، الصلة، الجودة، قرار الإدراج وسببه
ALTER TABLE sources ADD COLUMN IF NOT EXISTS domain TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS final_url TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS source_type TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS fetch_mode TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS discovery_query TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS relevance_score DOUBLE PRECISION;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS relevance_reason TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS quality_score DOUBLE PRECISION;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS quality_reasons JSONB;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS included BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS exclusion_reason TEXT;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS used_as_evidence BOOLEAN NOT NULL DEFAULT FALSE;

-- تفاصيل إضافية لكل علاقة دليل
ALTER TABLE claim_evidence ADD COLUMN IF NOT EXISTS support_excerpt TEXT;
ALTER TABLE claim_evidence ADD COLUMN IF NOT EXISTS match_strength TEXT;

-- سجل استعلامات البحث المنفذة
CREATE TABLE IF NOT EXISTS search_queries (
  id          TEXT PRIMARY KEY,
  check_id    TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  query       TEXT NOT NULL,
  purpose     TEXT,
  claim_ids   JSONB,
  round       INTEGER NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_queries_check ON search_queries(check_id, round);

-- نتائج البحث التي أعادها كل مزود (بما فيها المكرر والمستبعد وسببه)
CREATE TABLE IF NOT EXISTS search_results (
  id               TEXT PRIMARY KEY,
  check_id         TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  query_id         TEXT REFERENCES search_queries(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  title            TEXT,
  url              TEXT NOT NULL,
  snippet          TEXT,
  domain           TEXT,
  duplicate        BOOLEAN NOT NULL DEFAULT FALSE,
  relevant         BOOLEAN,
  relevance_score  DOUBLE PRECISION,
  exclusion_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_results_check ON search_results(check_id);
CREATE INDEX IF NOT EXISTS idx_search_results_query ON search_results(query_id);

-- RLS للجداول الجديدة (الوصول الحقيقي عبر الـBackend فقط)
ALTER TABLE search_queries ENABLE ROW LEVEL SECURITY;
ALTER TABLE search_results ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE search_queries, search_results FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE search_queries, search_results FROM authenticated';
  END IF;
END $$;
