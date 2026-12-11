import { DASHBOARD_HTML } from "./dashboard.js";
import { runWatchlistBackfill } from "./helius-service.js";
import { LoneWolfEngine } from "./engine.js";
import { rebuildWalletPositions } from "./rebuild-service.js";
import { BirdeyeHistoricalPriceClient } from "../providers/birdeye/historical-price-client.js";
import { refreshCandidateProfiles } from "./candidate-service.js";
import { snapshotSourceWallet } from "./portfolio-snapshot-service.js";
import { snapshotHistoricalPortfolioEquity } from "./historical-equity-service.js";
import { runProgramWalletDiscovery } from "./discovery-service.js";
import { evaluatePaperReadiness } from "../paper/readiness-service.js";
import { getPaperLedgerStatus } from "../paper/ledger-status-service.js";
import { validateRiskSetting } from "../risk/risk-settings.js";
import { getPortfolioEquity, IncompletePortfolioValuationError } from "../portfolio/portfolio-equity.js";
import { HeliusDasClient } from "../providers/helius/das-client.js";
import { JupiterPriceClient } from "../providers/jupiter/price-client.js";
export { LoneWolfEngine };

interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success?: boolean;
  meta?: { changes?: number };
}
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(query: string): D1Statement;
  batch<T = Record<string, unknown>>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}
interface DurableObjectNamespaceLike<T> {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}
interface Env {
  DB: D1Database;
  ENGINE: DurableObjectNamespaceLike<LoneWolfEngine>;
  ADMIN_TOKEN?: string;
  MODE?: string;
  HELIUS_API_KEY?: string;
  JUPITER_API_KEY?: string;
  BIRDEYE_API_KEY?: string;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function runEngineWatchdog(env:Env):Promise<void>{
  const rows=await env.DB.prepare("SELECT key,value FROM app_settings WHERE key IN ('discovery_last_success_at','backfill_last_attempt_at','engine_watchdog_last_wake_at')").all<{key:string;value:string}>();
  const values=new Map((rows.results??[]).map(row=>[row.key,row.value]));
  const parseTime=(value:string|undefined):number=>{
    if(!value)return 0;
    const numeric=Number(value);
    return Number.isFinite(numeric)&&numeric>0?numeric:Date.parse(value)||0;
  };
  const lastActivityAt=Math.max(parseTime(values.get("discovery_last_success_at")),parseTime(values.get("backfill_last_attempt_at")));
  const nowMs=Date.now();
  const lastWakeAt=parseTime(values.get("engine_watchdog_last_wake_at"));
  if(!lastActivityAt||nowMs-lastActivityAt<17*60_000||nowMs-lastWakeAt<15*60_000)return;
  const id=env.ENGINE.idFromName("primary");
  const response=await env.ENGINE.get(id).fetch(new Request("https://engine.internal/wake",{method:"POST"}));
  if(!response.ok){
    const body=await response.text();
    const message=("Engine watchdog wake rejected ("+response.status+"): "+body).slice(0,400);
    await env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('engine_watchdog_last_error',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')").bind(message).run();
    console.error("LONE_WOLF_ENGINE_WATCHDOG_WAKE_REJECTED",{status:response.status,message});
    return;
  }
  await env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('engine_watchdog_last_wake_at',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')").bind(new Date(nowMs).toISOString()).run();
  await env.DB.prepare("DELETE FROM app_settings WHERE key='engine_watchdog_last_error'").run();
  console.warn("LONE_WOLF_ENGINE_WATCHDOG_WAKE",{lastActivityAt,wakeAt:nowMs});
}

export default {
  scheduled(_controller: {scheduledTime:number}, env: Env, ctx: {waitUntil(promise:Promise<unknown>):void}): void {
    ctx.waitUntil(runEngineWatchdog(env).catch(error=>{
      console.error("LONE_WOLF_ENGINE_WATCHDOG_FAILED",{message:error instanceof Error?error.message:"Engine watchdog failed"});
    }));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return new Response(DASHBOARD_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    if (request.method === "GET" && url.pathname === "/manifest.webmanifest") {
      return new Response(JSON.stringify({
        name: "LONE WOLF Operator Console", short_name: "LONE WOLF", start_url: "/",
        display: "standalone", background_color: "#090d12", theme_color: "#090d12",
        description: "Private Solana trading operations dashboard"
      }), { headers: { "content-type": "application/manifest+json" } });
    }
    if (request.method === "GET" && url.pathname === "/sw.js") {
      return new Response("const CACHE='lonewolf-shell-v1';self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/','/manifest.webmanifest']))));self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.pathname.startsWith('/api/'))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))})", {
        headers: { "content-type": "application/javascript", "cache-control": "no-cache" }
      });
    }
    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "lonewolf-api", mode: "observe", liveExecutionAvailable: false, paperExecutionAvailable: false, setup: { adminTokenConfigured: Boolean(env.ADMIN_TOKEN), heliusKeyConfigured: Boolean(env.HELIUS_API_KEY), jupiterKeyConfigured: Boolean(env.JUPITER_API_KEY), birdeyeKeyConfigured: Boolean(env.BIRDEYE_API_KEY), d1Bound: Boolean(env.DB), durableEngineBound: Boolean(env.ENGINE) } });
    }
    if (!url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    const auth = await authorize(request, env);
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    try {
      if (request.method === "GET" && url.pathname === "/api/settings") {
        const result = await env.DB.prepare("SELECT key,value,enabled,updated_at FROM risk_configuration ORDER BY key").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "POST" && url.pathname === "/api/settings") {
        const body = await request.json() as {key?:unknown;value?:unknown;enabled?:unknown};
        if (typeof body.key !== "string" || typeof body.value !== "string") return json({error:"key and value are required strings"},400);
        const setting = validateRiskSetting(body.key,body.value);
        if (setting.key === "base_quote_mint" || setting.key === "paper_initial_capital_quote") {
          const [baseline,existingOrders] = await Promise.all([
            env.DB.prepare("SELECT singleton_id FROM paper_runtime_baseline WHERE singleton_id=1").first<{singleton_id:number}>(),
            env.DB.prepare("SELECT COUNT(*) AS count FROM paper_orders").first<{count:number}>()
          ]);
          if (baseline || (existingOrders?.count ?? 0) > 0) return json({error:"Base quote and paper starting capital are locked once the paper runtime baseline is created."},409);
        }
        const weightKeys = ["scoring_weight_return","scoring_weight_win_rate","scoring_weight_profit_factor","scoring_weight_drawdown","scoring_weight_sample_reliability"];
        if (weightKeys.includes(setting.key)) {
          const existing = await env.DB.prepare("SELECT key,value FROM risk_configuration WHERE enabled=1").all<{key:string;value:string}>();
          const weights = new Map((existing.results ?? []).map(row=>[row.key,Number(row.value)]));
          weights.set(setting.key,Number(setting.value));
          if (weightKeys.every(key=>weights.has(key))) {
            const total = weightKeys.reduce((sum,key)=>sum+(weights.get(key) ?? 0),0);
            if (Math.abs(total-1)>1e-9) return json({error:"All five scoring weights must sum to 1. Current total: "+total.toFixed(4)},400);
          }
        }
        const enabled = body.enabled === false ? 0 : 1;
        await env.DB.prepare("INSERT INTO risk_configuration(key,value,enabled,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,enabled=excluded.enabled,updated_at=datetime('now')")
          .bind(setting.key,setting.value,enabled).run();
        let engineWake:unknown=null;
        if(setting.key==="mode"){
          await env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('operating_mode',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')").bind(enabled===1?setting.value:"observe").run();
          try{
            const id=env.ENGINE.idFromName("primary");
            const response=await env.ENGINE.get(id).fetch(new Request("https://engine/wake",{method:"POST"}));
            engineWake=await response.json();
          }catch(error){
            engineWake={ok:false,error:error instanceof Error?error.message:"Engine wake request failed"};
          }
        }
        await audit(env.DB,"operator","RISK_SETTING_UPDATED",{key:setting.key,value:setting.value,enabled,engineWake});
        return json({ok:true,setting:{key:setting.key,value:setting.value,enabled},...(setting.key==="mode"?{engineWake}:{})});
      }
      if (request.method === "GET" && url.pathname === "/api/portfolio/snapshots") {
        const result = await env.DB.prepare("SELECT s.wallet_address,s.quote_mint,s.snapshot_at,s.equity_quote,s.native_sol,s.valuation_complete FROM trader_portfolio_snapshots s JOIN (SELECT wallet_address,quote_mint,MAX(snapshot_at) AS snapshot_at FROM trader_portfolio_snapshots GROUP BY wallet_address,quote_mint) latest ON latest.wallet_address=s.wallet_address AND latest.quote_mint=s.quote_mint AND latest.snapshot_at=s.snapshot_at ORDER BY s.snapshot_at DESC LIMIT 200").all();
        return json({items:result.results??[]});
      }
      if (request.method === "POST" && url.pathname === "/api/portfolio/snapshot") {
        if (!env.HELIUS_API_KEY) return json({error:"HELIUS_API_KEY is not configured"},503);
        const body = await request.json() as {walletAddress?:unknown};
        if (typeof body.walletAddress !== "string") return json({error:"walletAddress is required"},400);
        const watched = await env.DB.prepare("SELECT wallet_address FROM wallet_watchlist WHERE wallet_address=? AND status='active'").bind(body.walletAddress).first();
        if (!watched) return json({error:"Wallet must be in the active watchlist before snapshotting"},404);
        const quote = await env.DB.prepare("SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1").first<{value:string}>();
        if (!quote?.value) return json({error:"Configure base_quote_mint first"},409);
        const liquidity = await env.DB.prepare("SELECT value FROM risk_configuration WHERE key='minimum_token_liquidity_usd' AND enabled=1").first<{value:string}>();
        const result = await snapshotSourceWallet(env.DB,body.walletAddress,quote.value,env.HELIUS_API_KEY,env.JUPITER_API_KEY,Number(liquidity?.value??0));
        await audit(env.DB,"operator","PORTFOLIO_SNAPSHOT",result);
        return json({ok:true,result});
      }
      if (request.method === "GET" && url.pathname === "/api/portfolio/historical-equity") {
        const result = await env.DB.prepare("SELECT wallet_address,quote_mint,requested_at,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count,resolution,provider FROM historical_portfolio_equity ORDER BY checkpoint_at DESC LIMIT 200").all();
        return json({items:result.results??[]});
      }
      if (request.method === "POST" && url.pathname === "/api/portfolio/historical-equity") {
        if (!env.BIRDEYE_API_KEY) return json({error:"BIRDEYE_API_KEY is not configured"},503);
        const body = await request.json() as {walletAddress?:unknown;unixTime?:unknown};
        const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
        const unixTime = body.unixTime;
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress) || typeof unixTime !== "number" || !Number.isSafeInteger(unixTime) || unixTime <= 0) {
          return json({error:"A valid walletAddress and Unix-second unixTime are required"},400);
        }
        const watched = await env.DB.prepare("SELECT wallet_address FROM wallet_watchlist WHERE wallet_address=? AND status='active'").bind(walletAddress).first();
        if (!watched) return json({error:"Wallet must be in the active watchlist before historical valuation"},404);
        const quote = await env.DB.prepare("SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1").first<{value:string}>();
        if (!quote?.value) return json({error:"Configure base_quote_mint first"},409);
        const result = await snapshotHistoricalPortfolioEquity(env.DB,walletAddress,quote.value,env.BIRDEYE_API_KEY,unixTime);
        await audit(env.DB,"operator","HISTORICAL_PORTFOLIO_EQUITY",result);
        return json({ok:true,result});
      }
      if (request.method === "POST" && url.pathname === "/api/portfolio/equity") {
        if (!env.HELIUS_API_KEY) return json({error:"HELIUS_API_KEY is not configured"},503);
        const body = await request.json() as {walletAddress?:unknown};
        const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress)) return json({error:"A valid Solana walletAddress is required"},400);
        const setting = await env.DB.prepare("SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1").first<{value:string}>();
        if (!setting?.value) return json({error:"base_quote_mint must be configured before portfolio valuation"},409);
        try {
          const valuation = await getPortfolioEquity(
            walletAddress, setting.value,
            new HeliusDasClient({apiKey:env.HELIUS_API_KEY}),
            new JupiterPriceClient(env.JUPITER_API_KEY ? {apiKey:env.JUPITER_API_KEY} : {}),
            0, Date.now()
          );
          await audit(env.DB,"operator","PORTFOLIO_EQUITY_VALUED",{
            walletAddress,quoteMint:valuation.quoteMint,equityQuote:valuation.equityQuote,
            holdingCount:valuation.holdings.length,snapshotAt:valuation.snapshotAt
          });
          return json({ok:true,valuation});
        } catch (error) {
          if (error instanceof IncompletePortfolioValuationError) return json({ok:false,error:error.message,valuationComplete:false},422);
          throw error;
        }
      }
      if (request.method === "GET" && url.pathname === "/api/performance") {
        const result = await env.DB.prepare("SELECT wallet_address,quote_mint,window_start,window_end,completed_trades,wins,losses,win_rate,gross_pnl_quote,net_pnl_quote,fees_quote,profit_factor,max_drawdown_quote,max_drawdown_fraction,consecutive_losses,average_return_fraction FROM trader_quote_performance ORDER BY window_end DESC,net_pnl_quote DESC LIMIT 200").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "GET" && url.pathname === "/api/integrity") {
        const result = await env.DB.prepare("SELECT wallet_address,token_mint,status,reason,updated_at FROM position_integrity ORDER BY updated_at DESC LIMIT 200").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "POST" && url.pathname === "/api/analytics/rebuild") {
        const result = await rebuildWalletPositions(env.DB,undefined,env.BIRDEYE_API_KEY?{historicalPriceProvider:new BirdeyeHistoricalPriceClient({apiKey:env.BIRDEYE_API_KEY})}:{});
        const candidates = await refreshCandidateProfiles(env.DB);
        await audit(env.DB, "operator", "POSITION_REBUILD", {result,candidates});
        return json({ ok: true, result, candidates });
      }
      if (request.method === "GET" && url.pathname === "/api/engine/status") {
        const id = env.ENGINE.idFromName("primary");
        const response = await env.ENGINE.get(id).fetch(new Request("https://engine/status"));
        return new Response(response.body, { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
      if (request.method === "POST" && url.pathname === "/api/engine/start") {
        const id = env.ENGINE.idFromName("primary");
        const response = await env.ENGINE.get(id).fetch(new Request("https://engine/start", { method: "POST" }));
        const payload = await response.json() as unknown;
        await audit(env.DB, "operator", "BACKGROUND_INGESTION_START_REQUEST", payload);
        return json(payload, response.status);
      }
      if (request.method === "POST" && url.pathname === "/api/engine/stop") {
        const id = env.ENGINE.idFromName("primary");
        const response = await env.ENGINE.get(id).fetch(new Request("https://engine/stop", { method: "POST" }));
        const payload = await response.json() as unknown;
        await audit(env.DB, "operator", "BACKGROUND_INGESTION_STOP_REQUEST", payload);
        return json(payload, response.status);
      }
      if (request.method === "GET" && url.pathname === "/api/dashboard") {
        const [traders, candidates, positions, setting, modeSetting, quoteSetting] = await Promise.all([
          count(env.DB, "trader_profiles", "status = 'following'"),
          count(env.DB, "trader_profiles", "status = 'candidate'"),
          count(env.DB, "positions", "quantity > 0"),
          env.DB.prepare("SELECT value FROM app_settings WHERE key = 'trading_paused'").first<{value:string}>(),
          env.DB.prepare("SELECT value FROM risk_configuration WHERE key = 'mode' AND enabled=1").first<{value:string}>(),
          env.DB.prepare("SELECT value FROM risk_configuration WHERE key = 'base_quote_mint' AND enabled=1").first<{value:string}>()
        ]);
        let paperLedger:Awaited<ReturnType<typeof getPaperLedgerStatus>>|null=null;
        try{paperLedger=await getPaperLedgerStatus(env.DB);}catch(error){console.error("LONE_WOLF_PAPER_LEDGER_READ_FAILED",{message:error instanceof Error?error.message:"unknown"});}
        return json({
          mode: modeSetting?.value ?? "observe",
          baseQuoteMint: quoteSetting?.value ?? paperLedger?.quoteMint ?? null,
          tradingPaused: setting?.value !== "0",
          liveTradingEnabled: false,
          portfolioEquityQuote: paperLedger?.lastEquityQuote ?? null,
          dailyNetPnlQuote: paperLedger?.dailyNetPnlQuote ?? null,
          paperInitialCapitalQuote:paperLedger?.initialCapitalQuote ?? null,
          paperCashQuote:paperLedger?.cashQuote ?? null,
          paperRealizedPnlQuote:paperLedger?.realizedPnlQuote ?? null,
          paperUnrealizedPnlQuote:paperLedger?.unrealizedPnlQuote ?? null,
          paperNetPnlQuote:paperLedger?.netPnlQuote ?? null,
          paperFeesQuote:paperLedger?.feesQuote ?? null,
          paperMarkUpdatedAt:paperLedger?.riskMarkUpdatedAt ?? null,
          activeTraders: traders,
          candidateTraders: candidates,
          openPositions: positions
        });
      }
      if (request.method === "GET" && url.pathname === "/api/paper/signals") {
        try{
          const result=await env.DB.prepare("SELECT a.event_id,a.attempts,a.next_attempt_at,a.status,a.reason,a.updated_at,e.wallet_address,e.slot,e.event_index,e.payload_json FROM paper_signal_attempts a JOIN ingestion_events e ON e.event_id=a.event_id ORDER BY a.updated_at DESC LIMIT 50").all<{
            event_id:string;attempts:number;next_attempt_at:number;status:string;reason:string|null;updated_at:string;
            wallet_address:string;slot:number;event_index:number;payload_json:string
          }>();
          const items=(result.results??[]).map(row=>{
            let side="unknown",tokenMint="unknown";
            try{const event=JSON.parse(row.payload_json);side=typeof event.side==="string"?event.side:"unknown";tokenMint=typeof event.tokenMint==="string"?event.tokenMint:"unknown";}catch{}
            return {eventId:row.event_id,walletAddress:row.wallet_address,slot:row.slot,eventIndex:row.event_index,
              side,tokenMint,attempts:row.attempts,nextAttemptAt:row.next_attempt_at,status:row.status,
              reason:row.reason,updatedAt:row.updated_at};
          });
          return json({items});
        }catch(error){return json({items:[],error:error instanceof Error?error.message:"Paper signal history unavailable"});}
      }
      if (request.method === "GET" && url.pathname === "/api/paper/disqualification-exits") {
        try {
          const result=await env.DB.prepare("SELECT trader_address,token_mint,quote_mint,status,attempts,next_attempt_at,reason,updated_at FROM paper_disqualification_exits ORDER BY updated_at DESC LIMIT 100").all();
          return json({items:result.results??[]});
        }catch(error){
          return json({items:[],error:error instanceof Error?error.message:"Disqualification exit history unavailable"});
        }
      }
      if (request.method === "GET" && url.pathname === "/api/paper/status") {
        try {
          const status=await getPaperLedgerStatus(env.DB);
          return json({ok:true,status});
        } catch(error) {
          return json({ok:false,error:error instanceof Error?error.message:"Paper ledger integrity check failed"});
        }
      }
      if (request.method === "GET" && url.pathname === "/api/paper/readiness") {
        let engineActive=false;
        try{
          const id=env.ENGINE.idFromName("primary");
          const response=await env.ENGINE.get(id).fetch(new Request("https://engine/status"));
          const status=await response.json() as {active?:boolean;lastDiscoveryError?:string|null;lastAutoMonitoringError?:string|null;lastBackfillError?:string|null;lastRebuildError?:string|null;lastCandidateRefreshError?:string|null;lastFollowingRebalanceError?:string|null;lastScheduleError?:string|null;lastAlarmError?:string|null;lastError?:string|null;lastPaperSignalError?:string|null;lastPaperRiskMarkError?:string|null;lastPaperDisqualificationExitError?:string|null};
          engineActive=response.ok&&status.active===true;
          const enginePipelineHealthy=[status.lastError,status.lastDiscoveryError,status.lastAutoMonitoringError,status.lastBackfillError,status.lastRebuildError,status.lastCandidateRefreshError,status.lastFollowingRebalanceError,status.lastScheduleError,status.lastAlarmError,status.lastPaperSignalError,status.lastPaperRiskMarkError,status.lastPaperDisqualificationExitError].every(error=>!error);
          const report=await evaluatePaperReadiness(env.DB,{heliusApiKeyConfigured:!!env.HELIUS_API_KEY,jupiterApiKeyConfigured:!!env.JUPITER_API_KEY,birdeyeApiKeyConfigured:!!env.BIRDEYE_API_KEY,engineActive,enginePipelineHealthy});
          return json(report);
        }catch{
          const report=await evaluatePaperReadiness(env.DB,{heliusApiKeyConfigured:!!env.HELIUS_API_KEY,jupiterApiKeyConfigured:!!env.JUPITER_API_KEY,birdeyeApiKeyConfigured:!!env.BIRDEYE_API_KEY,engineActive:false,enginePipelineHealthy:false});
          return json(report);
        }
      }
      if (request.method === "GET" && url.pathname === "/api/discovery/wallets") {
        const cutoff=Math.floor(Date.now()/1000)-24*60*60;
        const result = await env.DB.prepare("SELECT d.wallet_address,COUNT(DISTINCT d.program_id) AS program_count,COUNT(DISTINCT d.signature) AS swap_count,COUNT(DISTINCT date(d.block_time,'unixepoch')) AS active_days,SUM(CASE WHEN d.block_time>=? THEN 1 ELSE 0 END) AS swaps_last_24h,MIN(d.block_time) AS first_seen,MAX(d.block_time) AS last_seen,MAX(CASE WHEN w.status='active' THEN 1 ELSE 0 END) AS is_monitored FROM wallet_discovery_evidence d LEFT JOIN wallet_watchlist w ON w.wallet_address=d.wallet_address GROUP BY d.wallet_address ORDER BY swap_count DESC,active_days DESC,last_seen DESC LIMIT 200").bind(cutoff).all();
        return json({items:result.results??[]});
      }
      if (request.method === "POST" && url.pathname === "/api/discovery/scan") {
        if (!env.HELIUS_API_KEY) return json({error:"HELIUS_API_KEY is not configured"},503);
        const body = await request.json().catch(() => ({})) as {maxPagesPerProgram?:number;maxScannedTransactions?:number};
        const maxPagesPerProgram = body.maxPagesPerProgram ?? 1;
        const maxScannedTransactions = body.maxScannedTransactions ?? 2000;
        try {
          const result = await runProgramWalletDiscovery(env.DB,env.HELIUS_API_KEY,Math.floor(Date.now()/1000),maxPagesPerProgram,maxScannedTransactions);
          await audit(env.DB,"operator","HELIUS_PROGRAM_WALLET_DISCOVERY",result);
          return json({ok:true,result});
        } catch (error) {
          const raw = error instanceof Error ? error.message : "Helius discovery request failed";
          const safe = raw.replace(/api-key=[^& ]+/gi,"api-key=[redacted]").replace(/Bearer +[^ ]+/gi,"Bearer [redacted]").slice(0,240);
          console.error("LONE_WOLF_DISCOVERY_SCAN_FAILED", { name:error instanceof Error ? error.name : "Error", message:safe, at:new Date().toISOString() });
          return json({error:safe,code:"helius_discovery_failed"},502);
        }
      }
      if (request.method === "POST" && url.pathname === "/api/ingestion/backfill") {
        if (!env.HELIUS_API_KEY) return json({ error: "HELIUS_API_KEY is not configured" }, 503);
        const body = await request.json().catch(() => ({})) as { maxPagesPerWallet?: number };
        const maxPages = body.maxPagesPerWallet ?? 2;
        const result = await runWatchlistBackfill(env.DB, env.HELIUS_API_KEY, Math.floor(Date.now() / 1000), maxPages);
        await audit(env.DB, "operator", "HELIUS_BACKFILL_RUN", result);
        return json({ ok: true, result });
      }
      if (request.method === "GET" && url.pathname === "/api/watchlist") {
        const result = await env.DB.prepare("SELECT wallet_address,label,source,status,added_at,updated_at FROM wallet_watchlist ORDER BY added_at DESC LIMIT 200").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "POST" && url.pathname === "/api/watchlist") {
        const body = await request.json() as { address?: string; label?: string };
        const address = body.address?.trim() ?? "";
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return json({ error: "Invalid Solana wallet address format" }, 400);
        const label = (body.label ?? "").trim().slice(0, 48);
        await env.DB.prepare("INSERT INTO wallet_watchlist(wallet_address,label,source,status) VALUES(?,?,'operator','active') ON CONFLICT(wallet_address) DO UPDATE SET label=excluded.label,status='active',updated_at=datetime('now')")
          .bind(address, label || null).run();
        await audit(env.DB, "operator", "WALLET_ADDED_TO_DISCOVERY", { address, label });
        let engineWake:unknown=null;
        try{const id=env.ENGINE.idFromName("primary");const response=await env.ENGINE.get(id).fetch(new Request("https://engine/wake",{method:"POST"}));engineWake=await response.json();}
        catch(error){engineWake={ok:false,error:error instanceof Error?error.message:"Engine wake request failed"};}
        return json({ ok: true, message: "Wallet added to discovery queue.",engineWake });
      }
      if (request.method === "PATCH" && url.pathname === "/api/watchlist") {
        const body=await request.json() as {walletAddress?:unknown;status?:unknown};
        const walletAddress=typeof body.walletAddress==="string"?body.walletAddress.trim():"";
        const status=body.status;
        if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress))return json({error:"A valid Solana walletAddress is required"},400);
        if(status!=="active"&&status!=="paused"&&status!=="rejected")return json({error:"status must be active, paused, or rejected"},400);
        const existing=await env.DB.prepare("SELECT wallet_address FROM wallet_watchlist WHERE wallet_address=?").bind(walletAddress).first();
        if(!existing)return json({error:"Wallet is not in the watchlist"},404);
        let auditWarning:string|undefined;
        if(status==="active"){
          const transactionalDb=env.DB as typeof env.DB & {batch:(statements:Array<ReturnType<typeof env.DB.prepare>>)=>Promise<unknown[]>};
          await transactionalDb.batch([
            env.DB.prepare("UPDATE wallet_watchlist SET status=?,updated_at=datetime('now') WHERE wallet_address=?").bind(status,walletAddress),
            env.DB.prepare("INSERT INTO audit_log(actor,action,details_json) VALUES(?,?,?)").bind("operator","WALLET_WATCHLIST_STATUS_UPDATED",JSON.stringify({walletAddress,status}))
          ]);
        }else{
          await env.DB.prepare("UPDATE wallet_watchlist SET status=?,updated_at=datetime('now') WHERE wallet_address=?").bind(status,walletAddress).run();
          try{await audit(env.DB,"operator","WALLET_WATCHLIST_STATUS_UPDATED",{walletAddress,status});}
          catch(error){auditWarning=error instanceof Error?error.message:"Audit logging failed";}
        }
        let engineWake:unknown=null;
        try{
          const id=env.ENGINE.idFromName("primary");
          const response=await env.ENGINE.get(id).fetch(new Request("https://engine/wake",{method:"POST"}));
          engineWake=await response.json();
        }catch(error){
          engineWake={ok:false,error:error instanceof Error?error.message:"Engine wake request failed"};
        }
        return json({ok:true,walletAddress,status,engineWake,...(auditWarning?{auditWarning}:{})});
      }
      if (request.method === "GET" && url.pathname === "/api/traders") {
        const result = await env.DB.prepare("SELECT address,status,score,score_components_json,rolling_net_pnl,win_rate,completed_trades,consecutive_losses,disqualification_reason,qualification_status,qualification_reason,quote_mint,updated_at FROM trader_profiles ORDER BY CASE status WHEN 'following' THEN 0 WHEN 'candidate' THEN 1 ELSE 2 END, score DESC LIMIT 200").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "GET" && url.pathname === "/api/positions") {
        const result = await env.DB.prepare("SELECT trader_address,token_mint,quote_mint,quantity,average_cost_quote,cost_basis_quote,unrealized_pnl_quote,updated_at FROM positions WHERE quantity > 0 ORDER BY updated_at DESC LIMIT 200").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "GET" && url.pathname === "/api/events") {
        const result = await env.DB.prepare("SELECT actor,action,details_json,created_at FROM audit_log ORDER BY id DESC LIMIT 30").all();
        return json({ items: result.results ?? [] });
      }
      if (request.method === "POST" && url.pathname === "/api/control/stop") {
        await env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('trading_paused','1',datetime('now')) ON CONFLICT(key) DO UPDATE SET value='1',updated_at=datetime('now')").run();
        let auditWarning:string|null=null;
        try{await audit(env.DB,"operator","GLOBAL_STOP_ENGAGED",{});}
        catch(error){auditWarning=error instanceof Error?error.message:"Global-stop audit write failed";}
        let engineWake:unknown=null;
        try{const id=env.ENGINE.idFromName("primary");const response=await env.ENGINE.get(id).fetch(new Request("https://engine/wake",{method:"POST"}));engineWake=await response.json();}
        catch(error){engineWake={ok:false,error:error instanceof Error?error.message:"Engine wake request failed"};}
        return json({ ok: true, message: "Global stop engaged. New exposure is paused.",engineWake,...(auditWarning?{auditWarning}:{}) });
      }
      if (request.method === "POST" && url.pathname === "/api/control/resume") {
        const body = await request.json() as { confirmation?: string };
        if (body.confirmation !== "RESUME LONE WOLF") return json({ error: "Explicit confirmation phrase required" }, 400);
        const transactionalDb=env.DB as typeof env.DB & {batch:(statements:Array<ReturnType<typeof env.DB.prepare>>)=>Promise<unknown[]>};
        await transactionalDb.batch([
          env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('trading_paused','0',datetime('now')) ON CONFLICT(key) DO UPDATE SET value='0',updated_at=datetime('now')"),
          env.DB.prepare("INSERT INTO audit_log(actor,action,details_json) VALUES(?,?,?)").bind("operator","GLOBAL_STOP_CLEARED",JSON.stringify({liveExecutionAvailable:false}))
        ]);
        let engineWake:unknown=null;
        try{const id=env.ENGINE.idFromName("primary");const response=await env.ENGINE.get(id).fetch(new Request("https://engine/wake",{method:"POST"}));engineWake=await response.json();}
        catch(error){engineWake={ok:false,error:error instanceof Error?error.message:"Engine wake request failed"};}
        let modeValue="observe";
        try{modeValue=(await env.DB.prepare("SELECT value FROM risk_configuration WHERE key='mode' AND enabled=1").first<{value:string}>())?.value??"observe";}
        catch{modeValue="mode status unavailable";}
        return json({ ok: true, message: "Pause cleared in "+modeValue+" mode. Live execution remains unavailable.",engineWake });
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Internal error" }, 500);
    }
  }
};

async function authorize(request: Request, env: Env): Promise<{ok:true}|{ok:false;status:number;error:string}> {
  if (!env.ADMIN_TOKEN) return { ok: false, status: 503, error: "Operator access is not configured" };
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const [expectedHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.ADMIN_TOKEN)),
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(supplied))
  ]);
  const a = new Uint8Array(expectedHash), b = new Uint8Array(suppliedHash);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0 ? { ok: true } : { ok: false, status: 401, error: "Unauthorized" };
}

async function count(db: D1Database, table: "trader_profiles" | "positions", where: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS count FROM " + table + " WHERE " + where).first<{count:number}>();
  return row?.count ?? 0;
}
async function audit(db: D1Database, actor: string, action: string, details: unknown): Promise<void> {
  await db.prepare("INSERT INTO audit_log(actor,action,details_json) VALUES(?,?,?)")
    .bind(actor, action, JSON.stringify(details)).run();
}
