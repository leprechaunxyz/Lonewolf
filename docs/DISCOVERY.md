# Wallet discovery

## Provider and initial program coverage

The discovery service uses Helius Parsed Events Scan against three seeded Solana swap programs. It can be invoked manually and is also scheduled by the Durable Object background engine:

- Jupiter Aggregator: `route`, `shared_accounts_route`, `route_v2`, `shared_accounts_route_v2`
- DFlow: any parsed instruction on the configured DFlow program
- Pump.fun: `buy`, `buy_exact_sol_in`, `buy_v2`, `buy_exact_quote_in_v2`, `sell`, `sell_v2`

The registry is an initial coverage set, not a claim that every Solana venue is supported. Program IDs and instruction names must be reviewed when protocols upgrade.

## Candidate extraction

A matched transaction is considered swap evidence only when Helius identifies a swap summary or the configured instruction name matches. Wallet candidates are extracted from the transaction fee payer and decoded signer accounts with user-oriented roles (`user_transfer_authority`, `user`, `trader`, `wallet`, `owner`, `authority`). Pool token accounts and arbitrary transfer counterparties are not promoted as wallets.

Each evidence record is keyed by wallet, program, and transaction signature. Token mints and timestamps are retained. Replayed pages are safe because evidence inserts are idempotent.

## Incremental and bounded operation

- First scan covers the last five days.
- Completed scans advance from the previous window end; incomplete scans resume using the stored pagination token.
- Each scheduled run is bounded to one page and a 2,000-transaction scan budget per program.
- A completed scan is scheduled again after six hours. An incomplete scan resumes on the next engine cycle (15 minutes in observe mode; one minute in paper mode) until its pagination cursor is exhausted. A failed discovery call is recorded separately and retried on the next engine cycle without blocking wallet backfill, position rebuild, qualification, or trader rebalancing.
- Manual runs default to one page and a 2,000-transaction scan budget per program. Both are bounded and can be increased within the API's supported limits.
- Helius scan summary metrics (scanned, matched, credits charged) and per-program cursors are persisted.
- The endpoint does not automatically add discovered wallets to the active watchlist or start trading. It stores evidence for later qualification and operator review. The dashboard offers a per-wallet `Monitor` action that adds a selected address to the active watchlist; this starts data backfill only and does not mark the wallet as followed.

Helius documents Parsed Events Scan pricing as 10 credits per request plus 1 credit per 1,000 history transactions scanned. At the default 2,000-transaction budget, the theoretical maximum is approximately 12 credits per program per run (up to 36 across the three seeded programs), subject to the provider's billing rules and actual scanned pages.

## Worker API

- `POST /api/discovery/scan` — authenticated, read-only manual program scans. Requires `HELIUS_API_KEY`.
- `GET /api/engine/status` — includes the last scheduled discovery result and any isolated discovery error.
- `GET /api/discovery/wallets` — aggregated wallet evidence ranked by observed swap count, then distinct active days and recency. Each row includes program diversity, unique swap signatures, distinct UTC active days, swaps observed in the last 24 hours, first/last observation, and whether the wallet is already monitored. These are activity-quality indicators, not proof of profitability or identity.
- `POST /api/watchlist` — add or reactivate a wallet in the active watchlist; the change is audited and wakes an active engine for prompt backfill.
- `PATCH /api/watchlist` — operator-only status change for an existing wallet (`active`, `paused`, or `rejected`). The change is audited and wakes an active engine so the new status is applied promptly.

No discovered address becomes a followed trader by this operation. The separate watchlist backfill and five-day performance qualification pipeline remains responsible for reconstructing and evaluating candidates.

## Precision and coverage limits

A wallet's fee payer may be a relayer or bot rather than the human/operator behind a trade. Decoded signer roles are included when present, but protocol-specific account-role coverage varies. Discovery is therefore a candidate source, not proof of trader identity or skill. Candidates must pass history-integrity checks, five-day performance qualification, trader-risk disqualification, and portfolio risk controls before any follow decision.

## Watchlist lifecycle

- `active` wallets are eligible for candidate qualification and following, subject to the full five-day and lifetime-risk gates.
- `paused` and `rejected` wallets are excluded from qualification/following. They remain in Helius ingestion so source sells can still be observed for existing copied inventory; the paper signal processor skips new buys for their demoted profiles while allowing risk-reducing sells.
- Reactivating a wallet returns it to the qualification pipeline; it is not automatically followed. Reactivation and its audit event commit atomically, so an unaudited reactivation is rejected. Pausing/rejecting prioritizes the safety state change even if audit logging fails, with the warning surfaced to the operator. The engine is woken after an operator status change when it is already active.
- Removing a wallet entirely is intentionally not exposed as a dashboard action because the system must not silently abandon source-exit monitoring for copied positions.
