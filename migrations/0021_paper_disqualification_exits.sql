CREATE TABLE IF NOT EXISTS paper_disqualification_exits (
  trader_address TEXT NOT NULL,
  token_mint TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('retry','completed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at INTEGER NOT NULL DEFAULT 0 CHECK (next_attempt_at >= 0),
  reason TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(trader_address,token_mint,quote_mint)
);
CREATE INDEX IF NOT EXISTS idx_paper_disqualification_exit_retry
  ON paper_disqualification_exits(status,next_attempt_at,updated_at);
