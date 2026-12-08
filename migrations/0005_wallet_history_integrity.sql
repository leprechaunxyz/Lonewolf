CREATE TABLE IF NOT EXISTS wallet_history_integrity (
  wallet_address TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('complete','incomplete')),
  reason TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
