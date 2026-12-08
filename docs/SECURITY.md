# Security baseline

- Never commit seed phrases, private keys, wallet JSON files, RPC credentials, or API tokens.
- Never ask the user to paste wallet secrets into chat or source files.
- The bot must not receive signing access to the primary wallet.
- Use a dedicated trading wallet funded with limited operational capital.
- Live trading remains disabled by default.
- Observe-only and paper modes must not sign or broadcast transactions.
- Automated profit withdrawals remain disabled until separately authorized, with a verified allowlisted destination and strict amount/reserve limits.
- Do not log secrets, sensitive signed payloads, or full environment dumps.

## Before live execution
1. Review the signing and key-management model.
2. Verify dedicated-wallet isolation and restricted capital.
3. Add explicit live-mode authorization with fail-closed behavior.
4. Add transaction limits, exposure controls, daily loss and drawdown limits.
5. Add a global kill switch and test its emergency behavior.
6. Threat-model dependencies, deployment, RPC, operator, and recovery paths.
7. Complete historical replay, paper trading, and fault-injection tests.
8. Obtain explicit operator approval.

## Repository hygiene
Keep local environment files out of version control. Commit only example environment files with placeholders. Review dependency changes and CI output for accidental secret exposure.
