# Jupiter Swap API integration boundary

The initial integration uses Jupiter Swap API V2 `GET /order` in quote-only mode. The client sends `inputMint`, `outputMint`, and the input amount in raw token units; it deliberately omits `taker`, so the response must not include an assembled transaction. It validates raw input/output amounts and rejects route errors or unexpected transaction payloads.

The quote can inform paper execution and copyability checks after token decimals, price impact, fees, and quote freshness are reconciled. It is not itself a fill and must never be reported as an executed trade.

Live execution would require a separately reviewed signer for the dedicated trading wallet, transaction deserialization and signing, explicit operator authorization, transaction integrity checks, and the Jupiter `/execute` flow. None of those signing or broadcast operations are implemented here. The user's primary wallet must never be used as the bot signer.
