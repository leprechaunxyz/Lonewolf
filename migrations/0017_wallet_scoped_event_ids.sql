-- Event identity is wallet-scoped because one Solana transaction may be observed for multiple watched wallets.
-- The current provisioned D1 database has no paper signal attempts or fills; apply this before enabling paper mode.
UPDATE ingestion_events
SET payload_json=json_set(payload_json,'$.eventId',event_id || ':' || wallet_address),
    event_id=event_id || ':' || wallet_address
WHERE wallet_address IS NOT NULL
  AND json_valid(payload_json)
  AND json_extract(payload_json,'$.eventId')=event_id
  AND substr(event_id,-length(wallet_address)-1) != ':' || wallet_address;
UPDATE trade_ledger
SET trade_id=trade_id || ':' || trader_address
WHERE trader_address IS NOT NULL
  AND substr(trade_id,-length(trader_address)-1) != ':' || trader_address;
