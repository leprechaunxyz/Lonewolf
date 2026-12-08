import {describe,expect,it,vi} from "vitest";
import {BirdeyeEventTimeSourceEquityService} from "../src/paper/event-time-source-equity-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
import type {BirdeyeWalletNetWorthSnapshot} from "../src/providers/birdeye/wallet-net-worth-client.js";
import type {BirdeyeHistoricalPrice} from "../src/providers/birdeye/historical-price-client.js";
function memoryDb(){
 const events=new Map<string,any>(),meta=new Map<string,any>(),holdings=new Map<string,any>(),prices=new Map<string,any>();
 const key=(...v:unknown[])=>v.join("|");
 const db={prepare:(sql:string)=>{
  let args:unknown[]=[];
  return {
   bind(...values:unknown[]){args=values;return this},
   async first<T>():Promise<T|null>{
    if(sql.includes("FROM historical_event_time_equity"))return (events.get(key(...args))??null) as T|null;
    if(sql.includes("FROM historical_wallet_snapshot_meta"))return (meta.get(key(...args))??null) as T|null;
    if(sql.includes("FROM historical_wallet_holdings"))return (holdings.get(key(...args))??null) as T|null;
    if(sql.includes("FROM historical_token_prices"))return (prices.get(key(...args))??null) as T|null;
    return null;
   },
   async run(){
    if(sql.includes("INSERT OR IGNORE INTO historical_wallet_snapshot_meta"))meta.set(key(args[0],args[1]),{total_value_usd:args[2],asset_count:args[3],holdings_complete:1});
    if(sql.includes("INSERT OR IGNORE INTO historical_wallet_holdings"))holdings.set(key(args[0],args[1],args[2]),{token_mint:args[2],quantity:args[3],price_usd_at_checkpoint:args[4],value_usd:args[5]});
    if(sql.includes("INSERT OR IGNORE INTO historical_token_prices"))prices.set(key(args[0],args[1]),{price_usd:args[2]});
    if(sql.includes("INSERT OR IGNORE INTO historical_event_time_equity"))events.set(key(args[0],args[1],args[2]),{event_time:args[3],checkpoint_at:args[4],total_value_usd:args[5],quote_price_usd:args[6],equity_quote:args[7],asset_count:args[8]});
    return {meta:{changes:1}};
   },
   async all<T>(){return {results:[]} as {results?:T[]}}
  };
 }} as unknown as D1QueryBinding;
 return {db,events,meta,holdings,prices};
}
const eventTime=1_700_000_100,checkpointAt=Math.floor(eventTime/3600)*3600;
const snapshot:BirdeyeWalletNetWorthSnapshot={walletAddress:"trader",checkpointAt,requestedAt:eventTime,resolution:"1h",totalValueUsd:70,assetCount:3,holdings:[
 {mint:"TOKEN",quantity:10,priceUsdAtCheckpoint:1,valueUsd:10},
 {mint:"USDC",quantity:50,priceUsdAtCheckpoint:1,valueUsd:50},
 {mint:"SOLMINT",quantity:2,priceUsdAtCheckpoint:5,valueUsd:10}
],holdingsComplete:true,provider:"birdeye"};
function makeService(db:D1QueryBinding,complete=true){
 const netWorth={getHourlyNetWorthUsd:vi.fn().mockResolvedValue({...snapshot,holdingsComplete:complete})};
 const prices={getHistoricalPriceUsd:vi.fn(async(mint:string,time:number)=>({mint,requestedAt:time,priceUsd:mint==="USDC"?1:mint==="TOKEN"?2:6,provider:"birdeye"} as BirdeyeHistoricalPrice))};
 return {service:new BirdeyeEventTimeSourceEquityService(db,netWorth,prices),netWorth,prices};
}
const request={walletAddress:"trader",quoteMint:"USDC",signature:"signature",eventTime,maxCheckpointAgeSeconds:3600};
describe("Birdeye event-time source equity",()=>{
 it("reprices checkpoint holdings at the source event time and caches immutable results",async()=>{
  const memory=memoryDb(),{service,netWorth,prices}=makeService(memory.db);
  const result=await service.resolve(request,1_700_000_200);
  expect(result).toMatchObject({walletAddress:"trader",quoteMint:"USDC",signature:"signature",checkpointAt,checkpointAgeSeconds:eventTime-checkpointAt,totalValueUsd:82,quotePriceUsd:1,equityQuote:82,assetCount:3,resolution:"hourly_balances_repriced_at_event"});
  expect(prices.getHistoricalPriceUsd).toHaveBeenCalledTimes(3);
  const cached=await service.resolve(request,1_700_000_200);
  expect(cached).toEqual(result);
  expect(netWorth.getHourlyNetWorthUsd).toHaveBeenCalledOnce();
  expect(prices.getHistoricalPriceUsd).toHaveBeenCalledTimes(3);
  expect(memory.holdings.size).toBe(3);
 });
 it("fails closed on incomplete holdings and over-age hourly checkpoints",async()=>{
  const memory=memoryDb(),incomplete=makeService(memory.db,false);
  await expect(incomplete.service.resolve(request,1_700_000_200)).rejects.toThrow("inventory is incomplete");
  expect(incomplete.prices.getHistoricalPriceUsd).not.toHaveBeenCalled();
  const stale=makeService(memoryDb().db);
  await expect(stale.service.resolve({...request,maxCheckpointAgeSeconds:60},1_700_000_200)).rejects.toThrow("maximum age");
  expect(stale.netWorth.getHourlyNetWorthUsd).not.toHaveBeenCalled();
 });
 it("rejects conflicting cached event-time equity",async()=>{
  const memory=memoryDb();
  memory.events.set("trader|USDC|signature",{event_time:eventTime+1,checkpoint_at:checkpointAt,total_value_usd:82,quote_price_usd:1,equity_quote:122,asset_count:3});
  const {service,netWorth}=makeService(memory.db);
  await expect(service.resolve(request,1_700_000_200)).rejects.toThrow("corrupt or conflicts");
  expect(netWorth.getHourlyNetWorthUsd).not.toHaveBeenCalled();
 });
});
