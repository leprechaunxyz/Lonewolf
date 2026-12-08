# Solana data provider — Helius adapter

## Current implementation
The repository includes an isolated Helius Parsed Events Scan client for historical wallet-activity retrieval. It supports time-bounded scans, pagination tokens, response-shape checks, and bounded retries for rate limits/transient server errors.

The client deliberately returns provider payloads as unknown records. A provider response is not yet a canonical trade: it must pass protocol-aware parsing and economic classification before it can enter the position ledger.

## Why this integration path
Helius Parsed Events Scan can filter parsed wallet history server-side and return matching transactions, signatures, or counts. Parsed Events is the successor to the legacy Enhanced Transactions API. Parsed Streams is a possible later real-time feed, but its open-beta status and paid-plan requirement must be considered before production reliance.

## Credentials
Set `HELIUS_API_KEY` only in the deployment's secret manager or local ignored environment file. Never commit it, expose it to browser code, or include it in logs. The API key is currently supplied to the Helius URL as a query parameter, so request URLs must be redacted from logs and telemetry.

## Remaining provider integration work
- Implement and test a parser for the provider's current Parsed Events response schema.
- Verify actual program coverage for Jupiter, Raydium, Orca, Pump.fun, and other venues we decide to support.
- Reconcile parsed transaction output against raw transaction metadata and token balance changes.
- Establish a historical backfill checkpoint and pagination recovery strategy.
- Add webhook/stream ingestion only after deduplication and replay are proven.
- Confirm current Helius plan, rate limits, data retention, and production terms before relying on paid endpoints.

No API key is stored in this repository. No production provider connection is active yet.
