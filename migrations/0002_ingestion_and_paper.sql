-- LONE WOLF persistence expansion: ingestion state, wallet discovery, and paper execution.
CREATE TABLE IF NOT EXISTS wallet_watchlist (
  wallet_address TEXT PRIMARY KEY,
  label TEXT,
  source TEXT NOT NULL DEFAULT 'operator',
  status TEXT NOT NULL CHECK (status IN ('active','paused','rejected')),
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ingestion_checkpoints (
  wallet_address TEXT NOT NULL,
  provider TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  window_end INTEGER NOT NULL,
  pagination_token TEXT,
  last_slot INTEGER,
  last_event_index INTEGER,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(wallet_address, provider, window_start, window_end)
);

CREATE TABLE IF NOT EXISTS paper_orders (
  idempotency_key TEXT PRIMARY KEY,
  trader_address TEXT NOT NULL,
  token_mint TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  requested_quantity REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planned','filled','rejected','cancelled')),
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS paper_fills (
  idempotency_key TEXT PRIMARY KEY REFERENCES paper_orders(idempotency_key),
  token_quantity REAL NOT NULL,
  execution_price_quote REAL NOT NULL,
  notional_quote REAL NOT NULL,
  fee_quote REAL NOT NULL,
  realized_pnl_quote REAL NOT NULL DEFAULT 0,
  filled_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS risk_configuration (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS market_price_snapshots (
  token_mint TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  price REAL NOT NULL,
  source TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  PRIMARY KEY(token_mint, quote_mint, source, observed_at)
);
CREATE INDEX IF NOT EXISTS idx_price_latest ON market_price_snapshots(token_mint, quote_mint, observed_at DESC);
