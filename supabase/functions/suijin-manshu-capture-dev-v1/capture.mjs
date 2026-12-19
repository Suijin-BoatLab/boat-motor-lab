export const VERSION='man-shu-capture-v1';
export const COMBOS=Array.from({length:6},(_,i)=>i+1).flatMap(a=>Array.from({length:6},(_,i)=>i+1).filter(b=>b!==a).flatMap(b=>Array.from({length:6},(_,i)=>i+1).filter(c=>c!==a&&c!==b).map(c=>[a,b,c].join('-'))));
const valid=new Set(COMBOS);
export function capture(original,rankings,trifecta,maxSwap=4){
 if(!Array.isArray(original)||![6,10,15].includes(original.length)||!Array.isArray(rankings)||rankings.length!==6||!trifecta)return null;
 const orig=original.map(b=>String(b)); if(new Set(orig).size!==orig.length||orig.some(b=>!valid.has(b)))return null;
 const scores=new Map();
 for(const r of rankings){const n=Number(r.lane),s=r.score;if(!Number.isInteger(n)||n<1||n>6||s==null||s===''||!Number.isFinite(Number(s))||Number(s)<0||Number(s)>100||scores.has(n))return null;scores.set(n,Number(s));}
 if(scores.size!==6)return null;
 const odds=new Map();
 for(const k of COMBOS){const [a,b,c]=k.split('-');const raw=trifecta?.[a]?.[b]?.[c];if(raw==null||raw===''||!Number.isFinite(Number(raw))||Number(raw)<=1)return null;odds.set(k,Number(raw));}
 const priority=k=>{const [a,b,c]=k.split('-').map(Number);return Math.exp((.5*scores.get(a)+.3*scores.get(b)+.2*scores.get(c)-50)/20)/odds.get(k)};
 const cmp=(a,b)=>a<b?-1:a>b?1:0;
 const remove=orig.filter(k=>odds.get(k)<100).sort((a,b)=>priority(a)-priority(b)||cmp(a,b));
 const candidates=COMBOS.filter(k=>odds.get(k)>=100&&!orig.includes(k)).sort((a,b)=>priority(b)-priority(a)||cmp(a,b));
 const added=[],counts=new Map();
 for(const k of candidates){if(added.length>=Math.min(maxSwap,remove.length))break;const h=k[0];if((counts.get(h)||0)>=2)continue;added.push(k);counts.set(h,(counts.get(h)||0)+1);}
 const removed=remove.slice(0,added.length),bets=[...orig.filter(k=>!removed.includes(k)),...added];
 return {bets,added,removed,original:orig,high:bets.filter(k=>odds.get(k)>=100).map(k=>({combo:k,odds:odds.get(k)}))};
}
export function compare(rows){
 let originalHit=0,captureHit=0,originalPayout=0,capturePayout=0,points=0;
 const highOriginal=new Set(),highCapture=new Set();
 for(const r of rows){if(!r.result||!Number.isFinite(r.payout)||r.payout<=0)continue;points+=r.bets.length;
 const base=r.original.includes(r.result),hit=r.bets.includes(r.result);
 if(base){originalHit++;originalPayout+=r.payout;if(r.payout>=10000)highOriginal.add(r.raceKey);}
 if(hit){captureHit++;capturePayout+=r.payout;if(r.payout>=10000)highCapture.add(r.raceKey);}}
 return {points,originalHit,captureHit,originalHigh:highOriginal.size,captureHigh:highCapture.size,originalRoi:points?originalPayout/points:null,captureRoi:points?capturePayout/points:null};
}
