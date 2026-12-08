import {JupiterTokenClient} from "../providers/jupiter/token-client.js";
import {JupiterSwapQuoteClient} from "../providers/jupiter/swap-quote-client.js";
import {restorePaperRuntime,type PaperRuntime} from "./paper-runtime.js";
import {loadPaperRuntimeConfiguration,type PaperRuntimeConfiguration} from "./config-service.js";
import {JupiterPaperQuoteProvider} from "./jupiter-quote-provider.js";
import type {PaperD1Database} from "../storage/d1-paper-store.js";
interface ModeRow {value:string;enabled:number}
export interface PaperRuntimeContext {runtime:PaperRuntime;configuration:PaperRuntimeConfiguration;quotes:JupiterPaperQuoteProvider}
/** Creates a paper-only runtime. It refuses to initialize unless the operator explicitly selected paper mode. */
export async function createPaperRuntimeContext(db:PaperD1Database,jupiterApiKey?:string):Promise<PaperRuntimeContext>{
 const mode=await db.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<ModeRow>();
 if(!mode||mode.enabled!==1||mode.value!=="paper")throw new Error("Paper runtime initialization requires the explicit paper operating mode");
 const configuration=await loadPaperRuntimeConfiguration(db);
 const runtime=await restorePaperRuntime(db,configuration.initialCash);
 const tokens=new JupiterTokenClient(jupiterApiKey),quotes=new JupiterSwapQuoteClient(jupiterApiKey);
 return {runtime,configuration,quotes:new JupiterPaperQuoteProvider(tokens,quotes)};
}
