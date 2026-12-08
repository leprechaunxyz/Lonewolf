-- Drawdown relative to a prior profit peak can exceed 100% when the
-- equity curve falls below zero. Preserve the true fraction so qualification
-- thresholds cannot mistake a 200% giveback for exactly 100%.
DROP TABLE IF EXISTS trader_base_quote_performance_new;

CREATE TABLE trader_base_quote_performance_new (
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
  max_drawdown_fraction REAL NOT NULL DEFAULT 0 CHECK (max_drawdown_fraction >= 0),
  consecutive_losses INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_losses >= 0),
  average_return_fraction REAL NOT NULL DEFAULT 0,
  valuation_complete INTEGER NOT NULL CHECK (valuation_complete IN (0,1)),
  unpriced_quote_mints_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,base_quote_mint)
);

INSERT INTO trader_base_quote_performance_new
SELECT wallet_address,base_quote_mint,window_start,window_end,completed_trades,wins,losses,win_rate,gross_pnl_quote,net_pnl_quote,fees_quote,profit_factor,max_drawdown_quote,max_drawdown_fraction,consecutive_losses,average_return_fraction,valuation_complete,unpriced_quote_mints_json,updated_at
FROM trader_base_quote_performance;

DROP TABLE trader_base_quote_performance;
ALTER TABLE trader_base_quote_performance_new RENAME TO trader_base_quote_performance;

CREATE INDEX IF NOT EXISTS idx_trader_base_quote_performance_window
ON trader_base_quote_performance(base_quote_mint,window_end DESC,valuation_complete);
