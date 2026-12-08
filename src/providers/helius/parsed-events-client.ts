export interface HeliusScanRequest {
  address: string;
  time: { gte: number; lt: number };
  limit?: number;
  paginationToken?: string;
  tokenAccounts?: "balanceChanged" | "all";
  match?: Record<string, unknown>;
  status?: "succeeded" | "failed" | "any";
  returnShape?: "transactions" | "signatures" | "count";
  budget?: { maxScannedTransactions: number };
}

export interface HeliusHistoryRequest {
  address: string;
  blockTimeGte?: number;
  blockTimeLte?: number;
  limit?: number;
  paginationToken?: string;
  sortOrder?: "asc" | "desc";
  status?: "succeeded" | "failed" | "any";
  tokenAccounts?: "none" | "balanceChanged" | "all";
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

  async getTransactionHistory(request: HeliusHistoryRequest): Promise<HeliusScanPage> {
    if (!request.address.trim()) throw new Error("address is required");
    if (request.blockTimeGte !== undefined && !Number.isSafeInteger(request.blockTimeGte)) {
      throw new RangeError("blockTimeGte must be Unix seconds");
    }
    if (request.blockTimeLte !== undefined && !Number.isSafeInteger(request.blockTimeLte)) {
      throw new RangeError("blockTimeLte must be Unix seconds");
    }
    if (request.blockTimeGte !== undefined && request.blockTimeLte !== undefined &&
        request.blockTimeGte >= request.blockTimeLte) {
      throw new RangeError("blockTimeGte must be earlier than blockTimeLte");
    }
    const body = {
      address: request.address,
      limit: request.limit ?? 100,
      sortOrder: request.sortOrder ?? "asc",
      status: request.status ?? "succeeded",
      ...(request.blockTimeGte !== undefined ? { blockTimeGte: request.blockTimeGte } : {}),
      ...(request.blockTimeLte !== undefined ? { blockTimeLte: request.blockTimeLte } : {}),
      ...(request.paginationToken ? { paginationToken: request.paginationToken } : {}),
      ...(request.tokenAccounts ? { tokenAccounts: request.tokenAccounts } : {})
    };
    if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 100) {
      throw new RangeError("limit must be an integer between 1 and 100");
    }
    return this.postPage("/v1/parsed-events/transaction-history", body);
  }

  private async postPage(path: string, body: Record<string, unknown>): Promise<HeliusScanPage> {
    const url = this.baseUrl + path + "?api-key=" + encodeURIComponent(this.options.apiKey);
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
      if (![429,500,502,503,504].includes(response.status) || attempt === this.maxRetries) throw lastError;
      const retryAfter = Number(response.headers.get("retry-after"));
      await delay(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : this.retryBaseDelayMs * 2 ** attempt);
    }
    throw lastError ?? new Error("Helius request failed");
  }

  async scanAddress(request: HeliusScanRequest): Promise<HeliusScanPage> {
    if (!request.address.trim()) throw new Error("address is required");
    if (!Number.isSafeInteger(request.time.gte) || !Number.isSafeInteger(request.time.lt) || request.time.gte >= request.time.lt) {
      throw new RangeError("time range must be valid Unix seconds with gte < lt");
    }
    const body = {
      address: request.address,
      match: request.match ?? {},
      time: request.time,
      returnShape: request.returnShape ?? "transactions",
      status: request.status ?? "succeeded",
      limit: request.limit ?? 100,
      ...(request.paginationToken ? { paginationToken: request.paginationToken } : {}),
      ...(request.tokenAccounts ? { tokenAccounts: request.tokenAccounts } : {}),
      ...(request.budget ? { budget: request.budget } : {})
    };
    if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 100) {
      throw new RangeError("limit must be an integer between 1 and 100");
    }
    if (request.budget && (!Number.isInteger(request.budget.maxScannedTransactions) || request.budget.maxScannedTransactions < 1 || request.budget.maxScannedTransactions > 10_000)) {
      throw new RangeError("maxScannedTransactions must be between 1 and 10000");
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
