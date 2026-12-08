# Wallet ingestion and backfill

The Helius backfill orchestrator scans a bounded Unix-time range, processes provider pages, normalizes each transaction conservatively, invokes a caller-supplied durable event sink, and saves a resumable pagination checkpoint after each page. A page budget prevents one invocation from running indefinitely.

The caller must implement idempotent event persistence using the canonical event ID and save the checkpoint only after all events in the page have been durably stored. If a run crashes before checkpoint persistence, the page may be replayed; event-level deduplication must make replay safe.

The orchestrator does not infer trades from arbitrary balance changes. Ambiguous transactions remain unknown and are not accepted into the trade ledger. It also does not establish historical completeness or guarantee provider coverage; those require reconciliation tests and a supported protocol matrix.

Production integration remains incomplete until the Worker securely reads the Helius secret, persists normalized events and checkpoints, and runs scheduled or queued backfills with bounded retries.


## Deployed operator backfill endpoint

The Cloudflare Worker exposes an authenticated `POST /api/ingestion/backfill` action and a dashboard button. It scans active wallets in bounded batches, stores normalized events with `INSERT OR IGNORE`, and persists page cursors in D1. Each request is capped at 1–10 pages per wallet (dashboard default: 2); incomplete windows resume on the next run.

The deployed normalizer is intentionally stricter than the general parser: it currently accepts trades only when the quote asset is SOL/WSOL and the transaction fee can be accounted for in SOL. USDC/USDT quote swaps are retained as unknown until a reliable SOL-to-quote fee conversion is available. This avoids overstating net PnL by silently dropping network fees.

The operator must set `HELIUS_API_KEY` as a Worker secret before using the backfill button. No automatic cron ingestion is enabled yet; scans are manually triggered and remain observe-only.
