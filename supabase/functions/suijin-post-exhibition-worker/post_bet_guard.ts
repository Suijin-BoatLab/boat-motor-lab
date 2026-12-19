// 2026-12-19 v1: fixed, archived 2026-06-15..12-11 priors; fit 12/9..11 only.
const GUARD_VERSION="post_position_guard_20261219_v1";
const VENUE_PRIOR={"1":{"1":[1112,564,210,111],"2":[1112,153,272,192],"3":[1112,149,216,222],"4":[1112,112,171,243],"5":[1112,84,153,191],"6":[1112,50,90,153]},"2":{"1":[1199,490,239,125],"2":[1199,239,278,188],"3":[1199,176,225,219],"4":[1199,168,181,221],"5":[1199,88,160,254],"6":[1199,38,116,192]},"3":{"1":[1048,477,205,119],"2":[1048,183,241,184],"3":[1048,153,214,199],"4":[1048,122,161,177],"5":[1048,79,149,179],"6":[1048,34,78,190]},"4":{"1":[1151,489,221,133],"2":[1151,214,254,216],"3":[1151,206,219,205],"4":[1151,116,184,225],"5":[1151,95,157,185],"6":[1151,31,116,187]},"5":{"1":[1188,643,189,120],"2":[1188,161,276,207],"3":[1188,165,274,210],"4":[1188,119,201,237],"5":[1188,59,155,199],"6":[1188,41,93,215]},"6":{"1":[1055,568,176,83],"2":[1055,128,237,193],"3":[1055,134,229,204],"4":[1055,106,179,205],"5":[1055,81,137,186],"6":[1055,38,97,184]},"7":{"1":[1043,605,154,90],"2":[1043,123,252,200],"3":[1043,122,233,234],"4":[1043,90,182,191],"5":[1043,66,137,175],"6":[1043,37,85,153]},"8":{"1":[1284,767,190,106],"2":[1284,171,303,264],"3":[1284,114,302,248],"4":[1284,118,216,231],"5":[1284,72,161,220],"6":[1284,42,112,215]},"9":{"1":[1236,690,228,101],"2":[1236,186,305,233],"3":[1236,149,267,238],"4":[1236,107,208,236],"5":[1236,74,132,225],"6":[1236,30,96,203]},"10":{"1":[1197,628,206,106],"2":[1197,167,321,222],"3":[1197,180,245,206],"4":[1197,122,208,250],"5":[1197,70,154,222],"6":[1197,30,63,191]},"11":{"1":[1187,671,211,97],"2":[1187,156,277,223],"3":[1187,151,264,245],"4":[1187,109,182,249],"5":[1187,75,177,216],"6":[1187,25,76,157]},"12":{"1":[1092,602,190,110],"2":[1092,165,270,202],"3":[1092,134,253,225],"4":[1092,115,177,215],"5":[1092,53,128,185],"6":[1092,23,74,155]},"13":{"1":[1404,825,247,113],"2":[1404,174,332,256],"3":[1404,176,265,313],"4":[1404,136,260,261],"5":[1404,66,185,257],"6":[1404,27,115,204]},"14":{"1":[1102,564,201,89],"2":[1102,160,264,211],"3":[1102,164,220,205],"4":[1102,107,187,226],"5":[1102,77,138,180],"6":[1102,30,92,191]},"15":{"1":[1009,558,195,75],"2":[1009,137,261,169],"3":[1009,125,212,187],"4":[1009,94,155,210],"5":[1009,65,99,200],"6":[1009,30,87,168]},"16":{"1":[1103,561,202,111],"2":[1103,136,237,207],"3":[1103,156,217,192],"4":[1103,132,193,214],"5":[1103,91,157,198],"6":[1103,27,97,181]},"17":{"1":[1103,636,168,92],"2":[1103,130,267,217],"3":[1103,145,255,225],"4":[1103,102,187,217],"5":[1103,64,133,195],"6":[1103,26,93,157]},"18":{"1":[1230,724,223,98],"2":[1230,190,325,240],"3":[1230,142,278,221],"4":[1230,92,183,265],"5":[1230,56,131,216],"6":[1230,26,90,190]},"19":{"1":[1224,749,205,107],"2":[1224,135,321,229],"3":[1224,131,280,266],"4":[1224,104,200,232],"5":[1224,59,145,209],"6":[1224,46,73,181]},"20":{"1":[1150,649,225,96],"2":[1150,156,289,223],"3":[1150,137,273,263],"4":[1150,108,183,203],"5":[1150,57,121,189],"6":[1150,43,59,176]},"21":{"1":[1103,676,156,91],"2":[1103,112,270,214],"3":[1103,126,232,206],"4":[1103,102,209,208],"5":[1103,58,141,211],"6":[1103,29,95,173]},"22":{"1":[1259,742,208,118],"2":[1259,181,322,250],"3":[1259,181,305,237],"4":[1259,87,212,289],"5":[1259,44,134,228],"6":[1259,24,78,137]},"23":{"1":[1104,618,200,95],"2":[1104,153,309,220],"3":[1104,137,233,241],"4":[1104,105,171,200],"5":[1104,62,128,192],"6":[1104,29,63,156]},"24":{"1":[1256,778,221,73],"2":[1256,166,340,224],"3":[1256,141,303,277],"4":[1256,93,195,251],"5":[1256,55,124,238],"6":[1256,23,73,193]}};
const POS_WEIGHTS=[null,[0.3025135811747415,0.5970003026322754,0.22604681577570307,0.009994192707721781,-0.017805737978812516,0.3496338707479556],[0.2872451694436209,0.2670447508958766,0.4492690063881092,0.2127492709415182],[0.3485748844360914,-0.039905439079716,0.42614789934581826,0.30236275901091053]];

export function guardedPostBets(venue,entry,rankings,snapshots,scenarios,original){
 const unchanged=reason=>({bets:original.slice(),version:GUARD_VERSION,reason,original_bets:original.slice(),changed:0});
 if(original.length!==10||new Set(original).size!==10)return unchanged("not_unique_ten");
 if(entry!=="123456")return unchanged("entry_not_confirmed_standard");
 const pri=VENUE_PRIOR[venue]; if(!pri)return unchanged("venue_prior_missing");
 const lanes=[1,2,3,4,5,6];
 if(rankings.length!==6||snapshots.length!==6||new Set(rankings.map(x=>Number(x.lane))).size!==6||new Set(snapshots.map(x=>Number(x.lane))).size!==6||!lanes.every(l=>rankings.some(x=>Number(x.lane)===l)&&snapshots.some(x=>Number(x.lane)===l)&&pri[l]))return unchanged("incomplete_six");
 const valid=b=>typeof b==="string"&&/^[1-6]-[1-6]-[1-6]$/.test(b)&&new Set(b.split("-")).size===3;
 if(!original.every(valid))return unchanged("invalid_original");
 const rank=Object.fromEntries(rankings.map((b,i)=>[Number(b.lane),i+1]));
 const componentName=[["モーター","当日展示比較"],["スタート力"],["選手近況"],["コース適性"]];
 const snapshotByLane=new Map(snapshots.map(s=>[Number(s.lane),s]));
 const sByLane=new Map((scenarios||[]).map(s=>[Number(s.lane??s.candidate_lanes?.[0]),s]));
 const f={};lanes.forEach(l=>f[l]=[0,0,0,0]);
 for(let j=0;j<4;j++){
  const scores=lanes.map(l=>{const v=snapshotByLane.get(l)?.score_breakdown?.find(x=>componentName[j].includes(x.component))?.score;return v==null?null:Number(v);});
  if(!scores.every(x=>x!==null&&Number.isFinite(x)))continue;
  lanes.forEach((l,i)=>{f[l][j]=(3.5-(1+scores.filter(x=>x>scores[i]).length))/2.5});
 }
 const raw=l=>snapshotByLane.get(l)?.raw_inputs;
 const features=(l,k)=>{
  const rr=f[l];if(k!==1)return rr;
  const own=raw(l),inner=l>1?raw(l-1):null;
  const gap=own?.start_st!=null&&inner?.start_st!=null&&Number(own.start_sample_count)>=10&&Number(inner.start_sample_count)>=10?Math.max(-1,Math.min(1,(Number(inner.start_st)-Number(own.start_st))/.04)):0;
  const assessment=sByLane.get(l)?.interaction_assessment;
  const attack=assessment==="攻めが通りやすい材料あり"?1:assessment==="攻めを止められる材料あり"?-1:0;
  return [rr[1],rr[2],rr[3],gap,attack,rr[1]*(l>=4?1:0)];
 };
 const soft=(ls,k)=>{const w=POS_WEIGHTS[k],z=ls.map(l=>Math.log((pri[l][k]+1)/(pri[l][0]+6))+w.reduce((sum,v,i)=>sum+v*features(l,k)[i],0));const m=Math.max(...z),e=z.map(x=>Math.exp(x-m)),sum=e.reduce((s,x)=>s+x,0);return e.map(x=>x/sum)};
 const pp=soft(lanes,1),comb=[];
 for(const a of lanes){const bs=lanes.filter(l=>l!==a),pb=soft(bs,2);
  for(const b of bs){const cs=bs.filter(l=>l!==b),pc=soft(cs,3);for(const c of cs)comb.push({bet:a+"-"+b+"-"+c,score:pp[a-1]*pb[bs.indexOf(b)]*pc[cs.indexOf(c)]});}}
 if(comb.length!==120||comb.some(c=>!Number.isFinite(c.score)))return unchanged("invalid_position_score");
 comb.sort((a,b)=>b.score-a.score||a.bet.localeCompare(b.bet));
 const scores=new Map(comb.map(x=>[x.bet,x.score])),proposed=original.slice();
 for(let i=0;i<2;i++){
  const counts={};for(const b of proposed)counts[b[0]]=(counts[b[0]]||0)+1;
  const old=proposed.filter(b=>counts[b[0]]>1&&original.includes(b)).sort((a,b)=>scores.get(a)-scores.get(b)||a.localeCompare(b))[0];
  const alt=comb.find(x=>!proposed.includes(x.bet)&&!original.includes(x.bet));
  if(!old||!alt||alt.score<=scores.get(old))break;
  proposed[proposed.indexOf(old)]=alt.bet;
 }
 const bets=original.map((b,i)=>Number(b[0])!==6&&rank[Number(b[0])]===1?b:proposed[i]);
 const changed=bets.filter((b,i)=>b!==original[i]).length;
 if(bets.length!==10||new Set(bets).size!==10||!bets.every(valid)||changed>2||!original.every(b=>bets.some(x=>x[0]===b[0])))return unchanged("guard_invariant_failed");
 return {bets,version:GUARD_VERSION,reason:changed?"guard_applied":"no_change",original_bets:original.slice(),changed};
}
