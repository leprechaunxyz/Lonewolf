import {describe,expect,it,vi} from "vitest";
import {loadPaperRuntimeConfiguration} from "../src/paper/config-service.js";
import type {PaperD1Database} from "../src/storage/d1-paper-store.js";
const rows=[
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
function database(resultRows:any[]){
 const db={prepare:vi.fn(()=>({bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:resultRows})}))} as unknown as PaperD1Database;
 return db;
}
describe("paper runtime configuration",()=>{
 it("loads explicit capital, quote, fees, slippage and quote limits",async()=>{
  const config=await loadPaperRuntimeConfiguration(database(rows));
  expect(config).toEqual({
   quoteMint:rows[0]!.value,initialCash:{[rows[0]!.value]:1000},
   execution:{maxQuoteAgeMs:5000,simulatedSlippageBps:75,feeBps:20,fixedFeeQuote:0.001,maxPriceImpactFraction:0.02},
   riskLimits:{maxDailyLossQuote:50,maxPortfolioDrawdownFraction:0.2,maxTotalOpenExposureQuote:500,maxTokenExposureQuote:100,maxTraderExposureQuote:200,maxPositionExposureQuote:50,minimumOperatingReserveQuote:100},
   sourceEquityMaxCheckpointAgeSeconds:300,maxSignalAgeSeconds:900,
   tokenSafetyPolicy:{jupiter:{requireVerified:true,minimumOrganicScore:60,minimumLiquidityUsd:50000,requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:25,rejectSuspiciousFlag:true},birdeye:{requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:25,rejectTransferFeeEnabled:true,rejectMutableMetadata:true}}
  });
 });
 it("refuses to start when any required setting is missing or disabled",async()=>{
  await expect(loadPaperRuntimeConfiguration(database(rows.slice(0,-1)))).rejects.toThrow("incomplete or disabled");
  const disabled=rows.map(r=>r.key==="paper_fee_bps"?{...r,enabled:0}:r);
  await expect(loadPaperRuntimeConfiguration(database(disabled))).rejects.toThrow("paper_fee_bps");
 });
 it("rejects corrupt stored values instead of applying defaults",async()=>{
  const invalid=rows.map(r=>r.key==="paper_max_quote_age_ms"?{...r,value:"999999"}:r);
  await expect(loadPaperRuntimeConfiguration(database(invalid))).rejects.toThrow("failed validation");
 });
});
