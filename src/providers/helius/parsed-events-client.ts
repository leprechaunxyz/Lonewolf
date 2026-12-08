export interface HeliusScanRequest {
  address: string;
  time: { gte: number; lt: number };
  limit?: number;
  paginationToken?: string;
  tokenAccounts?: "balanceChanged" | "all";
}

export interface HeliusScanPage {
  data: unknown[];
  paginationToken?: string | null;
  scan?: { matchedTransactions?: number; creditsCharged?: number; [key: string]: unknown };
}

export interface HeliusClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export class HeliusParsedEventsClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;

  constructor(private readonly options: HeliusClientOptions) {
    if (!options.apiKey.trim()) throw new Error("HELIUS_API_KEY is required");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = (options.baseUrl ?? "https://mainnet.helius-rpc.com").replace(/\/$/, "");
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0) throw new RangeError("maxRetries must be a non-negative integer");
  }

  async scanAddress(request: HeliusScanRequest): Promise<HeliusScanPage> {
    if (!request.address.trim()) throw new Error("address is required");
    if (!Number.isSafeInteger(request.time.gte) || !Number.isSafeInteger(request.time.lt) || request.time.gte >= request.time.lt) {
      throw new RangeError("time range must be valid Unix seconds with gte < lt");
    }
    const body = {
      address: request.address,
      match: {},
      time: request.time,
      returnShape: "transactions",
      limit: request.limit ?? 100,
      ...(request.paginationToken ? { paginationToken: request.paginationToken } : {}),
      ...(request.tokenAccounts ? { tokenAccounts: request.tokenAccounts } : {})
    };
    if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 1000) {
      throw new RangeError("limit must be an integer between 1 and 1000");
    }

    const url = this.baseUrl + "/v1/parsed-events/scan?api-key=" + encodeURIComponent(this.options.apiKey);
    let lastError: Error | undefined;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        });
      } catch (error) {
        lastError = error instanceof Error ? error : new Error("Helius request failed");
        if (attempt === this.maxRetries) throw lastError;
        await delay(this.retryBaseDelayMs * 2 ** attempt);
        continue;
      }

      if (response.ok) {
        const payload: unknown = await response.json();
        if (!isRecord(payload) || !Array.isArray(payload.data)) {
          throw new Error("Helius Parsed Events response has an unexpected shape");
        }
        return payload as unknown as HeliusScanPage;
      }

      const responseText = await response.text();
      lastError = new Error("Helius API returned HTTP " + response.status + ": " + responseText.slice(0, 300));
      if (![429, 500, 502, 503, 504].includes(response.status) || attempt === this.maxRetries) {
        throw lastError;
      }
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : this.retryBaseDelayMs * 2 ** attempt;
      await delay(waitMs);
    }
    throw lastError ?? new Error("Helius request failed");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
