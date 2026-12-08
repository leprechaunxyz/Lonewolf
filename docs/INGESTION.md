# Wallet ingestion and backfill

The Helius backfill orchestrator scans a bounded Unix-time range, processes provider pages, normalizes each transaction conservatively, invokes a caller-supplied durable event sink, and saves a resumable pagination checkpoint after each page. A page budget prevents one invocation from running indefinitely.

The caller must implement idempotent event persistence using the canonical event ID and save the checkpoint only after all events in the page have been durably stored. If a run crashes before checkpoint persistence, the page may be replayed; event-level deduplication must make replay safe.

The orchestrator does not infer trades from arbitrary balance changes. Ambiguous transactions remain unknown and are not accepted into the trade ledger. It also does not establish historical completeness or guarantee provider coverage; those require reconciliation tests and a supported protocol matrix.

Production integration remains incomplete until the Worker securely reads the Helius secret, persists normalized events and checkpoints, and runs scheduled or queued backfills with bounded retries.
