CREATE TABLE IF NOT EXISTS paper_portfolio_state (
  quote_mint TEXT PRIMARY KEY,
  daily_date TEXT NOT NULL,
  daily_start_equity_quote REAL NOT NULL CHECK (daily_start_equity_quote >= 0),
  peak_equity_quote REAL NOT NULL CHECK (peak_equity_quote >= 0),
  last_equity_quote REAL NOT NULL CHECK (last_equity_quote >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
