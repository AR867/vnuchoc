-- Vinni AI 2.0: the person's own assistant data (settings, personal memory kept with consent, favourite answers,
-- notes, reminders, lesson progress, document texts saved on request). One JSON document per person, readable only by
-- its owner through the application; encrypted at rest by the application when AI_DATA_KEY is set.
-- It is removed together with the account (ON DELETE CASCADE).
CREATE TABLE {{schema}}.ai_profiles (
  user_id     text PRIMARY KEY REFERENCES {{schema}}.users (id) ON DELETE CASCADE,
  data        jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at  bigint NOT NULL
);

REVOKE ALL ON {{schema}}.ai_profiles FROM PUBLIC;
ALTER TABLE {{schema}}.ai_profiles ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON %I.ai_profiles FROM %I', '{{schema_raw}}', r);
    END IF;
  END LOOP;
END
$$;
