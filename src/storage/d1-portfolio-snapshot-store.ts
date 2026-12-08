import type {PortfolioEquitySnapshot,PortfolioHolding} from "../portfolio/portfolio-equity.js";
interface Statement {
 bind(...values:unknown[]):Statement;
 run():Promise<{meta?:{changes?:number}}>;
 first<T=Record<string,unknown>>():Promise<T|null>;
}
export interface PortfolioSnapshotDatabase {prepare(sql:string):Statement}
interface SnapshotRow {
 wallet_address:string;quote_mint:string;snapshot_at:number;equity_quote:number;
 native_sol:number;holdings_json:string;valuation_complete:number;
}
export interface StoredPortfolioSnapshot extends PortfolioEquitySnapshot {valuationComplete:true}

/** Immutable D1 snapshots; a conflicting value at the same wallet/quote/timestamp is rejected. */
export class D1PortfolioSnapshotStore {
 constructor(private readonly db:PortfolioSnapshotDatabase){}
 async save(snapshot:PortfolioEquitySnapshot):Promise<"inserted"|"existing">{
  if(snapshot.valuationComplete!==true)throw new Error("Only complete portfolio valuations can be persisted");
  if(!snapshot.walletAddress||!snapshot.quoteMint||!Number.isSafeInteger(snapshot.snapshotAt)||snapshot.snapshotAt<=0||
    !Number.isFinite(snapshot.equityQuote)||snapshot.equityQuote<=0||!Number.isFinite(snapshot.nativeSol)||snapshot.nativeSol<0){
   throw new Error("Portfolio snapshot contains invalid identity or numeric values");
  }
  const holdingsJson=JSON.stringify(snapshot.holdings);
  const result=await this.db.prepare(
   "INSERT OR IGNORE INTO trader_portfolio_snapshots(wallet_address,quote_mint,snapshot_at,equity_quote,native_sol,holdings_json,valuation_complete) VALUES(?,?,?,?,?,?,1)"
  ).bind(snapshot.walletAddress,snapshot.quoteMint,Math.floor(snapshot.snapshotAt/1000),snapshot.equityQuote,snapshot.nativeSol,holdingsJson).run();
  const stored=await this.db.prepare(
   "SELECT wallet_address,quote_mint,snapshot_at,equity_quote,native_sol,holdings_json,valuation_complete FROM trader_portfolio_snapshots WHERE wallet_address=? AND quote_mint=? AND snapshot_at=?"
  ).bind(snapshot.walletAddress,snapshot.quoteMint,Math.floor(snapshot.snapshotAt/1000)).first<SnapshotRow>();
  if(!stored)throw new Error("Portfolio snapshot was not persisted");
  if(stored.equity_quote!==snapshot.equityQuote||stored.native_sol!==snapshot.nativeSol||
    stored.holdings_json!==holdingsJson||stored.valuation_complete!==1){
   throw new Error("Portfolio snapshot timestamp already exists with different valuation data");
  }
  return (result.meta?.changes??0)>0?"inserted":"existing";
 }
 async getLatest(walletAddress:string,quoteMint:string):Promise<StoredPortfolioSnapshot|null>{
  const row=await this.db.prepare(
   "SELECT wallet_address,quote_mint,snapshot_at,equity_quote,native_sol,holdings_json,valuation_complete FROM trader_portfolio_snapshots WHERE wallet_address=? AND quote_mint=? AND valuation_complete=1 ORDER BY snapshot_at DESC LIMIT 1"
  ).bind(walletAddress,quoteMint).first<SnapshotRow>();
  return row?decode(row):null;
 }
 async getAtOrBefore(walletAddress:string,quoteMint:string,at:number,maxAgeMs:number):Promise<StoredPortfolioSnapshot|null>{
  if(!Number.isSafeInteger(at)||at<=0||!Number.isFinite(maxAgeMs)||maxAgeMs<0)throw new RangeError("Snapshot time and maxAgeMs must be valid");
  const row=await this.db.prepare(
   "SELECT wallet_address,quote_mint,snapshot_at,equity_quote,native_sol,holdings_json,valuation_complete FROM trader_portfolio_snapshots WHERE wallet_address=? AND quote_mint=? AND valuation_complete=1 AND snapshot_at<=? ORDER BY snapshot_at DESC LIMIT 1"
  ).bind(walletAddress,quoteMint,Math.floor(at/1000)).first<SnapshotRow>();
  if(!row||row.valuation_complete!==1||row.snapshot_at*1000>at||at-row.snapshot_at*1000>maxAgeMs)return null;
  return decode(row);
 }
}
function decode(row:SnapshotRow):StoredPortfolioSnapshot{
 const holdings=JSON.parse(row.holdings_json) as PortfolioHolding[];
 if(!Array.isArray(holdings)||row.valuation_complete!==1||!Number.isFinite(row.equity_quote)||row.equity_quote<=0){
  throw new Error("Stored portfolio snapshot is corrupt or incomplete");
 }
 return {walletAddress:row.wallet_address,quoteMint:row.quote_mint,equityQuote:row.equity_quote,
  nativeSol:row.native_sol,holdings,snapshotAt:row.snapshot_at*1000,valuationComplete:true};
}
