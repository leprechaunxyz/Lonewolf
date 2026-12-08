# Wallet ingestion and backfill

The Helius backfill orchestrator initially scans all available wallet history from Unix epoch zero to establish position baselines, then advances incrementally from the last completed checkpoint. Trader qualification still uses a rolling five-day window. It processes provider pages, normalizes each transaction conservatively, invokes a durable event sink, and saves a resumable pagination checkpoint after each page. A page budget prevents one invocation from running indefinitely.

The caller must implement idempotent event persistence using the canonical event ID and save the checkpoint only after all events in the page have been durably stored. If a run crashes before checkpoint persistence, the page may be replayed; event-level deduplication must make replay safe.

The orchestrator does not infer trades from arbitrary balance changes. Ambiguous transactions remain unknown and are not accepted into the trade ledger. It also does not establish historical completeness or guarantee provider coverage; those require reconciliation tests and a supported protocol matrix.

Production integration remains incomplete until the Worker securely reads the Helius secret, persists normalized events and checkpoints, and runs scheduled or queued backfills with bounded retries.


## Deployed operator backfill endpoint

The Cloudflare Worker exposes an authenticated `POST /api/ingestion/backfill` action and a dashboard button. It pages Parsed Events transaction history oldest-first, stores normalized events with `INSERT OR IGNORE`, and persists page cursors in D1. Each request is capped at 1–10 pages per wallet (dashboard default: 2); incomplete windows resume on the next run.

The deployed normalizer is intentionally strict: it accepts SOL/WSOL-quoted swaps when the network fee is available in SOL. USDC/USDT-quoted swaps remain unknown until a historical SOL-to-quote conversion at the transaction's block time is available. Current spot prices are not substituted for historical prices, because doing so would distort historical net PnL.

The operator must set `HELIUS_API_KEY` as a Worker secret before using the backfill button. No automatic cron ingestion is enabled yet; scans are manually triggered and remain observe-only.


## Why initial history is broader than the evaluation window
A five-day PnL window alone cannot establish the cost basis of positions opened earlier. Initial full-history backfill is intended to reconstruct prior inventory and identify transfers or non-swap activity that make cost basis uncertain. The rolling five-day analytics layer filters completed trades by close time after the historical baseline is available. If the provider cannot return complete history, affected assets must remain marked incomplete and excluded from qualification rather than receiving invented cost basis.


## Parser response contract
Parsed Events history returns page objects containing `data` and `paginationToken`; individual transaction results are wrapped as `{ signature, parserStatus, parsed }`. The normalizer unwraps the parsed payload, accepts the documented `OK` parser status, and rejects parser errors. It handles timestamp/block-time variants and token transfer amounts represented either as UI amounts or raw amount plus decimals. Chronological ascending order is required by the position ledger; descending or unordered history must not be replayed into cost basis.


## Provider coverage caveat
Helius documents a token-account ownership-metadata limitation for older history (before slot 111,491,819, approximately December 2022). The `balanceChanged` token-account filter may omit older token-account-only transactions. Consequently, “full history” means all history returned by the provider under the configured filters, not a mathematical guarantee of complete wallet inception history. Any affected token with unexplained transfers, missing opening inventory, or oversells is marked incomplete and excluded from trusted position/PnL calculations. This limitation must remain visible in operational reporting.


## Incremental rebuild behavior
D1 stores the source wallet address on each normalized event and indexes events by wallet/slot/event index. The Durable Object rebuilds only wallets whose history window completed in the current ingestion cycle. It does not rebuild or present a partial chronological prefix as current portfolio state while an initial full-history backfill is still in progress. Wallets with parser-level gaps receive a wallet-wide integrity flag; all of their positions and PnL remain excluded until the history gap is resolved.
