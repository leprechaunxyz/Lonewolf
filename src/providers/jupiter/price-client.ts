export interface JupiterTokenPrice {
  usdPrice: number;
  blockId?: number;
  decimals?: number;
  priceChange24h?: number;
  liquidity?: number;
  createdAt?: string;
}
export interface JupiterPriceClientOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
}
export class JupiterPriceClient {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly options: JupiterPriceClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
  }

  async getPrices(mints: string[]): Promise<Record<string, JupiterTokenPrice>> {
    const unique = [...new Set(mints)];
    if (unique.length === 0 || unique.length > 50) throw new RangeError("Price request must contain 1–50 unique mints");
    if (unique.some(mint => !mint.trim())) throw new Error("Mint addresses must be non-empty");
    const url = "https://api.jup.ag/price/v3?ids=" + unique.map(encodeURIComponent).join(",");
    const response = await this.fetchImpl(url, {
      headers: this.options.apiKey ? { "x-api-key": this.options.apiKey } : {}
    });
    if (!response.ok) throw new Error("Jupiter Price API returned HTTP " + response.status);
    const payload: unknown = await response.json();
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new Error("Jupiter Price API response has an unexpected shape");
    }
    const result: Record<string, JupiterTokenPrice> = {};
    for (const [mint, raw] of Object.entries(payload)) {
      if (typeof raw !== "object" || raw === null) continue;
      const price = (raw as {usdPrice?: unknown}).usdPrice;
      if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
      result[mint] = raw as JupiterTokenPrice;
    }
    return result;
  }
}
