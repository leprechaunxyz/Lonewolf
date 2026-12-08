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
function numberValue(value:unknown):number|undefined{
 if(typeof value==="number"&&Number.isFinite(value))return value;
 if(typeof value==="string"&&value.trim()!==""){const parsed=Number(value);if(Number.isFinite(parsed))return parsed;}
 return undefined;
}
function isAddress(value:string):boolean{return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);}
function isRecord(value:unknown):value is Record<string,unknown>{return typeof value==="object"&&value!==null&&!Array.isArray(value);}
