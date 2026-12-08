ALTER TABLE ingestion_events ADD COLUMN wallet_address TEXT;
CREATE INDEX IF NOT EXISTS idx_ingestion_wallet_order ON ingestion_events(wallet_address, slot, event_index);
