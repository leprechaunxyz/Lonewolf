import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const token=process.env.CLOUDFLARE_API_TOKEN;
const accountId=process.env.CLOUDFLARE_ACCOUNT_ID;
const databaseId=process.env.CLOUDFLARE_D1_DATABASE_ID;
const engineNamespaceId=process.env.CLOUDFLARE_ENGINE_NAMESPACE_ID;
const workerName=process.env.CLOUDFLARE_WORKER_NAME||"lonewolf-operator";
const buildRoot=resolve(process.env.WORKER_BUILD_DIR||"dist/worker-build");
const mainModule="worker/index.js";
if(!token||!accountId||!databaseId||!engineNamespaceId)throw new Error("Cloudflare deployment requires API token, account ID, D1 ID and existing Durable Object namespace ID.");

async function api(path,options={}){
 const response=await fetch("https://api.cloudflare.com/client/v4"+path,{
  ...options,headers:{Authorization:"Bearer "+token,...(options.headers||{})}
 });
 const payload=await response.json().catch(()=>null);
 if(!response.ok||!payload?.success)throw new Error("Cloudflare API "+response.status+" "+path+": "+JSON.stringify(payload?.errors||payload));
 return payload;
}
async function collect(directory){
 const files=[];
 for(const entry of await readdir(directory,{withFileTypes:true})){
  const path=join(directory,entry.name);
  if(entry.isDirectory())files.push(...await collect(path));
  else if(entry.isFile()&&entry.name.endsWith(".js"))files.push(path);
 }
 return files;
}
function assertExistingBindings(settings){
 const bindings=settings?.result?.bindings||[];
 const d1=bindings.find(b=>b.name==="DB"&&b.type==="d1"&&(b.database_id===databaseId||b.id===databaseId));
 const engine=bindings.find(b=>b.name==="ENGINE"&&b.type==="durable_object_namespace"&&b.class_name==="LoneWolfEngine"&&b.namespace_id===engineNamespaceId);
 if(!d1||!engine)throw new Error("Refusing deployment: existing DB or Durable Object binding does not match the expected production resources.");
}
function assertObservability(settings){
 const o=settings?.result?.observability;
 if(!o?.enabled||!o?.redact_query_string||!o?.logs?.enabled||!o?.logs?.persist)throw new Error("Refusing deployment: expected Worker observability and query-string redaction are not enabled.");
}

function assertRequiredSecrets(response){
 const secrets=Array.isArray(response?.result)?response.result:[];
 const required=["ADMIN_TOKEN","HELIUS_API_KEY","JUPITER_API_KEY","BIRDEYE_API_KEY"];
 const missing=required.filter(name=>!secrets.some(secret=>secret.name===name&&secret.type==="secret_text"));
 if(missing.length)throw new Error("Refusing deployment: required Worker secrets are missing: "+missing.join(", "));
}
function assertRequiredSchema(schema){
 const tables=new Set((schema?.result?.[0]?.results||[]).map(row=>row.name));
 const required=["app_settings","audit_log","historical_event_time_equity","historical_portfolio_equity","historical_token_prices","historical_wallet_holdings","historical_wallet_snapshot_meta","ingestion_checkpoints","ingestion_events","market_price_snapshots","paper_disqualification_exits","paper_fills","paper_orders","paper_portfolio_state","paper_runtime_baseline","paper_signal_attempts","position_integrity","positions","profit_sweeps","risk_configuration","trade_ledger","trader_base_quote_performance","trader_base_quote_risk_state","trader_portfolio_snapshots","trader_profiles","trader_quote_performance","trader_risk_state","wallet_discovery_evidence","wallet_discovery_state","wallet_history_integrity","wallet_watchlist","webhook_inbox"];
 const missing=required.filter(name=>!tables.has(name));
 if(missing.length)throw new Error("Refusing deployment: required D1 tables are missing: "+missing.join(", "));
 const performanceTable=(schema?.result?.[0]?.results||[]).find(row=>row.name==="trader_base_quote_performance");
 const definition=String(performanceTable?.sql||"").replace(/\s+/g," ").toLowerCase();
 if(!definition.includes("max_drawdown_fraction real not null default 0 check (max_drawdown_fraction >= 0)")||definition.includes("max_drawdown_fraction <= 1"))throw new Error("Refusing deployment: trader_base_quote_performance still caps drawdown fractions at 100%; apply migration 0019.");
 const profileTable=(schema?.result?.[0]?.results||[]).find(row=>row.name==="trader_profiles");
 const profileDefinition=String(profileTable?.sql||"").replace(/\s+/g," ").toLowerCase();
 if(!profileDefinition.includes("score_components_json text"))throw new Error("Refusing deployment: trader_profiles is missing score_components_json; apply migration 0020.");
}

const settingsPath="/accounts/"+accountId+"/workers/scripts/"+workerName+"/settings";
const secretsPath="/accounts/"+accountId+"/workers/scripts/"+workerName+"/secrets";
const scriptSettingsPath="/accounts/"+accountId+"/workers/scripts/"+workerName+"/script-settings";
const d1Path="/accounts/"+accountId+"/d1/database/"+databaseId+"/query";

// This deployment path updates code only. Refuse to deploy if the live database is not in the safe observe/paused state.
const preflight=await api(d1Path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
 sql:"SELECT key,value FROM risk_configuration WHERE key='mode' UNION ALL SELECT key,value FROM app_settings WHERE key IN ('trading_paused','live_trading_enabled')"
})});
const rows=preflight.result?.[0]?.results||[];
const mode=rows.find(row=>row.key==="mode")?.value||"observe";
const paused=rows.find(row=>row.key==="trading_paused")?.value;
const liveEnabled=rows.find(row=>row.key==="live_trading_enabled")?.value;
if(mode!=="observe"||paused!=="1"||liveEnabled!=="0")throw new Error("Refusing deployment: production must be in observe mode, global stop engaged, and live_trading_enabled=0.");
const schema=await api(d1Path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({sql:"SELECT name,sql FROM sqlite_master WHERE type='table'"})});
assertRequiredSchema(schema);

const before=await api(settingsPath);
assertExistingBindings(before);
const secretsBefore=await api(secretsPath);
assertRequiredSecrets(secretsBefore);
const observabilityBefore=await api(scriptSettingsPath);
assertObservability(observabilityBefore);

const files=await collect(buildRoot);
if(!files.some(path=>relative(buildRoot,path).split(sep).join("/")===mainModule))throw new Error("Compiled Worker entry module is missing: "+mainModule);
const form=new FormData();
form.append("metadata",new Blob([JSON.stringify({main_module:mainModule})],{type:"application/json"}),"metadata.json");
for(const path of files){
 const moduleName=relative(buildRoot,path).split(sep).join("/");
 form.append(moduleName,new Blob([await readFile(path)],{type:"application/javascript+module"}),moduleName);
}
const uploaded=await api("/accounts/"+accountId+"/workers/scripts/"+workerName+"/content",{method:"PUT",body:form});
const after=await api(settingsPath);
assertExistingBindings(after);
const secretsAfter=await api(secretsPath);
assertRequiredSecrets(secretsAfter);
const observabilityAfter=await api(scriptSettingsPath);
assertObservability(observabilityAfter);

process.stdout.write(JSON.stringify({
 ok:true,worker:workerName,mainModule,moduleCount:files.length,
 uploadedVersion:uploaded.result?.id||uploaded.result?.etag||null,
 mode,globalStopEngaged:true,liveTradingEnabled:false,
 d1BindingPreserved:true,durableObjectBindingPreserved:true,
 observabilityPreserved:true,requiredSecretsVerified:true,requiredSchemaVerified:true,publicRoutingChanged:false,secretsChanged:false
},null,2)+"\n");
