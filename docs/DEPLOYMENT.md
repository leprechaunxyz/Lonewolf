# Deployment and operator setup

## Target topology
- Cloudflare Worker: dashboard and authenticated API.
- Cloudflare D1: trader, position, event, audit, and sweep records.
- Helius: historical parsed wallet activity; API key stored only as a Worker secret.
- Later: Helius webhook/stream ingestion, paper execution service, and an independently reviewed signing provider.

## Current security behavior
- Dashboard is served by the Worker.
- All API routes except `/api/health` require a bearer token.
- If `ADMIN_TOKEN` is missing, protected API routes fail closed with HTTP 503.
- The dashboard stores the token in sessionStorage only and provides a lock button.
- Live execution is hard-coded unavailable. There is no signer or transaction submission route.
- The emergency stop and resume actions are auditable; resume does not enable live trading.

## Required deployment resources
1. Create a D1 database and apply `migrations/0001_initial.sql`.
2. Upload the Worker modules with a D1 binding named `DB`.
3. Set a long random `ADMIN_TOKEN` Worker secret. Do not place it in source code or GitHub.
4. Optionally set `HELIUS_API_KEY` as a Worker secret after the provider parser and ingestion pipeline are validated.
5. Confirm the Worker URL is protected by Cloudflare Access or an equivalent strong access policy before using it outside a private test environment.

## Not production-ready
This dashboard/API is an operator shell and persistence foundation. It does not yet ingest real wallet activity, value positions, run a paper portfolio, or place trades. Do not fund a trading wallet or enable live trading on the basis of this release.
