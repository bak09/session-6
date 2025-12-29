CREATE TABLE IF NOT EXISTS file_metadata (
    id UUID PRIMARY KEY,
    filename VARCHAR(255),
    content_type VARCHAR(255),
    size BIGINT NOT NULL,
    status VARCHAR(255),
    created_at TIMESTAMPTZ,
    object_name VARCHAR(255)
);

