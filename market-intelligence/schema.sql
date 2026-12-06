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

CREATE TABLE IF NOT EXISTS research_imports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fingerprint text NOT NULL,
  owner text REFERENCES staff(email),
  filename text NOT NULL,
  original bytea NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS research_imports_actor ON research_imports (fingerprint,coalesce(owner,''));
CREATE TABLE IF NOT EXISTS intelligence_templates (
  key text PRIMARY KEY,
  title text NOT NULL,
  sections text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS intelligence_reports (
  id uuid PRIMARY KEY,
  owner text REFERENCES staff(email),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'saved',
  created_at timestamptz NOT NULL DEFAULT now(),
  modified_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS intelligence_versions (
  report_id uuid REFERENCES intelligence_reports(id),
  version integer NOT NULL,
  actor text REFERENCES staff(email),
  action text NOT NULL,
  configuration jsonb NOT NULL,
  document jsonb NOT NULL,
  evidence jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(report_id,version)
);
CREATE TABLE IF NOT EXISTS intelligence_grants (
  report_id uuid REFERENCES intelligence_reports(id),
  email text REFERENCES staff(email),
  version integer NOT NULL,
  PRIMARY KEY(report_id,email),
  FOREIGN KEY(report_id,version) REFERENCES intelligence_versions(report_id,version)
);
CREATE TABLE IF NOT EXISTS intelligence_exports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id uuid NOT NULL,
  version integer NOT NULL,
  actor text NOT NULL REFERENCES staff(email),
  format text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(report_id,version) REFERENCES intelligence_versions(report_id,version)
);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS report_role text NOT NULL DEFAULT 'creator';

ALTER TABLE observations DROP CONSTRAINT IF EXISTS observations_kind_check;
ALTER TABLE observations ADD CONSTRAINT observations_kind_check CHECK
  (kind IN ('historical','prototype','forecast','commercial','trends','menu','competitor','geographic','sales','support'));

CREATE OR REPLACE VIEW classified_forecast_metrics AS
SELECT id AS observation_id,
  CASE WHEN payload->'forecast'->>'Estimated Impressions' ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (payload->'forecast'->>'Estimated Impressions')::numeric END AS impressions,
  CASE WHEN payload->'forecast'->>'Estimated Clicks' ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (payload->'forecast'->>'Estimated Clicks')::numeric END AS clicks,
  CASE WHEN payload->'forecast'->>'Estimated Cost' ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (payload->'forecast'->>'Estimated Cost')::numeric END AS estimated_cost,
  CASE WHEN payload->'forecast'->>'Estimated Average CPC' ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (payload->'forecast'->>'Estimated Average CPC')::numeric END AS estimated_cpc,
  nullif(payload->'forecast'->>'Account Currency','') AS currency,
  coalesce(nullif(payload->>'reportedPeriod',''),period) AS forecast_period,
  coalesce(nullif(payload->'forecast'->>'Location',''),nullif(payload->>'geo','Unspecified')) AS geographic_scope
FROM observations WHERE kind='forecast';

CREATE TABLE IF NOT EXISTS positioning_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  path text[] NOT NULL REFERENCES taxonomy(path),
  kind text NOT NULL,
  subject text NOT NULL,
  source text NOT NULL,
  source_ref text NOT NULL,
  source_policy text NOT NULL,
  rights_note text NOT NULL,
  observed_on date NOT NULL,
  expires_on date,
  geography text,
  geography_type text,
  visibility text NOT NULL CHECK (visibility IN ('team','private')),
  state text NOT NULL CHECK (state IN ('staff observation','verified source-backed','client-confirmed','research hypothesis','conflicting evidence')),
  details jsonb NOT NULL,
  fingerprint text NOT NULL,
  researcher text REFERENCES staff(email),
  verified_by text REFERENCES staff(email),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visibility,fingerprint,researcher)
);
CREATE INDEX IF NOT EXISTS positioning_evidence_topic ON positioning_evidence(path,kind,observed_on DESC);
CREATE TABLE IF NOT EXISTS positioning_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text REFERENCES staff(email),
  path text[] NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS positioning_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  path text[] NOT NULL REFERENCES taxonomy(path),
  stage text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in progress','awaiting verification','complete','not applicable')),
  evidence_id bigint REFERENCES positioning_evidence(id),
  reason text,
  assignee text REFERENCES staff(email),
  updated_by text REFERENCES staff(email),
  updated_at timestamptz NOT NULL DEFAULT now(),
  due_on date,
  UNIQUE(path,stage,title)
);
CREATE TABLE IF NOT EXISTS positioning_resume (
  email text PRIMARY KEY REFERENCES staff(email),
  task_id bigint NOT NULL REFERENCES positioning_tasks(id)
);
CREATE TABLE IF NOT EXISTS positioning_product_identity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  canonical_name text NOT NULL,
  canonical_key text NOT NULL UNIQUE,
  aliases text[] NOT NULL DEFAULT '{}',
  attributes text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS positioning_product_links (
  path text[] PRIMARY KEY REFERENCES taxonomy(path),
  product_id bigint NOT NULL REFERENCES positioning_product_identity(id)
);
CREATE TABLE IF NOT EXISTS positioning_strategy (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner text NOT NULL REFERENCES staff(email),
  path text[] NOT NULL REFERENCES taxonomy(path),
  title text NOT NULL,
  assessment jsonb NOT NULL,
  evidence_ids bigint[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
