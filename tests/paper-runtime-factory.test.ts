import {describe,expect,it,vi} from "vitest";
import {createPaperRuntimeContext} from "../src/paper/runtime-factory.js";
import type {PaperD1Database} from "../src/storage/d1-paper-store.js";
const configRows=[
 {key:"base_quote_mint",value:"So11111111111111111111111111111111111111112",enabled:1},
 {key:"paper_initial_capital_quote",value:"1000",enabled:1},
 {key:"paper_max_quote_age_ms",value:"5000",enabled:1},
 {key:"paper_max_signal_age_seconds",value:"900",enabled:1},
 {key:"paper_simulated_slippage_bps",value:"75",enabled:1},
 {key:"paper_fee_bps",value:"20",enabled:1},
 {key:"paper_fixed_fee_quote",value:"0.001",enabled:1},
 {key:"paper_max_price_impact_fraction",value:"0.02",enabled:1},
 {key:"paper_source_equity_max_checkpoint_age_seconds",value:"300",enabled:1},
 {key:"max_daily_loss_quote",value:"50",enabled:1},
 {key:"max_portfolio_drawdown_fraction",value:"0.2",enabled:1},
 {key:"max_total_open_exposure_quote",value:"500",enabled:1},
 {key:"max_token_exposure_quote",value:"100",enabled:1},
 {key:"max_trader_exposure_quote",value:"200",enabled:1},
 {key:"max_position_exposure_quote",value:"50",enabled:1},
 {key:"minimum_operating_reserve_quote",value:"100",enabled:1},
 {key:"require_verified_tokens",value:"true",enabled:1},
 {key:"minimum_token_organic_score",value:"60",enabled:1},
 {key:"minimum_token_liquidity_usd",value:"50000",enabled:1},
 {key:"require_mint_authority_disabled",value:"true",enabled:1},
 {key:"require_freeze_authority_disabled",value:"true",enabled:1},
 {key:"maximum_top_holders_percentage",value:"25",enabled:1},
 {key:"reject_provider_suspicious_flag",value:"true",enabled:1},
 {key:"reject_transfer_fee_enabled",value:"true",enabled:1},
 {key:"reject_mutable_metadata",value:"true",enabled:1}
];
function database(mode:string){
 let baseline:any=null;
 return {prepare:(sql:string)=>{
  let args:unknown[]=[];
  const statement:any={
   bind(...values:unknown[]){args=values;return statement;},
   first:vi.fn().mockImplementation(async()=>{
    if(sql.includes("key='mode'"))return {value:mode,enabled:1};
    if(sql.includes("FROM paper_runtime_baseline"))return baseline;
    if(sql.includes("COUNT(*) AS count FROM paper_fills"))return {count:0};
    return null;
   }),
   all:vi.fn().mockResolvedValue({results:sql.includes("risk_configuration")?configRows:[]}),
   run:vi.fn().mockImplementation(async()=>{
    if(sql.includes("INSERT OR IGNORE INTO paper_runtime_baseline"))baseline={quote_mint:args[0],initial_capital_quote:args[1]};
    return {meta:{changes:0}};
   })
  };
  return statement;
 }} as unknown as PaperD1Database;
}
describe("paper runtime factory",()=>{
 it("refuses to initialize outside explicit paper mode",async()=>{
  await expect(createPaperRuntimeContext(database("observe"))).rejects.toThrow("explicit paper operating mode");
 });
 it("restores the durable paper ledger and creates quote-only clients in paper mode",async()=>{
  const context=await createPaperRuntimeContext(database("paper"),"jupiter-secret","birdeye-secret");
  expect(context.configuration.quoteMint).toBe(configRows[0]!.value);
  expect(context.runtime.executor.snapshot().cashByMint[configRows[0]!.value]).toBe(1000);
  expect(context.runtime.poisoned).toBe(false);
  expect(context.tokenSafety).toBeDefined();
 });

 it("requires the Jupiter API key before initializing paper quote clients",async()=>{
  await expect(createPaperRuntimeContext(database("paper"),undefined,"birdeye-secret")).rejects.toThrow("JUPITER_API_KEY");
 });
});
