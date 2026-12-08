CREATE TABLE IF NOT EXISTS position_integrity (
  wallet_address TEXT NOT NULL,
  token_mint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('complete','incomplete')),
  reason TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address, token_mint)
);
CREATE INDEX IF NOT EXISTS idx_position_integrity_status ON position_integrity(status, updated_at DESC);
