-- Additive migration v2.0: Tencent LBS place linking & anonymous community reviews
-- Zero destructive operations: all existing users, entries, wishes, and photos remain untouched.

ALTER TABLE entries ADD COLUMN poi_id TEXT;
ALTER TABLE entries ADD COLUMN shop_address TEXT;
ALTER TABLE entries ADD COLUMN shop_lat REAL;
ALTER TABLE entries ADD COLUMN shop_lng REAL;
ALTER TABLE entries ADD COLUMN is_public_review INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_entries_poi
  ON entries(poi_id, is_public_review, deleted_at);

CREATE INDEX IF NOT EXISTS idx_entries_shop_public
  ON entries(shop_name, is_public_review, deleted_at);

ALTER TABLE wishes ADD COLUMN poi_id TEXT;
ALTER TABLE wishes ADD COLUMN address TEXT;
ALTER TABLE wishes ADD COLUMN tel TEXT;
ALTER TABLE wishes ADD COLUMN lat REAL;
ALTER TABLE wishes ADD COLUMN lng REAL;
