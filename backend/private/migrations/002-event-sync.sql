-- Add team member roster JSON and display access code for organizer CSV export
ALTER TABLE teams ADD COLUMN IF NOT EXISTS members_json MEDIUMTEXT NULL;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS access_code VARCHAR(64) NULL;
