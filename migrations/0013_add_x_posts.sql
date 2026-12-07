-- 0013_add_x_posts.sql
-- Purely additive outbox & idempotency log for automated X (Twitter) posts.
-- Zero mutations to existing tables, rows, indexes, or triggers.

CREATE TABLE IF NOT EXISTS x_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN (
    'daily_drop',
    'first_ever',
    'daily_first_blood',
    'all_time_record',
    'canary_breach',
    'upcoming'
  )),
  curve_id TEXT,
  round INTEGER,
  submission_id INTEGER,
  status TEXT NOT NULL CHECK(status IN ('pending', 'posted', 'skipped', 'failed')),
  text TEXT NOT NULL,
  tweet_id TEXT,
  error_message TEXT,
  created_at_ms INTEGER NOT NULL,
  posted_at_ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_x_posts_created ON x_posts(created_at_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_x_posts_status ON x_posts(status, created_at_ms DESC);
