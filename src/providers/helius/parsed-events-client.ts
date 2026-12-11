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


export interface HeliusRpcProgramPage {
  transactions: Array<{signature:string;blockTime:number;transaction:unknown}>;
  scannedTransactions:number;
  paginationToken?:string|null;
  complete:boolean;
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
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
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

  /**
   * Read-only fallback for accounts that cannot use the paid Parsed Events
   * Scan API. Standard Solana RPC is used to page program signatures, then a
   * JSON-RPC batch fetches parsed transactions for signer-owned token deltas.
   */
  async scanProgramTransactions(request:{
    programId:string;
    startTime:number;
    endTime:number;
    before?:string;
    limit?:number;
  }):Promise<HeliusRpcProgramPage>{
    if(!request.programId.trim())throw new Error("programId is required");
    if(!Number.isSafeInteger(request.startTime)||!Number.isSafeInteger(request.endTime)||request.startTime>=request.endTime){
      throw new RangeError("RPC discovery time range must be valid Unix seconds");
    }
    const limit=request.limit??50;
    if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError("RPC discovery limit must be between 1 and 100");
    const endpoint=this.baseUrl+"/?api-key="+encodeURIComponent(this.options.apiKey);
    const signatureResponse=await this.rpcFetch(endpoint,{
      jsonrpc:"2.0",id:1,method:"getSignaturesForAddress",
      params:[request.programId,{limit,commitment:"confirmed",...(request.before?{before:request.before}:{})}]
    });
    if(!isRecord(signatureResponse)||!Array.isArray(signatureResponse.result))throw new Error("Helius RPC signature response has an unexpected shape");
    const signatures=(signatureResponse.result as unknown[]).filter((item):item is Record<string,unknown> =>
      isRecord(item)&&typeof item.signature==="string"
    );
    const last=signatures[signatures.length-1];
    const lastBlockTime=last?numberValue(last.blockTime):undefined;
    const complete=signatures.length<limit||(lastBlockTime!==undefined&&lastBlockTime<request.startTime);
    const paginationToken=!complete&&last&&typeof last.signature==="string"?last.signature:null;
    const selected=signatures.filter(item=>{
      const blockTime=numberValue(item.blockTime);
      return blockTime!==undefined&&blockTime>=request.startTime&&blockTime<request.endTime&&item.err===null;
    });
    const calls=selected.map((item,index)=>({
      jsonrpc:"2.0",id:index+1,method:"getTransaction",
      params:[item.signature,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:0}]
    }));
    let transactionResults:unknown[]=[];
    if(calls.length>0){
      const batch=await this.rpcFetch(endpoint,calls);
      const responses=Array.isArray(batch)?batch:[batch];
      const byId=new Map<number,unknown>();
      for(const response of responses){
        if(isRecord(response)&&typeof response.id==="number")byId.set(response.id,response.result??null);
      }
      transactionResults=calls.map(call=>byId.get(call.id)??null);
    }
    const transactions:Array<{signature:string;blockTime:number;transaction:unknown}>=[];
    selected.forEach((item,index)=>{
      const transaction=transactionResults[index];
      const blockTime=numberValue(item.blockTime);
      if(transaction!==null&&transaction!==undefined&&blockTime!==undefined){
        transactions.push({signature:String(item.signature),blockTime,transaction});
      }
    });
    return {transactions,scannedTransactions:signatures.length,paginationToken,complete};
  }

  private async rpcFetch(endpoint:string,body:unknown):Promise<unknown>{
    let lastError="Helius standard RPC request failed";
    for(let attempt=0;attempt<=this.maxRetries;attempt++){
      try{
        const response=await this.fetchImpl(endpoint,{
          method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)
        });
        const text=await response.text();
        if(!response.ok){
          lastError="Helius standard RPC returned HTTP "+response.status+": "+text.slice(0,240);
          if(![429,500,502,503,504].includes(response.status)||attempt===this.maxRetries)throw new Error(lastError);
        }else{
          const payload:unknown=JSON.parse(text);
          if(Array.isArray(payload))return payload;
          if(!isRecord(payload))throw new Error("Helius standard RPC response has an unexpected shape");
          if(isRecord(payload.error)){
            const message=typeof payload.error.message==="string"?payload.error.message:"JSON-RPC error";
            throw new Error("Helius standard RPC error: "+message.slice(0,240));
          }
          return payload;
        }
      }catch(error){
        lastError=error instanceof Error?error.message:lastError;
        if(attempt===this.maxRetries||!/fetch|network|HTTP (429|500|502|503|504)/i.test(lastError))throw new Error(lastError);
      }
      await delay(this.retryBaseDelayMs*2**attempt);
    }
    throw new Error(lastError);
  }

}

function numberValue(value:unknown):number|undefined{if(typeof value==='number'&&Number.isFinite(value))return value;if(typeof value==='string'&&value.trim()!==''){const parsed=Number(value);if(Number.isFinite(parsed))return parsed;}return undefined;}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
