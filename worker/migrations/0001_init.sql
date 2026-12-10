-- MenNote (麺と私 · 吃面手账) D1 Schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  noodle_name TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  is_homemade INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL,
  overall_score REAL NOT NULL,
  sub_scores_json TEXT,
  revisit TEXT NOT NULL DEFAULT 'must',
  stamp TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  price REAL,
  eaten_at TEXT NOT NULL,
  weather TEXT,
  companion TEXT,
  note TEXT NOT NULL DEFAULT '',
  photos_json TEXT NOT NULL DEFAULT '[]',
  use_film_filter INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_entries_sync ON entries(user_id, updated_at);

CREATE TABLE IF NOT EXISTS wishes (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  recommended_noodle TEXT NOT NULL,
  area TEXT,
  source TEXT,
  memo TEXT,
  visited INTEGER NOT NULL DEFAULT 0,
  linked_entry_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wishes_sync ON wishes(user_id, updated_at);

-- Seamless fallback photo storage when R2 bucket is not bound
CREATE TABLE IF NOT EXISTS media_blobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  data BLOB NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
