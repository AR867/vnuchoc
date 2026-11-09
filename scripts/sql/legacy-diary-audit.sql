-- Только счётчики (без идентификаторов и без содержимого дневников). Только чтение.
-- Подставьте имя схемы вместо {{schema}} (по умолчанию vnuchok).
-- «Старая копия» — запись дневника, сделанная до серверно подтверждённого согласия:
--   * у владельца нет записи о согласии, либо
--   * копия записана раньше момента согласия (согласие даёт право хранить только то, что записано после него).
SELECT
  count(*)                                                                  AS legacy_copies,
  count(*) FILTER (WHERE u.profile->'healthDiaryConsent' IS NULL)           AS without_any_consent,
  count(*) FILTER (WHERE u.profile->'healthDiaryConsent' IS NOT NULL)       AS written_before_consent,
  min(d.updated_at)                                                         AS oldest_ms,
  max(d.updated_at)                                                         AS newest_ms
FROM {{schema}}.health_diaries d
JOIN {{schema}}.users u ON u.id = d.user_id
WHERE u.profile->'healthDiaryConsent' IS NULL
   OR d.updated_at < (u.profile->'healthDiaryConsent'->>'at')::bigint;
