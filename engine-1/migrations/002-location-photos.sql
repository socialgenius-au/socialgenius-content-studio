CREATE TABLE IF NOT EXISTS location_photos (
    location_id TEXT PRIMARY KEY REFERENCES locations(id),
    photo BYTEA NOT NULL
)
