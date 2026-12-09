import {beforeEach,describe,expect,it,vi} from "vitest";
const execute=vi.hoisted(()=>vi.fn());
vi.mock("../src/paper/copy-execution-service.js",()=>({executePaperCopyPlan:execute}));
import {processDisqualificationExits} from "../src/paper/disqualification-exit-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

function database(options:{disqualified?:string[];pending?:any[]}={}){
 const calls:Array<{sql:string;args:unknown[]}>=[];
 const db={prepare:(sql:string)=>{
  let args:unknown[]=[];
  return {bind(...values:unknown[]){args=values;return this;},
   async first<T>():Promise<T|null>{if(sql.includes("risk_configuration"))return {value:"paper",enabled:1} as T;return null;},
   async all<T>(){if(sql.includes("trader_base_quote_risk_state"))return {results:(options.disqualified??["trader"]).map(wallet_address=>({wallet_address})) as T[]};if(sql.includes("paper_disqualification_exits WHERE status='retry'"))return {results:(options.pending??[{trader_address:"trader",token_mint:"TOKEN",quote_mint:"USDC",attempts:0,status:"retry"}]) as T[]};return {results:[] as T[]};},
   async run(){calls.push({sql,args});return {meta:{changes:1}};}
  };
 }} as unknown as D1QueryBinding;
 return {db,calls};
}
function context(){
 const position={traderAddress:"trader",tokenMint:"TOKEN",quoteMint:"USDC",quantity:4,costBasisQuote:20,averageCostQuote:5};
 return {runtime:{poisoned:false,executor:{snapshot:()=>({traderPositions:[position]})}},configuration:{quoteMint:"USDC",execution:{maxQuoteAgeMs:5000,simulatedSlippageBps:50,feeBps:10,fixedFeeQuote:0.001,maxPriceImpactFraction:0.05}},quotes:{},tokenSafety:{}} as any;
}
describe("paper disqualification exits",()=>{
 beforeEach(()=>execute.mockReset());
 it("sells the full trader-attributed position and records completion",async()=>{
  execute.mockResolvedValue({status:"filled",fill:{tokenQuantity:4}});
  const {db,calls}=database();
  const result=await processDisqualificationExits({db,context:context(),nowMs:1_700_000_000_000});
  expect(result).toMatchObject({enabled:true,scanned:1,filled:1,retried:0});
  expect(execute).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),expect.objectContaining({
   traderAddress:"trader",tokenMint:"TOKEN",plan:{action:"sell",tokenQuantity:4,sourceExitFraction:1}
  }),expect.anything());
  expect(calls.some(call=>call.sql.includes("SET status='completed'"))).toBe(true);
 });
 it("retains failed exits for bounded exponential retry",async()=>{
  execute.mockResolvedValue({status:"skipped",reason:"Jupiter quote unavailable"});
  const {db,calls}=database();
  const result=await processDisqualificationExits({db,context:context(),nowMs:1_700_000_000_000});
  expect(result.retried).toBe(1);
  expect(result.errors[0]?.error).toBe("disqualification_exit_skipped:Jupiter quote unavailable");
  const retry=calls.find(call=>call.sql.includes("SET attempts=?"));
  expect(retry?.args[0]).toBe(1);
  expect(retry?.args[1]).toBe(1_700_000_030);
 });
 it("does not initialize exits outside explicitly enabled paper mode",async()=>{
  const {db}=database();
  const wrapped={...db,prepare:(sql:string)=>{const statement=db.prepare(sql);if(sql.includes("risk_configuration"))return {...statement,first:async()=>({value:"observe",enabled:1})};return statement;}} as any;
  const result=await processDisqualificationExits({db:wrapped,context:context(),nowMs:1_700_000_000_000});
  expect(result.enabled).toBe(false);
  expect(execute).not.toHaveBeenCalled();
 });
});
