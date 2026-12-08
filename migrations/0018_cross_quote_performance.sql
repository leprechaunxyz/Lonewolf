CREATE TABLE IF NOT EXISTS trader_base_quote_performance (
  wallet_address TEXT NOT NULL,
  base_quote_mint TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  window_end INTEGER NOT NULL,
  completed_trades INTEGER NOT NULL DEFAULT 0 CHECK (completed_trades >= 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  win_rate REAL NOT NULL DEFAULT 0 CHECK (win_rate >= 0 AND win_rate <= 1),
  gross_pnl_quote REAL NOT NULL DEFAULT 0,
  net_pnl_quote REAL NOT NULL DEFAULT 0,
  fees_quote REAL NOT NULL DEFAULT 0 CHECK (fees_quote >= 0),
  profit_factor REAL,
  max_drawdown_quote REAL NOT NULL DEFAULT 0 CHECK (max_drawdown_quote >= 0),
  max_drawdown_fraction REAL NOT NULL DEFAULT 0 CHECK (max_drawdown_fraction >= 0 AND max_drawdown_fraction <= 1),
  consecutive_losses INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_losses >= 0),
  average_return_fraction REAL NOT NULL DEFAULT 0,
  valuation_complete INTEGER NOT NULL CHECK (valuation_complete IN (0,1)),
  unpriced_quote_mints_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,base_quote_mint)
);
CREATE INDEX IF NOT EXISTS idx_trader_base_quote_performance_window
  ON trader_base_quote_performance(base_quote_mint,window_end DESC,valuation_complete);
CREATE TABLE IF NOT EXISTS trader_base_quote_risk_state (
  wallet_address TEXT NOT NULL,
  base_quote_mint TEXT NOT NULL,
  current_net_pnl_quote REAL NOT NULL DEFAULT 0,
  profit_high_water_mark_quote REAL NOT NULL DEFAULT 0 CHECK (profit_high_water_mark_quote >= 0),
  consecutive_losses INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_losses >= 0),
  history_complete INTEGER NOT NULL CHECK (history_complete IN (0,1)),
  disqualified INTEGER NOT NULL CHECK (disqualified IN (0,1)),
  disqualification_reasons TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,base_quote_mint)
);
CREATE INDEX IF NOT EXISTS idx_trader_base_quote_risk_complete
  ON trader_base_quote_risk_state(base_quote_mint,history_complete,disqualified);
