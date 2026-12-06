CREATE SCHEMA IF NOT EXISTS market_intelligence;
SET search_path TO market_intelligence;

CREATE TABLE IF NOT EXISTS staff (
  email text PRIMARY KEY,
  password_hash text NOT NULL,
  admin boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  email text NOT NULL REFERENCES staff(email),
  expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS taxonomy (
  path text[] PRIMARY KEY CHECK (cardinality(path) BETWEEN 1 AND 4),
  label text NOT NULL
);
CREATE TABLE IF NOT EXISTS keywords (
  key text PRIMARY KEY,
  label text NOT NULL
);
CREATE TABLE IF NOT EXISTS keyword_scopes (
  path text[] NOT NULL REFERENCES taxonomy(path),
  keyword text NOT NULL REFERENCES keywords(key),
  PRIMARY KEY (path, keyword)
);
CREATE TABLE IF NOT EXISTS observations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('historical','prototype','forecast','commercial','trends')),
  keyword text REFERENCES keywords(key),
  geography text NOT NULL,
  period text NOT NULL,
  payload jsonb NOT NULL,
  fingerprint text NOT NULL UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  staff_email text REFERENCES staff(email)
);
CREATE INDEX IF NOT EXISTS observations_lookup ON observations (kind, geography, period, keyword, id DESC);

CREATE TABLE IF NOT EXISTS prospect_workspace (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0,
  records jsonb NOT NULL DEFAULT '[]',
  tasks jsonb NOT NULL DEFAULT '{}',
  updated_by text REFERENCES staff(email),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO prospect_workspace(singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS research_assignments (
  path text[] PRIMARY KEY REFERENCES taxonomy(path),
  email text NOT NULL REFERENCES staff(email)
);
CREATE INDEX IF NOT EXISTS research_assignments_email ON research_assignments(email);

CREATE TABLE IF NOT EXISTS prospect_workbooks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_name text NOT NULL,
  file_name text NOT NULL,
  fingerprint text NOT NULL,
  workbook bytea NOT NULL,
  imported_records integer NOT NULL DEFAULT 0,
  imported_tasks integer NOT NULL DEFAULT 0,
  uploaded_by text NOT NULL REFERENCES staff(email),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_name,fingerprint)
);
