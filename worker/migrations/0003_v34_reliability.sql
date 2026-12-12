-- Additive migration v3.4: Reliability & Privacy (R1, R3, R5)
-- Zero destructive operations: all existing users, entries, wishes, and media_blobs remain untouched.
-- Legacy entries with is_public_review=1 are NOT auto-migrated into public_contributions (paused for user review per PRD §11.2).

-- 1. Entry versioning, monotonic change sequence, and 30-day soft trash
ALTER TABLE entries ADD COLUMN server_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE entries ADD COLUMN change_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entries ADD COLUMN trashed_at INTEGER;
ALTER TABLE entries ADD COLUMN purge_after INTEGER;

CREATE INDEX IF NOT EXISTS idx_entries_change_seq ON entries(user_id, change_seq);
CREATE INDEX IF NOT EXISTS idx_entries_trashed ON entries(user_id, trashed_at, purge_after);

-- 2. Wish versioning, monotonic change sequence, and 30-day soft trash
ALTER TABLE wishes ADD COLUMN server_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE wishes ADD COLUMN change_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wishes ADD COLUMN trashed_at INTEGER;
ALTER TABLE wishes ADD COLUMN purge_after INTEGER;

CREATE INDEX IF NOT EXISTS idx_wishes_change_seq ON wishes(user_id, change_seq);
CREATE INDEX IF NOT EXISTS idx_wishes_trashed ON wishes(user_id, trashed_at, purge_after);

-- 3. Private vs Public media access control (R1)
ALTER TABLE media_blobs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';
ALTER TABLE media_blobs ADD COLUMN source_entry_id TEXT;
ALTER TABLE media_blobs ADD COLUMN revoked_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_media_owner_vis ON media_blobs(user_id, visibility, revoked_at);

-- 4. Independent public review snapshots (R1: strictly separated from private entries)
CREATE TABLE IF NOT EXISTS public_contributions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  poi_id TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  noodle_name TEXT NOT NULL,
  category TEXT NOT NULL,
  overall_score REAL NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('score_only', 'short_review')),
  short_comment TEXT NOT NULL DEFAULT '',
  public_photo_id TEXT,
  public_photo_url TEXT,
  author_label TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  published_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revoked_at INTEGER,
  UNIQUE(user_id, entry_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pub_contrib_poi ON public_contributions(poi_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_pub_contrib_shop ON public_contributions(shop_name, revoked_at);
CREATE INDEX IF NOT EXISTS idx_pub_contrib_user ON public_contributions(user_id, revoked_at);

-- 5. Per-user monotonic sync sequence counter & idempotent applied operations log (R3)
CREATE TABLE IF NOT EXISTS sync_counters (
  user_id TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sync_applied_ops (
  user_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  result_version INTEGER NOT NULL,
  change_seq INTEGER NOT NULL,
  applied_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, op_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Initialize change_seq for existing pre-v3.4 rows so Sync v2 initial cursor=0 pulls them cleanly
UPDATE entries SET change_seq = 1 WHERE change_seq = 0;
UPDATE wishes SET change_seq = 1 WHERE change_seq = 0;
INSERT OR IGNORE INTO sync_counters (user_id, last_seq)
SELECT id, 1 FROM users;
