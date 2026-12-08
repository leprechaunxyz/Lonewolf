CREATE TABLE IF NOT EXISTS wallet_discovery_evidence (
  wallet_address TEXT NOT NULL,
  program_id TEXT NOT NULL,
  signature TEXT NOT NULL,
  block_time INTEGER NOT NULL,
  token_mints_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,program_id,signature)
);
CREATE INDEX IF NOT EXISTS idx_wallet_discovery_evidence_wallet_time
  ON wallet_discovery_evidence(wallet_address,block_time DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_discovery_evidence_program_time
  ON wallet_discovery_evidence(program_id,block_time DESC);

CREATE TABLE IF NOT EXISTS wallet_discovery_state (
  program_id TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  window_end INTEGER NOT NULL,
  pagination_token TEXT,
  pages_scanned INTEGER NOT NULL DEFAULT 0,
  scanned_transactions INTEGER NOT NULL DEFAULT 0,
  matched_transactions INTEGER NOT NULL DEFAULT 0,
  credits_charged INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
