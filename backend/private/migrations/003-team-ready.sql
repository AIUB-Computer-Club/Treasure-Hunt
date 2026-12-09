-- Add pre-kickoff team ready-check timestamp
ALTER TABLE teams ADD COLUMN IF NOT EXISTS ready_at BIGINT NULL;
