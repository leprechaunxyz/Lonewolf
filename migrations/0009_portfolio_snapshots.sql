CREATE TABLE IF NOT EXISTS trader_portfolio_snapshots (
  wallet_address TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  snapshot_at INTEGER NOT NULL,
  equity_quote REAL NOT NULL,
  native_sol REAL NOT NULL,
  holdings_json TEXT NOT NULL,
  valuation_complete INTEGER NOT NULL CHECK (valuation_complete IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,quote_mint,snapshot_at)
);
CREATE INDEX IF NOT EXISTS idx_portfolio_snapshots_latest ON trader_portfolio_snapshots(wallet_address,quote_mint,snapshot_at DESC);
