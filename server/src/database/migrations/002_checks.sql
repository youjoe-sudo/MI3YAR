-- 002: عمليات الفحص والادعاءات والمصادر والأدلة

CREATE TABLE IF NOT EXISTS checks (
  id               TEXT PRIMARY KEY,
  user_id          TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  is_demo          BOOLEAN NOT NULL DEFAULT FALSE,
  input_text       TEXT NOT NULL,
  input_url        TEXT,
  opportunity_type TEXT NOT NULL DEFAULT 'other'
                   CHECK (opportunity_type IN ('scholarship','training','competition','job','initiative','other')),
  status           TEXT NOT NULL
                   CHECK (status IN ('SUPPORTED','CONFLICT_FOUND','INSUFFICIENT_EVIDENCE','MIXED','CHECK_FAILED')),
  summary          TEXT NOT NULL,
  report_json      JSONB NOT NULL,
  mode             TEXT NOT NULL DEFAULT 'limited' CHECK (mode IN ('live','limited','demo')),
  engine_version   TEXT NOT NULL,
  human_review_note TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_checks_user_created ON checks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_checks_created ON checks(created_at DESC);

CREATE TABLE IF NOT EXISTS claims (
  id               TEXT PRIMARY KEY,
  check_id         TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  claim_text       TEXT NOT NULL,
  claim_type       TEXT NOT NULL,
  claim_status     TEXT NOT NULL CHECK (claim_status IN ('SUPPORTED','CONTRADICTED','UNVERIFIED','NOT_CHECKED')),
  original_excerpt TEXT,
  explanation      TEXT
);

CREATE INDEX IF NOT EXISTS idx_claims_check ON claims(check_id);

CREATE TABLE IF NOT EXISTS sources (
  id           TEXT PRIMARY KEY,
  check_id     TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  url          TEXT NOT NULL,
  publisher    TEXT,
  source_tier  TEXT NOT NULL CHECK (source_tier IN ('A','B','C','D')),
  published_at TIMESTAMPTZ,
  fetched_at   TIMESTAMPTZ NOT NULL,
  excerpt      TEXT,
  content_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_sources_check ON sources(check_id);

CREATE TABLE IF NOT EXISTS claim_evidence (
  id        TEXT PRIMARY KEY,
  claim_id  TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  relation  TEXT NOT NULL CHECK (relation IN ('supports','contradicts','context')),
  reason    TEXT
);

CREATE INDEX IF NOT EXISTS idx_evidence_claim ON claim_evidence(claim_id);
CREATE INDEX IF NOT EXISTS idx_evidence_source ON claim_evidence(source_id);
