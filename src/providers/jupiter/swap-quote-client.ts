export interface JupiterSwapQuoteRequest {
  inputMint: string;
  outputMint: string;
  amount: string;
}
export interface JupiterSwapQuote {
  inputMint?: string;
  outputMint?: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct?: string;
  router?: string;
  feeBps?: number;
  feeMint?: string;
  requestId?: string;
  transaction: null;
  error?: string;
  errorCode?: number;
}

/** Quote-only Jupiter Swap API V2 client. It never requests a taker transaction or signs anything. */
export class JupiterSwapQuoteClient {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly apiKey?: string, fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl === fetch ? fetch.bind(globalThis) : fetchImpl;
  }

  async getQuote(request: JupiterSwapQuoteRequest): Promise<JupiterSwapQuote> {
    if (!request.inputMint.trim() || !request.outputMint.trim() || request.inputMint === request.outputMint) {
      throw new Error("Input and output mints must be distinct non-empty addresses");
    }
    if (!/^[1-9]\d*$/.test(request.amount)) throw new RangeError("amount must be a positive integer in base units");
    const params = new URLSearchParams({
      inputMint: request.inputMint,
      outputMint: request.outputMint,
      amount: request.amount
    });
    const response = await this.fetchImpl("https://api.jup.ag/swap/v2/order?" + params.toString(), {
      headers: this.apiKey ? { "x-api-key": this.apiKey } : {}
    });
    if (!response.ok) throw new Error("Jupiter Swap API returned HTTP " + response.status);
    const payload: unknown = await response.json();
    if (typeof payload !== "object" || payload === null) throw new Error("Jupiter order response has an unexpected shape");
    const quote = payload as Partial<JupiterSwapQuote>;
    if (quote.error || !quote.outAmount || !/^\d+$/.test(quote.outAmount) || !quote.inAmount || !/^\d+$/.test(quote.inAmount)) {
      throw new Error("Jupiter did not return a valid executable quote: " + (quote.error ?? "missing amounts"));
    }
    if (quote.transaction !== null && quote.transaction !== undefined) {
      throw new Error("Quote-only request unexpectedly returned a transaction payload");
    }
    return { ...quote, inAmount: quote.inAmount, outAmount: quote.outAmount, transaction: null };
  }
}
