export interface JupiterTokenRecord {
  id: string;
  name?: string;
  symbol?: string;
  decimals: number;
  isVerified?: boolean;
  organicScore?: number;
  organicScoreLabel?: string;
  usdPrice?: number;
  liquidity?: number;
  audit?: {
    mintAuthorityDisabled?: boolean;
    freezeAuthorityDisabled?: boolean;
    topHoldersPercentage?: number;
    isSus?: boolean;
  };
}
export class JupiterTokenClient {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly apiKey?: string, fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl === fetch ? fetch.bind(globalThis) : fetchImpl;
  }
  async getTokenByMint(mint: string): Promise<JupiterTokenRecord | null> {
    if (!mint.trim()) throw new Error("Mint address is required");
    const url = "https://api.jup.ag/tokens/v2/search?query=" + encodeURIComponent(mint);
    const response = await this.fetchImpl(url,{headers:this.apiKey?{"x-api-key":this.apiKey}:{}});
    if (!response.ok) throw new Error("Jupiter Tokens API returned HTTP "+response.status);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error("Jupiter Tokens API response has an unexpected shape");
    const token = payload.find((item) => typeof item === "object" && item !== null && (item as {id?:unknown}).id === mint);
    if (!token || typeof token !== "object") return null;
    const record = token as JupiterTokenRecord;
    if (!Number.isInteger(record.decimals) || record.decimals < 0 || record.decimals > 18) {
      throw new Error("Jupiter returned invalid token decimals");
    }
    return record;
  }
}
