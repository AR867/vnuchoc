-- «Внучок» — initial PostgreSQL schema.
-- {{schema}} is replaced by the validated schema name (default: vnuchok).
-- Timestamps are milliseconds since the Unix epoch (bigint), as in the JSON format.

CREATE TABLE {{schema}}.users (
  id                               text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  username                         text NOT NULL CHECK (char_length(username) BETWEEN 1 AND 200),
  username_normalized              text NOT NULL CHECK (char_length(username_normalized) BETWEEN 1 AND 200),
  password_hash                    text NOT NULL CHECK (password_hash ~ '^[0-9a-f]{128}$'),
  salt                             text NOT NULL CHECK (char_length(salt) BETWEEN 1 AND 256),
  created_at                       bigint NOT NULL,
  two_factor_enabled               boolean,
  two_factor_secret                text CHECK (two_factor_secret IS NULL OR char_length(two_factor_secret) BETWEEN 1 AND 256),
  two_factor_pending_secret        text CHECK (two_factor_pending_secret IS NULL OR char_length(two_factor_pending_secret) BETWEEN 1 AND 256),
  two_factor_backup_codes          jsonb CHECK (two_factor_backup_codes IS NULL OR jsonb_typeof(two_factor_backup_codes) = 'array'),
  two_factor_pending_backup_codes  jsonb CHECK (two_factor_pending_backup_codes IS NULL OR jsonb_typeof(two_factor_pending_backup_codes) = 'array'),
  is_admin                         boolean,
  admin_granted_at                 bigint,
  recovered_at                     bigint,
  recovery_method                  text CHECK (recovery_method IS NULL OR recovery_method IN ('sealed_token', 'legacy_reregistration')),
  profile                          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object'),
  row_updated_at                   timestamptz NOT NULL DEFAULT now()
);
-- One account per normalised name (case, spaces and ё/е insensitive).
CREATE UNIQUE INDEX users_username_normalized_key ON {{schema}}.users (username_normalized);

CREATE TABLE {{schema}}.sessions (
  token_hash  text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id     text NOT NULL REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  expires_at  bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON {{schema}}.sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON {{schema}}.sessions (expires_at);

CREATE TABLE {{schema}}.auth_challenges (
  token_hash  text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id     text NOT NULL REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  remember    boolean NOT NULL DEFAULT false,
  expires_at  bigint NOT NULL,
  failures    integer NOT NULL DEFAULT 0 CHECK (failures >= 0)
);
CREATE INDEX auth_challenges_expires_at_idx ON {{schema}}.auth_challenges (expires_at);

CREATE TABLE {{schema}}.conversations (
  user_id     text NOT NULL REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  id          text NOT NULL CHECK (char_length(id) BETWEEN 1 AND 200),
  title       text NOT NULL,
  messages    jsonb NOT NULL CHECK (jsonb_typeof(messages) = 'array'),
  updated_at  bigint NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX conversations_user_updated_idx ON {{schema}}.conversations (user_id, updated_at DESC);

CREATE TABLE {{schema}}.family_links (
  id               text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  invite_code      text NOT NULL CHECK (char_length(invite_code) BETWEEN 4 AND 64),
  primary_user_id  text NOT NULL REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  primary_username text NOT NULL,
  helper_user_id   text REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  helper_username  text,
  helper_role      text CHECK (helper_role IS NULL OR helper_role IN ('helper', 'coordinator')),
  status           text NOT NULL CHECK (status IN ('pending', 'active', 'revoked')),
  permissions      jsonb NOT NULL CHECK (jsonb_typeof(permissions) = 'object'),
  shared_items     jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(shared_items) = 'array'),
  created_at       bigint NOT NULL,
  updated_at       bigint NOT NULL,
  CONSTRAINT family_links_active_has_helper CHECK (status <> 'active' OR helper_user_id IS NOT NULL),
  CONSTRAINT family_links_no_self_link CHECK (helper_user_id IS NULL OR helper_user_id <> primary_user_id)
);
-- A pending invite code identifies exactly one invitation.
CREATE UNIQUE INDEX family_links_pending_code_key ON {{schema}}.family_links (upper(invite_code)) WHERE status = 'pending';
CREATE INDEX family_links_primary_idx ON {{schema}}.family_links (primary_user_id);
CREATE INDEX family_links_helper_idx ON {{schema}}.family_links (helper_user_id);

CREATE TABLE {{schema}}.video_rooms (
  id               text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  room_code        text NOT NULL,
  title            text NOT NULL,
  host_username    text NOT NULL,
  host_user_id     text REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  jitsi_room_name  text NOT NULL,
  jitsi_url        text NOT NULL CHECK (jitsi_url ~ '^https://'),
  created_at       bigint NOT NULL
);
CREATE INDEX video_rooms_host_created_idx ON {{schema}}.video_rooms (host_user_id, created_at DESC);

CREATE TABLE {{schema}}.suggestions (
  id                   text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  category             text NOT NULL,
  title                text NOT NULL,
  description          text NOT NULL,
  rating               smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  author_name          text NOT NULL,
  user_id              text REFERENCES {{schema}}.users (id) ON DELETE SET NULL,
  owner_client_token   text,
  screenshot_data_url  text,
  is_private_ticket    boolean,
  status               text NOT NULL,
  admin_note           text,
  created_at           bigint NOT NULL,
  updated_at           bigint,
  extra                jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extra) = 'object')
);
CREATE INDEX suggestions_created_idx ON {{schema}}.suggestions (created_at DESC);
CREATE INDEX suggestions_user_idx ON {{schema}}.suggestions (user_id);
CREATE INDEX suggestions_owner_token_idx ON {{schema}}.suggestions (owner_client_token);

CREATE TABLE {{schema}}.feedback (
  id            text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  target_type   text NOT NULL CHECK (target_type IN ('instruction', 'scenario', 'general')),
  target_id     text NOT NULL,
  target_title  text,
  helpful       boolean,
  category      text CHECK (category IS NULL OR category IN ('helpful', 'error_report', 'new_topic')),
  comment       text,
  created_at    bigint NOT NULL
);

CREATE TABLE {{schema}}.account_tombstones (
  id_hash     text PRIMARY KEY CHECK (id_hash ~ '^[0-9a-f]{64}$'),
  deleted_at  bigint NOT NULL
);

-- Health diary: stored only when the person explicitly turns on «save in my account».
CREATE TABLE {{schema}}.health_diaries (
  user_id     text PRIMARY KEY REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  data        jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at  bigint NOT NULL
);

-- JSON → PostgreSQL migration bookkeeping.
CREATE TABLE {{schema}}.migration_runs (
  id                  bigserial PRIMARY KEY,
  started_at          timestamptz NOT NULL DEFAULT now(),
  finished_at         timestamptz,
  source_fingerprint  text NOT NULL,
  dry_run             boolean NOT NULL,
  report              jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Records that could not be migrated safely (corrupt, duplicate, orphaned, conflicting).
-- They are kept verbatim for manual review; the source JSON files are never modified.
CREATE TABLE {{schema}}.migration_quarantine (
  id               bigserial PRIMARY KEY,
  run_id           bigint REFERENCES {{schema}}.migration_runs (id) ON DELETE SET NULL,
  source_file      text NOT NULL,
  record_hash      text NOT NULL CHECK (record_hash ~ '^[0-9a-f]{64}$'),
  reason           text NOT NULL,
  raw              jsonb,
  detected_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_file, record_hash, reason)
);

-- ---------------------------------------------------------------------------
-- Access control.
-- Only the application role (owner of these tables) may read or write.
-- On Supabase the Data API roles (anon, authenticated) must never see this data:
-- revoke everything and enable Row Level Security without policies (deny all).
-- ---------------------------------------------------------------------------
REVOKE ALL ON SCHEMA {{schema}} FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA {{schema}} FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA {{schema}} FROM PUBLIC;

ALTER TABLE {{schema}}.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.auth_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.family_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.video_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.account_tombstones ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.health_diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.migration_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE {{schema}}.migration_quarantine ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', '{{schema_raw}}', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', '{{schema_raw}}', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', '{{schema_raw}}', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', '{{schema_raw}}', r);
    END IF;
  END LOOP;
END
$$;
