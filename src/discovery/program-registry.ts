export interface SolanaSwapProgram {
 id:string;
 name:"jupiter"|"dflow"|"pump_fun";
 instructions?:string[];
}
export const SOLANA_SWAP_PROGRAMS:readonly SolanaSwapProgram[]=[
 {id:"JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",name:"jupiter",instructions:["route","shared_accounts_route","route_v2","shared_accounts_route_v2"]},
 {id:"DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH",name:"dflow"},
 {id:"6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",name:"pump_fun",instructions:["buy","buy_exact_sol_in","buy_v2","buy_exact_quote_in_v2","sell","sell_v2"]}
];
