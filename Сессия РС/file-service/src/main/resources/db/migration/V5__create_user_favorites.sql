CREATE TABLE IF NOT EXISTS user_favorites (
    user_id VARCHAR(64) NOT NULL,
    file_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_user_favorites PRIMARY KEY (user_id, file_id),
    CONSTRAINT fk_user_favorites_file FOREIGN KEY (file_id) REFERENCES file_metadata (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_favorites_user_id
    ON user_favorites (user_id);

