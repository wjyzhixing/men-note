-- Additive migration v3.6: Quick Entry & Opt-In AI Vision Recognition (F4)
-- Zero destructive operations: all existing rows remain intact.

-- Additive entry fields for structured noodle origin/style and explicit rating/category tracking
ALTER TABLE entries ADD COLUMN noodle_origin TEXT;
ALTER TABLE entries ADD COLUMN noodle_style TEXT;
ALTER TABLE entries ADD COLUMN explicit_score INTEGER;
ALTER TABLE entries ADD COLUMN explicit_category INTEGER;
