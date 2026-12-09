import type {SolanaSwapProgram} from "./program-registry.js";
export interface DiscoveredWalletEvidence {
 walletAddress:string;
 programId:string;
 signature:string;
 timestamp:number;
 tokenMints:string[];
}
const USER_SIGNER_ROLES=new Set(["user_transfer_authority","user","trader","wallet","owner","authority"]);
export function extractSwapWalletEvidence(raw:unknown,program:SolanaSwapProgram):DiscoveredWalletEvidence[]{
 if(!isRecord(raw))return [];
 const parsed=isRecord(raw.parsed)?raw.parsed:raw;
 const summary=isRecord(parsed.summary)?parsed.summary:{};
 const summaryType=typeof summary.type==="string"?summary.type:typeof parsed.type==="string"?parsed.type:"";
 const instructions=Array.isArray(parsed.instructions)?parsed.instructions:[];
 const instructionNames:string[]=[];
 const signers=new Set<string>();
 for(const instruction of instructions){
  if(!isRecord(instruction))continue;
  if(typeof instruction.instructionName==="string")instructionNames.push(instruction.instructionName.toLowerCase());
  const decoded=isRecord(instruction.decoded)?instruction.decoded:{};
  const accounts=Array.isArray(decoded.accounts)?decoded.accounts:[];
  for(const account of accounts){
   if(!isRecord(account)||account.isSigner!==true||typeof account.pubkey!=="string"||typeof account.name!=="string")continue;
   if(USER_SIGNER_ROLES.has(account.name.toLowerCase()))signers.add(account.pubkey);
  }
 }
 const recognizedInstruction=program.instructions?.some(name=>instructionNames.includes(name.toLowerCase()))??false;
 if(!summaryType.toLowerCase().includes("swap")&&!recognizedInstruction)return [];
 const signature=typeof raw.signature==="string"?raw.signature:typeof parsed.signature==="string"?parsed.signature:"";
 const timestamp=numberValue(parsed.timestamp)??numberValue(parsed.blockTime)??numberValue(raw.timestamp);
 if(!signature||timestamp===undefined||!Number.isSafeInteger(timestamp)||timestamp<=0)return [];
 if(typeof parsed.feePayer==="string")signers.add(parsed.feePayer);
 const mints=new Set<string>();
 const parsedData=isRecord(summary.parsedData)?summary.parsedData:{};
 for(const key of ["input_mint","output_mint","inputMint","outputMint"]){
  const value=parsedData[key];if(typeof value==="string"&&isAddress(value))mints.add(value);
 }
 if(Array.isArray(parsed.tokenTransfers)){
  for(const transfer of parsed.tokenTransfers){
   if(isRecord(transfer)&&typeof transfer.mint==="string"&&isAddress(transfer.mint))mints.add(transfer.mint);
  }
 }
 const tokenMints=[...mints].sort();
 return [...signers].filter(isAddress).filter(wallet=>wallet!==program.id).map(wallet=>({
  walletAddress:wallet,programId:program.id,signature,timestamp,tokenMints
 }));
}
/**
 * Fallback parser for standard Solana JSON-RPC getTransaction(jsonParsed)
 * responses. The transaction is already scoped to the swap program by
 * getSignaturesForAddress(programId), so only signer-owned token balance
 * changes are promoted as trader evidence.
 */
export function extractRpcSwapWalletEvidence(
 raw:unknown,
 program:SolanaSwapProgram
):DiscoveredWalletEvidence[]{
 if(!isRecord(raw)||!isRecord(raw.transaction))return [];
 const transaction=raw.transaction;
 const meta=isRecord(transaction.meta)?transaction.meta:{};
 if(meta.err!==null)return [];
 const tx=isRecord(transaction.transaction)?transaction.transaction:{};
 const message=isRecord(tx.message)?tx.message:{};
 const accountKeys=Array.isArray(message.accountKeys)?message.accountKeys:[];
 const signers=new Set<string>();
 for(const key of accountKeys){
  if(isRecord(key)&&key.signer===true&&typeof key.pubkey==="string"&&isAddress(key.pubkey))signers.add(key.pubkey);
 }
 if(signers.size===0)return [];
 const balances=new Map<string,bigint>();
 const mintsByOwner=new Map<string,Set<string>>();
 const apply=(entries:unknown,sign:number)=>{
  if(!Array.isArray(entries))return;
  for(const entry of entries){
   if(!isRecord(entry)||typeof entry.owner!=="string"||!isAddress(entry.owner)||typeof entry.mint!=="string"||!isAddress(entry.mint))continue;
   const amount=isRecord(entry.uiTokenAmount)?entry.uiTokenAmount.amount:undefined;
   if(typeof amount!=="string"||!/^\\d+$/.test(amount))continue;
   const key=entry.owner+"|"+entry.mint;
   balances.set(key,(balances.get(key)??0n)+BigInt(amount)*BigInt(sign));
   const ownerMints=mintsByOwner.get(entry.owner)??new Set<string>();
   ownerMints.add(entry.mint);
   mintsByOwner.set(entry.owner,ownerMints);
  }
 };
 apply(meta.preTokenBalances,-1);
 apply(meta.postTokenBalances,1);
 const signature=typeof raw.signature==="string"?raw.signature:
  Array.isArray(tx.signatures)&&typeof tx.signatures[0]==="string"?tx.signatures[0]:"";
 const timestamp=numberValue(transaction.blockTime)??numberValue(raw.blockTime);
 if(!signature||timestamp===undefined||!Number.isSafeInteger(timestamp)||timestamp<=0)return [];
 const changedByOwner=new Map<string,Set<string>>();
 for(const [key,delta] of balances){
  if(delta===0n)continue;
  const separator=key.indexOf("|");
  const owner=key.slice(0,separator);
  const mint=key.slice(separator+1);
  const changed=changedByOwner.get(owner)??new Set<string>();
  changed.add(mint);
  changedByOwner.set(owner,changed);
 }
 const evidence:DiscoveredWalletEvidence[]=[];
 for(const [owner,mints] of changedByOwner){
  if(!signers.has(owner)||owner===program.id)continue;
  evidence.push({walletAddress:owner,programId:program.id,signature,timestamp,tokenMints:[...mints].sort()});
 }
 return evidence;
}

function numberValue(value:unknown):number|undefined{
 if(typeof value==="number"&&Number.isFinite(value))return value;
 if(typeof value==="string"&&value.trim()!==""){const parsed=Number(value);if(Number.isFinite(parsed))return parsed;}
 return undefined;
}
function isAddress(value:string):boolean{return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);}
function isRecord(value:unknown):value is Record<string,unknown>{return typeof value==="object"&&value!==null&&!Array.isArray(value);}
