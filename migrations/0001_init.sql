CREATE TABLE counters (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  creator     TEXT NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  pw_salt     TEXT NOT NULL,
  pw_hash     TEXT NOT NULL,
  edit_token  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE unlock_attempts (
  key         TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  failures    INTEGER NOT NULL
);
