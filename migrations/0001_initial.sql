PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO app_settings (key, value) VALUES
  ('operating_mode', 'observe'),
  ('trading_paused', '1'),
  ('live_trading_enabled', '0');

CREATE TABLE IF NOT EXISTS trader_profiles (
  address TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('candidate','following','disqualified','rejected')),
  score REAL,
  rolling_net_pnl REAL,
  win_rate REAL,
  completed_trades INTEGER NOT NULL DEFAULT 0,
  consecutive_losses INTEGER NOT NULL DEFAULT 0,
  disqualification_reason TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trade_ledger (
  trade_id TEXT PRIMARY KEY,
  trader_address TEXT NOT NULL,
  token_mint TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  quantity REAL NOT NULL,
  quote_amount REAL NOT NULL,
  fee_quote REAL NOT NULL DEFAULT 0,
  realized_pnl_quote REAL,
  signature TEXT NOT NULL,
  slot INTEGER NOT NULL,
  event_index INTEGER NOT NULL,
  block_time INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_trade_ledger_trader_time ON trade_ledger(trader_address, block_time DESC);
CREATE INDEX IF NOT EXISTS idx_trade_ledger_signature ON trade_ledger(signature);

CREATE TABLE IF NOT EXISTS positions (
  position_id TEXT PRIMARY KEY,
  trader_address TEXT NOT NULL,
  token_mint TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  quantity REAL NOT NULL,
  average_cost_quote REAL NOT NULL,
  cost_basis_quote REAL NOT NULL,
  unrealized_pnl_quote REAL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(trader_address, token_mint, quote_mint)
);

CREATE TABLE IF NOT EXISTS ingestion_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  signature TEXT NOT NULL,
  slot INTEGER NOT NULL,
  event_index INTEGER NOT NULL,
  classification TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ingestion_unprocessed ON ingestion_events(processed, slot, event_index);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profit_sweeps (
  sweep_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('planned','submitted','confirmed','failed','deferred')),
  trigger_profit_quote REAL NOT NULL,
  amount_quote REAL NOT NULL,
  destination_address TEXT NOT NULL,
  transaction_signature TEXT UNIQUE,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_inbox (
  delivery_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
