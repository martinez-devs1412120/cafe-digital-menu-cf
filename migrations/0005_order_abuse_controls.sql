-- Pseudonymous, short-window rate limits for public order submissions.
CREATE TABLE IF NOT EXISTS order_submission_limits (
  client_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  last_seen INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_submission_limits_last_seen
  ON order_submission_limits(last_seen);
