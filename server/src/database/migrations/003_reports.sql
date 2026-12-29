-- 003: مشاركة التقارير وبلاغات المستخدمين

CREATE TABLE IF NOT EXISTS reports (
  id               TEXT PRIMARY KEY,
  check_id         TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  share_token_hash TEXT UNIQUE,
  expires_at       TIMESTAMPTZ,
  revoked          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_check ON reports(check_id);

CREATE TABLE IF NOT EXISTS user_reports (
  id          TEXT PRIMARY KEY,
  check_id    TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL,
  details     TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  admin_note  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_reports_status ON user_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_reports_check ON user_reports(check_id);
