export interface RebalanceCandidate {
 address:string;
 status:string;
 qualification_status:string|null;
 score:number|null;
 rolling_net_pnl:number|null;
 completed_trades:number|null;
 disqualified:number;
 history_complete:number;
}
export interface FollowingSelection {
 selected:string[];
 demoted:string[];
 eligible:number;
 maximum:number;
}
export function selectFollowingTraders(candidates:RebalanceCandidate[],maximum:number):FollowingSelection{
 if(!Number.isInteger(maximum)||maximum<1||maximum>20)throw new RangeError("max_active_traders must be an integer between 1 and 20");
 const unique=new Map<string,RebalanceCandidate>();
 for(const candidate of candidates){
  if(!candidate.address||unique.has(candidate.address))throw new Error("Candidate addresses must be non-empty and unique");
  unique.set(candidate.address,candidate);
 }
 const eligible=[...unique.values()].filter(candidate=>
  candidate.qualification_status==="qualified"&&candidate.disqualified===0&&candidate.history_complete===1&&
  Number.isFinite(candidate.score)&&Number.isFinite(candidate.rolling_net_pnl)&&
  Number.isInteger(candidate.completed_trades)&&candidate.completed_trades!>0
 ).sort((a,b)=>
  (b.score!-a.score!)||(b.rolling_net_pnl!-a.rolling_net_pnl!)||
  (b.completed_trades!-a.completed_trades!)||a.address.localeCompare(b.address)
 );
 const selected=eligible.slice(0,maximum).map(candidate=>candidate.address);
 const selectedSet=new Set(selected);
 const demoted=[...unique.values()].filter(candidate=>candidate.status==="following"&&!selectedSet.has(candidate.address)).map(candidate=>candidate.address);
 return {selected,demoted,eligible:eligible.length,maximum};
}
