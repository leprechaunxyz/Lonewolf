CREATE TABLE IF NOT EXISTS historical_portfolio_equity (
  wallet_address TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  requested_at INTEGER NOT NULL,
  checkpoint_at INTEGER NOT NULL,
  total_value_usd REAL NOT NULL,
  quote_price_usd REAL NOT NULL,
  equity_quote REAL NOT NULL,
  asset_count INTEGER NOT NULL,
  resolution TEXT NOT NULL CHECK (resolution IN ('1h')),
  provider TEXT NOT NULL CHECK (provider IN ('birdeye')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,quote_mint,checkpoint_at)
);
CREATE INDEX IF NOT EXISTS idx_historical_portfolio_equity_time ON historical_portfolio_equity(wallet_address,quote_mint,checkpoint_at DESC);
