CREATE TABLE IF NOT EXISTS trader_quote_performance (
  wallet_address TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  window_end INTEGER NOT NULL,
  completed_trades INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  losses INTEGER NOT NULL,
  win_rate REAL NOT NULL,
  gross_pnl_quote REAL NOT NULL,
  net_pnl_quote REAL NOT NULL,
  fees_quote REAL NOT NULL,
  profit_factor REAL,
  max_drawdown_quote REAL NOT NULL,
  max_drawdown_fraction REAL NOT NULL,
  consecutive_losses INTEGER NOT NULL,
  average_return_fraction REAL NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address, quote_mint, window_start)
);
CREATE INDEX IF NOT EXISTS idx_trader_quote_performance_window ON trader_quote_performance(window_end DESC, net_pnl_quote DESC);
