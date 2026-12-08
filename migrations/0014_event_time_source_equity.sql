CREATE TABLE IF NOT EXISTS historical_wallet_snapshot_meta (
  wallet_address TEXT NOT NULL,
  checkpoint_at INTEGER NOT NULL,
  total_value_usd REAL NOT NULL CHECK (total_value_usd >= 0),
  asset_count INTEGER NOT NULL CHECK (asset_count >= 0),
  holdings_complete INTEGER NOT NULL CHECK (holdings_complete IN (0,1)),
  provider TEXT NOT NULL CHECK (provider='birdeye'),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,checkpoint_at)
);
CREATE TABLE IF NOT EXISTS historical_wallet_holdings (
  wallet_address TEXT NOT NULL,
  checkpoint_at INTEGER NOT NULL,
  token_mint TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity >= 0),
  price_usd_at_checkpoint REAL NOT NULL CHECK (price_usd_at_checkpoint > 0),
  value_usd REAL NOT NULL CHECK (value_usd >= 0),
  provider TEXT NOT NULL CHECK (provider='birdeye'),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,checkpoint_at,token_mint)
);
CREATE TABLE IF NOT EXISTS historical_token_prices (
  token_mint TEXT NOT NULL,
  unix_time INTEGER NOT NULL,
  price_usd REAL NOT NULL CHECK (price_usd > 0),
  provider TEXT NOT NULL CHECK (provider='birdeye'),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(token_mint,unix_time)
);
CREATE TABLE IF NOT EXISTS historical_event_time_equity (
  wallet_address TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  signature TEXT NOT NULL,
  event_time INTEGER NOT NULL,
  checkpoint_at INTEGER NOT NULL,
  total_value_usd REAL NOT NULL CHECK (total_value_usd > 0),
  quote_price_usd REAL NOT NULL CHECK (quote_price_usd > 0),
  equity_quote REAL NOT NULL CHECK (equity_quote > 0),
  asset_count INTEGER NOT NULL CHECK (asset_count >= 0),
  resolution TEXT NOT NULL CHECK (resolution='hourly_balances_repriced_at_event'),
  provider TEXT NOT NULL CHECK (provider='birdeye'),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address,quote_mint,signature)
);
CREATE INDEX IF NOT EXISTS idx_historical_token_prices_time ON historical_token_prices(token_mint,unix_time DESC);
