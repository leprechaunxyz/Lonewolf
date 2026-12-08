ALTER TABLE trade_ledger ADD COLUMN quote_mint TEXT;
CREATE INDEX IF NOT EXISTS idx_trade_ledger_source_position
  ON trade_ledger(trader_address,token_mint,quote_mint,slot,event_index);
CREATE TABLE IF NOT EXISTS paper_signal_attempts (
  event_id TEXT PRIMARY KEY REFERENCES ingestion_events(event_id),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('retry','filled','skipped')),
  reason TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_paper_signal_retry
  ON paper_signal_attempts(status,next_attempt_at);
