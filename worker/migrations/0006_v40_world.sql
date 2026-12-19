-- MenNote v4.0 pure-additive migration (F6 long-term taste preferences sync & F7 meetup voting)
-- Safe for existing production D1 data: creates new tables only, zero alterations to existing tables.

CREATE TABLE IF NOT EXISTS user_taste_prefs (
  user_id TEXT PRIMARY KEY,
  prefs_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meetup_events (
  id TEXT PRIMARY KEY,
  share_token TEXT NOT NULL UNIQUE,
  organizer_user_id TEXT NOT NULL,
  organizer_label TEXT NOT NULL DEFAULT '面友',
  title TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  meal_at INTEGER NOT NULL,
  budget_text TEXT NOT NULL DEFAULT '',
  candidates_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'voting',
  locked_at INTEGER,
  vote_deadline_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_candidate_id TEXT,
  decided_at INTEGER,
  revoked_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meetup_organizer ON meetup_events(organizer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetup_expires ON meetup_events(expires_at);

CREATE TABLE IF NOT EXISTS meetup_votes (
  event_id TEXT NOT NULL,
  voter_token_hash TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, voter_token_hash)
);

CREATE INDEX IF NOT EXISTS idx_meetup_votes_event ON meetup_votes(event_id, candidate_id);
