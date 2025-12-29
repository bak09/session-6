ALTER TABLE file_metadata
    ADD COLUMN IF NOT EXISTS category_id UUID;

ALTER TABLE file_metadata
    ADD CONSTRAINT fk_file_metadata_category
        FOREIGN KEY (category_id)
            REFERENCES categories (id)
            ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_file_metadata_category_id
    ON file_metadata (category_id);

