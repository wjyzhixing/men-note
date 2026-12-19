-- v4.1.0 F9: Illustrated Home Cover (pure additive migration)
-- Keeps generated illustration separate from user's original photos[] array.
ALTER TABLE entries ADD COLUMN cover_art TEXT;
ALTER TABLE entries ADD COLUMN cover_art_source TEXT;
ALTER TABLE entries ADD COLUMN cover_mode TEXT;
