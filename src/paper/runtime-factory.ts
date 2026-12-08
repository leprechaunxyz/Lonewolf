import {JupiterTokenClient} from "../providers/jupiter/token-client.js";
import {JupiterSwapQuoteClient} from "../providers/jupiter/swap-quote-client.js";
import {BirdeyeTokenSecurityClient} from "../providers/birdeye/token-security-client.js";
import {PaperTokenSafetyService} from "./token-safety-service.js";
import {restorePaperRuntime,type PaperRuntime} from "./paper-runtime.js";
import {ensurePaperRuntimeBaseline} from "./baseline-service.js";
import {loadPaperRuntimeConfiguration,type PaperRuntimeConfiguration} from "./config-service.js";
import {JupiterPaperQuoteProvider} from "./jupiter-quote-provider.js";
import {BirdeyeHistoricalPriceClient} from "../providers/birdeye/historical-price-client.js";
import {HistoricalQuoteConverter} from "../analytics/historical-quote-converter.js";
import type {PaperD1Database} from "../storage/d1-paper-store.js";
interface ModeRow {value:string;enabled:number}
export interface PaperRuntimeContext {runtime:PaperRuntime;configuration:PaperRuntimeConfiguration;quotes:JupiterPaperQuoteProvider;tokenSafety:PaperTokenSafetyService;quoteConverter:HistoricalQuoteConverter}
/** Creates a paper-only runtime. It refuses to initialize unless the operator explicitly selected paper mode. */
export async function createPaperRuntimeContext(db:PaperD1Database,jupiterApiKey?:string,birdeyeApiKey?:string):Promise<PaperRuntimeContext>{
 const mode=await db.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<ModeRow>();
 if(!mode||mode.enabled!==1||mode.value!=="paper")throw new Error("Paper runtime initialization requires the explicit paper operating mode");
 if(!jupiterApiKey?.trim())throw new Error("JUPITER_API_KEY is required for paper quote pricing and token metadata");
 if(!birdeyeApiKey?.trim())throw new Error("BIRDEYE_API_KEY is required for paper token safety and event-time source equity");
 const configuration=await loadPaperRuntimeConfiguration(db);
 await ensurePaperRuntimeBaseline(db,{quoteMint:configuration.quoteMint,initialCapitalQuote:configuration.initialCash[configuration.quoteMint]!});
 const runtime=await restorePaperRuntime(db,configuration.initialCash);
 const tokens=new JupiterTokenClient(jupiterApiKey),quotes=new JupiterSwapQuoteClient(jupiterApiKey);
 const tokenSafety=new PaperTokenSafetyService(tokens,new BirdeyeTokenSecurityClient({apiKey:birdeyeApiKey}),configuration.tokenSafetyPolicy);
 const quoteConverter=new HistoricalQuoteConverter(db,new BirdeyeHistoricalPriceClient({apiKey:birdeyeApiKey}));
 return {runtime,configuration,quotes:new JupiterPaperQuoteProvider(tokens,quotes),tokenSafety,quoteConverter};
}
