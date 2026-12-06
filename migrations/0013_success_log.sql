-- VIDNEX Migration 0013 : Journal des téléchargements réussis (success_log)
-- Strictement sans IP ni URL. Conservation 30 jours (même purge que request_log).

CREATE TABLE IF NOT EXISTS success_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  platform TEXT NOT NULL,
  content_kind TEXT,
  engine_fn TEXT,
  engine_stage TEXT,
  duration_ms INTEGER NOT NULL,
  country TEXT
);

CREATE INDEX IF NOT EXISTS idx_success_log_ts ON success_log(ts DESC);
CREATE INDEX IF NOT EXISTS idx_success_log_platform_ts ON success_log(platform, ts DESC);
