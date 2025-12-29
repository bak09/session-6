ALTER TABLE file_metadata
    ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_file_metadata_owner_id
    ON file_metadata (owner_id);

