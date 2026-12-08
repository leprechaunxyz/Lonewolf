CREATE TABLE IF NOT EXISTS paper_runtime_baseline (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id=1),
  quote_mint TEXT NOT NULL,
  initial_capital_quote REAL NOT NULL CHECK (initial_capital_quote > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
