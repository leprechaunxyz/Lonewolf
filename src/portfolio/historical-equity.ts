export function convertHistoricalNetWorthToQuote(totalValueUsd:number,quotePriceUsd:number):number{
 if(!Number.isFinite(totalValueUsd)||totalValueUsd<0)throw new RangeError("totalValueUsd must be finite and non-negative");
 if(!Number.isFinite(quotePriceUsd)||quotePriceUsd<=0)throw new RangeError("quotePriceUsd must be finite and greater than zero");
 const equity=totalValueUsd/quotePriceUsd;
 if(!Number.isFinite(equity)||equity<=0)throw new RangeError("Historical quote-denominated equity must be positive");
 return equity;
}
