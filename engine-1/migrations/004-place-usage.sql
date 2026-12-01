CREATE TABLE IF NOT EXISTS place_usage (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    location_id TEXT,
    operation TEXT NOT NULL,
    status TEXT NOT NULL,
    at TEXT NOT NULL,
    elapsed_ms INTEGER NOT NULL
)
