ALTER TABLE trader_profiles ADD COLUMN qualification_status TEXT NOT NULL DEFAULT 'unscored';
ALTER TABLE trader_profiles ADD COLUMN qualification_reason TEXT;
ALTER TABLE trader_profiles ADD COLUMN quote_mint TEXT;
CREATE INDEX IF NOT EXISTS idx_trader_profiles_qualification ON trader_profiles(qualification_status,score DESC);
