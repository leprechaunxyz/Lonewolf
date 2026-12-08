CREATE TABLE IF NOT EXISTS trader_risk_state (
  wallet_address TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  current_net_pnl_quote REAL NOT NULL DEFAULT 0,
  profit_high_water_mark_quote REAL NOT NULL DEFAULT 0 CHECK (profit_high_water_mark_quote >= 0),
  consecutive_losses INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_losses >= 0),
  history_complete INTEGER NOT NULL DEFAULT 0 CHECK (history_complete IN (0,1)),
  disqualified INTEGER NOT NULL DEFAULT 0 CHECK (disqualified IN (0,1)),
  disqualification_reasons TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,quote_mint)
);
CREATE INDEX IF NOT EXISTS idx_trader_risk_state_disqualified
  ON trader_risk_state(disqualified,history_complete);
