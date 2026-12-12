-- Additive migration v3.5: My Noodle Footprint (F1), Smart Wish List (F2), Shop Revisit Archive (F3)
-- Zero destructive operations: all existing rows remain intact.

-- 1. Entry additive metadata (private next_order_reminder is NEVER exposed in public_contributions)
ALTER TABLE entries ADD COLUMN shop_city TEXT;
ALTER TABLE entries ADD COLUMN eaten_time TEXT;
ALTER TABLE entries ADD COLUMN portion_size TEXT;
ALTER TABLE entries ADD COLUMN next_order_reminder TEXT;
ALTER TABLE entries ADD COLUMN reminder_scope TEXT;
ALTER TABLE entries ADD COLUMN custom_shop_key TEXT;

-- 2. Wish additive metadata & check-in lifecycle tracking
ALTER TABLE wishes ADD COLUMN city TEXT;
ALTER TABLE wishes ADD COLUMN recommend_reason TEXT;
ALTER TABLE wishes ADD COLUMN ref_cost REAL;
ALTER TABLE wishes ADD COLUMN ref_open_time TEXT;
ALTER TABLE wishes ADD COLUMN info_updated_at INTEGER;
ALTER TABLE wishes ADD COLUMN completion_type TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE wishes ADD COLUMN link_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE wishes ADD COLUMN actual_noodle_name TEXT;

-- Backfill completion_type & link_status for existing visited wishes cleanly
UPDATE wishes
SET
  completion_type = CASE
    WHEN visited = 1 AND linked_entry_id IS NOT NULL AND linked_entry_id != '' THEN 'checkin'
    WHEN visited = 1 THEN 'manual'
    ELSE 'pending'
  END,
  link_status = CASE
    WHEN visited = 1 AND linked_entry_id IS NOT NULL AND linked_entry_id != '' THEN 'linked'
    ELSE 'none'
  END
WHERE completion_type = 'pending' AND visited = 1;
