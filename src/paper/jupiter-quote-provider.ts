import {JupiterTokenClient} from "../providers/jupiter/token-client.js";
import {JupiterSwapQuoteClient} from "../providers/jupiter/swap-quote-client.js";
export interface PaperMarketQuoteRequest {
 side:"buy"|"sell";
 tokenMint:string;
 quoteMint:string;
 amount:number;
}
export interface PaperMarketQuote {
 side:"buy"|"sell";tokenMint:string;quoteMint:string;
 referencePriceQuotePerToken:number;quoteTimestamp:number;receivedAt:number;
 priceImpactFraction:number|null;provider:"jupiter";
}
/** Quote-only adapter. It never requests a taker transaction, signs, or broadcasts. */
export class JupiterPaperQuoteProvider {
 private readonly tokenCache=new Map<string,Promise<Awaited<ReturnType<JupiterTokenClient["getTokenByMint"]>>>>();
 constructor(private readonly tokens:JupiterTokenClient,private readonly quotes:JupiterSwapQuoteClient){}
 private getToken(mint:string):Promise<Awaited<ReturnType<JupiterTokenClient["getTokenByMint"]>>>{
  const cached=this.tokenCache.get(mint);if(cached)return cached;
  const pending=this.tokens.getTokenByMint(mint).then(token=>{if(!token)this.tokenCache.delete(mint);return token;}).catch(error=>{this.tokenCache.delete(mint);throw error;});
  this.tokenCache.set(mint,pending);return pending;
 }
 async getReferencePrice(request:PaperMarketQuoteRequest):Promise<PaperMarketQuote>{
  if(!request.tokenMint.trim()||!request.quoteMint.trim()||request.tokenMint===request.quoteMint)throw new Error("Distinct token and quote mints are required");
  if(!Number.isFinite(request.amount)||request.amount<=0)throw new RangeError("Paper quote amount must be finite and positive");
  const [token,quote]=await Promise.all([this.getToken(request.tokenMint),this.getToken(request.quoteMint)]);
  if(!token||!quote)throw new Error("Jupiter token metadata is unavailable for the requested mint pair");
  const inputMint=request.side==="buy"?request.quoteMint:request.tokenMint;
  const outputMint=request.side==="buy"?request.tokenMint:request.quoteMint;
  const inputAmount=request.side==="buy"?toBaseUnits(request.amount,quote.decimals):toBaseUnits(request.amount,token.decimals);
  const requestedAt=Date.now();
  const result=await this.quotes.getQuote({inputMint,outputMint,amount:inputAmount});
  const receivedAt=Date.now();
  const inUnits=Number(result.inAmount),outUnits=Number(result.outAmount);
  if(!Number.isFinite(inUnits)||inUnits<=0||!Number.isFinite(outUnits)||outUnits<=0)throw new Error("Jupiter quote contains invalid token amounts");
  if(BigInt(result.inAmount)!==BigInt(inputAmount))throw new Error("Jupiter quote input amount does not match the requested paper notional");
  const inputUi=inUnits/10**(request.side==="buy"?quote.decimals:token.decimals);
  const outputUi=outUnits/10**(request.side==="buy"?token.decimals:quote.decimals);
  const price=request.side==="buy"?inputUi/outputUi:outputUi/inputUi;
  if(!Number.isFinite(price)||price<=0)throw new Error("Jupiter quote produced an invalid reference price");
  const impact=result.priceImpactPct===undefined?null:Number(result.priceImpactPct);
  if(impact!==null&&!Number.isFinite(impact))throw new Error("Jupiter quote returned invalid price impact");
  return {side:request.side,tokenMint:request.tokenMint,quoteMint:request.quoteMint,
   referencePriceQuotePerToken:price,quoteTimestamp:requestedAt,receivedAt,
   priceImpactFraction:impact,provider:"jupiter"};
 }
}
function toBaseUnits(amount:number,decimals:number):string{
 if(!Number.isInteger(decimals)||decimals<0||decimals>18)throw new RangeError("Token decimals must be between 0 and 18");
 const [mantissa,exponentText]=amount.toString().toLowerCase().split("e");
 const exponent=exponentText?Number(exponentText):0;
 const [whole,fraction=""]=mantissa!.split(".");
 const digits=(whole+fraction).replace(/^0+(?=\d)/,"");
 const shift=decimals-fraction.length+exponent;
 let units=BigInt(digits||"0");
 if(shift>=0)units*=10n**BigInt(shift);
 else {const divisor=10n**BigInt(-shift);units=units/divisor;}
 if(units<=0n)throw new RangeError("Paper quote amount is below the mint's smallest unit");
 return units.toString();
}
