ALTER TABLE paper_orders ADD COLUMN request_json TEXT;
CREATE INDEX IF NOT EXISTS idx_paper_orders_trader_created ON paper_orders(trader_address, created_at DESC);
