import { runWatchlistBackfill } from "./helius-service.js";
import { rebuildWalletPositions } from "./rebuild-service.js";
import { refreshCandidateProfiles } from "./candidate-service.js";
import { rebalanceFollowingTraders } from "./following-service.js";
import type { D1QueryBinding } from "./helius-service.js";

interface EngineStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(timestamp: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}
interface EngineState { storage: EngineStorage }
interface EngineEnv {
  DB: D1QueryBinding;
  HELIUS_API_KEY?: string;
}

export class LoneWolfEngine {
  constructor(private readonly state: EngineState, private readonly env: EngineEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/status") {
      return this.json(await this.status());
    }
    if (request.method === "POST" && url.pathname === "/start") {
      if (!this.env.HELIUS_API_KEY) {
        return this.json({ok:false,error:"HELIUS_API_KEY is not configured"},503);
      }
      await this.state.storage.put("active",true);
      await this.state.storage.setAlarm(Date.now()+1000);
      return this.json({ok:true,message:"Background observe-mode ingestion started.",...(await this.status())});
    }
    if (request.method === "POST" && url.pathname === "/stop") {
      await this.state.storage.put("active",false);
      await this.state.storage.deleteAlarm();
      return this.json({ok:true,message:"Background ingestion stopped.",...(await this.status())});
    }
    return this.json({error:"Not found"},404);
  }

  async alarm(): Promise<void> {
    const active = await this.state.storage.get<boolean>("active");
    if (!active) return;
    try {
      if (!this.env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY is not configured");
      const result = await runWatchlistBackfill(
        this.env.DB,
        this.env.HELIUS_API_KEY,
        Math.floor(Date.now()/1000),
        2,
      );
      await this.state.storage.put("lastRun",result);
      const rebuild = await rebuildWalletPositions(this.env.DB,result.completedWallets);
      await this.state.storage.put("lastRebuild",rebuild);
      const candidates = await refreshCandidateProfiles(this.env.DB,result.completedWallets);
      await this.state.storage.put("lastCandidateRefresh",candidates);
      const following = await rebalanceFollowingTraders(this.env.DB);
      await this.state.storage.put("lastFollowingRebalance",following);
      const mode=await this.env.DB.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<{value:string;enabled:number}>();
      if(mode?.enabled===1&&mode.value==="paper"){
        if(!this.env.BIRDEYE_API_KEY){
          await this.state.storage.put("lastPaperSignalError","BIRDEYE_API_KEY is required for event-time source equity and token safety");
        }else{
          try{
            const context=await createPaperRuntimeContext(this.env.DB,this.env.JUPITER_API_KEY,this.env.BIRDEYE_API_KEY);
            const sourceEquity=BirdeyeEventTimeSourceEquityService.fromApiKey(this.env.DB,this.env.BIRDEYE_API_KEY);
            const paper=await processPaperCopySignals({db:this.env.DB,context,sourceEquity,nowMs:now,maxEvents:20});
            await this.state.storage.put("lastPaperSignalRun",paper);
            await this.state.storage.delete("lastPaperSignalError");
          }catch(error){
            await this.state.storage.put("lastPaperSignalError",error instanceof Error?error.message:"Paper signal processor failed");
          }
        }
      }else{
        await this.state.storage.delete("lastPaperSignalError");
      }
      await this.state.storage.delete("lastError");
    } catch (error) {
      await this.state.storage.put("lastError",error instanceof Error?error.message:"Unknown engine error");
    }
    if (await this.state.storage.get<boolean>("active")) {
      await this.state.storage.setAlarm(Date.now()+15*60*1000);
    }
  }

  private async status(): Promise<Record<string,unknown>> {
    return {
      active: await this.state.storage.get<boolean>("active") ?? false,
      lastRun: await this.state.storage.get("lastRun") ?? null,
      lastRebuild: await this.state.storage.get("lastRebuild") ?? null,
      lastCandidateRefresh: await this.state.storage.get("lastCandidateRefresh") ?? null,
      lastFollowingRebalance: await this.state.storage.get("lastFollowingRebalance") ?? null,
      lastError: await this.state.storage.get<string>("lastError") ?? null,
      mode: (await this.env.DB.prepare("SELECT value FROM risk_configuration WHERE key='mode' AND enabled=1").first<{value:string}>())?.value ?? "observe",
      liveExecutionAvailable: false,
      paperExecutionAvailable: true
    };
  }

  private json(body: unknown,status=200): Response {
    return new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
  }
}
