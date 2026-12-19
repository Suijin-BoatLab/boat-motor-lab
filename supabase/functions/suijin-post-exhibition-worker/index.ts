import {createClient} from "npm:@supabase/supabase-js@2";
import {guardedPostBets} from "./post_bet_guard.ts";
function isLaneOneClearTop(rankings){
 const ordered=(Array.isArray(rankings)?rankings:[]).filter(x=>Number.isInteger(Number(x.lane))&&Number(x.lane)>=1&&Number(x.lane)<=6&&Number.isFinite(Number(x.score))).slice().sort((a,b)=>Number(b.score)-Number(a.score));
 return ordered.length>=2&&Number(ordered[0].lane)===1&&Number(ordered[0].score)>Number(ordered[1].score);
}

function calculate(boats,scenarioRows){
const motorScores=new Map(),motorParts=new Map();
  const metricSpecs=[{key:'exhibition_time',days:30,min:3,weight:.35},{key:'exhibition_time',days:180,min:10,weight:.25},{key:'straight_time',days:30,min:3,weight:.25},{key:'straight_time',days:180,min:10,weight:.15}];
  for(const spec of metricSpecs){const eligible=boats.filter(x=>{const h=x.history?.find(v=>v.days===spec.days);return !!x.motor_number&&h?.[spec.key]!=null&&Number(h[spec.key+'_count'])>=spec.min;}).sort((x,y)=>Number(x.history.find(h=>h.days===spec.days)[spec.key])-Number(y.history.find(h=>h.days===spec.days)[spec.key]));if(eligible.length<2)continue;let i=0;while(i<eligible.length){let j=i;const base=Number(eligible[i].history.find(h=>h.days===spec.days)[spec.key]);while(j+1<eligible.length&&Math.abs(Number(eligible[j+1].history.find(h=>h.days===spec.days)[spec.key])-base)<=.000001)j++;const rank=100*(1-(i+j)/2/(eligible.length-1));for(let k=i;k<=j;k++){const lane=eligible[k].lane,p=motorParts.get(lane)||{weighted:0,weight:0,count:0,metrics:new Set()};p.weighted+=rank*spec.weight;p.weight+=spec.weight;p.count++;p.metrics.add(spec.key);motorParts.set(lane,p);}i=j+1;}}
  for(const [lane,p] of motorParts)if(p.count>=2&&p.weight>0&&p.metrics.has('exhibition_time')&&p.metrics.has('straight_time'))motorScores.set(lane,Math.round(p.weighted/p.weight));
  // 展示後評価では、過去履歴の有無にかかわらず今回の6艇の展示データを必ず比較する。
  // 履歴が十分ある場合も当日展示の比較を優先し、6艇間で同じ基準の評価点を作る。
  const motorScoreSources=new Map(); const currentScores=new Map();
  {
   const currentSpecs=[{key:'exhibition_time',weight:.35},{key:'straight_time',weight:.30},{key:'turn_time',weight:.25},{key:'lap_time',weight:.10}];
   const currentParts=new Map(boats.map(x=>[Number(x.lane),{weighted:0,weight:0,count:0}]));
   for(const spec of currentSpecs){
    const eligible=boats.filter(x=>x.current?.[spec.key]!=null&&Number.isFinite(Number(x.current[spec.key]))&&Number(x.current[spec.key])>0)
     .sort((a,b)=>Number(a.current[spec.key])-Number(b.current[spec.key]));
    if(eligible.length<2)continue;
    let i=0;
    while(i<eligible.length){
     let j=i;const base=Number(eligible[i].current[spec.key]);
     while(j+1<eligible.length&&Math.abs(Number(eligible[j+1].current[spec.key])-base)<.000001)j++;
     const rank=100*(1-(i+j)/2/(eligible.length-1));
     for(let k=i;k<=j;k++){const p=currentParts.get(Number(eligible[k].lane));p.weighted+=rank*spec.weight;p.weight+=spec.weight;p.count++;}
     i=j+1;
    }
   }
   const fallbackScores=[...currentParts.entries()].filter(([,p])=>p.count>=2&&p.weight>=.40);
   if(fallbackScores.length>=3){
    // Preserve historical scores independently.
    for(const [lane,p] of fallbackScores){currentScores.set(lane,Math.round(p.weighted/p.weight));motorScoreSources.set(lane,'当日展示比較');}
   }
  }
  const parts=new Map();for(const boat of boats)parts.set(boat.lane,{weighted:0,weight:0,components:[],breakdown:[]});
  for(const boat of boats){const p=parts.get(boat.lane),m=currentScores.get(Number(boat.lane))??motorScores.get(boat.lane);if(m!==undefined){p.weighted+=m*.40;p.weight+=.40;const component=currentScores.has(Number(boat.lane))?'当日展示比較':'モーター';p.components.push(component);p.breakdown.push({component,score:m,weight:.40,raw_value:m});}}
  const rankMetric=(name,value,weight,valid,ascending=false)=>{const eligible=boats.filter(valid).sort((a,b)=>ascending?Number(value(a))-Number(value(b)):Number(value(b))-Number(value(a)));if(eligible.length<2)return;let i=0;while(i<eligible.length){let j=i;const base=Number(value(eligible[i]));while(j+1<eligible.length&&Math.abs(Number(value(eligible[j+1]))-base)<.000001)j++;const rank=100*(1-(i+j)/2/(eligible.length-1));for(let k=i;k<=j;k++){const p=parts.get(eligible[k].lane);p.weighted+=rank*weight;p.weight+=weight;p.components.push(name);p.breakdown.push({component:name,score:Number(rank.toFixed(2)),weight,raw_value:Number(value(eligible[k]))});}i=j+1;}};
  rankMetric('スタート力',x=>x.racer?.start_comparison?.predicted_actual_st??x.racer?.start_prediction?.average,.25,x=>(x.racer?.start_comparison?.predicted_actual_st!=null)||(x.racer?.start_prediction?.average!=null&&Number(x.racer?.start_prediction?.count)>=5&&Number(x.racer?.start_prediction?.coverage)>=2),true);
  rankMetric('選手近況',x=>x.racer?.history_90d?.top2_rate,.20,x=>Number(x.racer?.history_90d?.starts)>=10&&x.racer?.history_90d?.top2_rate!=null);
  rankMetric('コース適性',x=>x.racer?.course_fit?.delta,.15,x=>Number(x.racer?.course_fit?.starts)>=5&&x.racer?.course_fit?.delta!=null);
  // Current exhibition is counted once within the existing motor allocation.
  const scores=new Map();for(const [lane,p] of parts)if(p.weight>=.40&&(p.components.length>=2||p.components.includes('当日展示比較')))scores.set(lane,Math.round(p.weighted/p.weight));
  const boatScoreSnapshots=boats.map(boat=>{
   const p=parts.get(boat.lane)||{weighted:0,weight:0,components:[],breakdown:[]},score=scores.has(boat.lane)?scores.get(boat.lane):null;
   const complete=score!==null;
   return {lane:Number(boat.lane),name:boat.racer?.name??null,score,score_status:complete?'確定':'材料不足',score_note:complete?'必要な評価材料を満たして算出':p.weight<.40?'有効な評価材料の重みが0.40未満':'有効な評価項目が2項目未満',available_weight:Number(p.weight.toFixed(2)),component_count:p.components.length,components:[...p.components],score_breakdown:p.breakdown,raw_inputs:{motor_score:motorScores.get(boat.lane)??null,history_motor_score:motorScores.get(boat.lane)??null,current_exhibition_score:currentScores.get(Number(boat.lane))??null,motor_trend:boat.motor_signal?.trend??null,start_st:boat.racer?.start_comparison?.predicted_actual_st??boat.racer?.start_prediction?.average??null,start_sample_count:boat.racer?.start_prediction?.count??null,history_90d_top2_rate:boat.racer?.history_90d?.top2_rate??null,history_90d_starts:boat.racer?.history_90d?.starts??null,course_fit_delta:boat.racer?.course_fit?.delta??null,course_fit_starts:boat.racer?.course_fit?.starts??null}};
  });
  const boatRankings=boats.map(b=>({lane:Number(b.lane),name:b.racer?.name??null,score:scores.get(Number(b.lane))??null,motor_score:motorScores.get(Number(b.lane))??null,history_motor_score:motorScores.get(Number(b.lane))??null,current_exhibition_score:currentScores.get(Number(b.lane))??null,motor_trend:b.motor_signal?.trend??"判定保留"})).filter(x=>x.score!==null).sort((a,b)=>b.score-a.score);

const buildHybridTrialBets=(rankings,scenarios)=>{
   if(!Array.isArray(rankings)||rankings.length<3)return [];
   const score=new Map(rankings.map(x=>[Number(x.lane),Number(x.score)||0]));
   const lanes=[...score.keys()].filter(x=>Number.isInteger(x)&&x>=1&&x<=6),combos=[];
   for(const a of lanes)for(const b of lanes)if(b!==a)for(const c of lanes)if(c!==a&&c!==b){
    let value=(score.get(a)||0)*1.25+(score.get(b)||0)+(score.get(c)||0)*.75;
    for(const sc of scenarios||[]){
     if((sc.candidate_lanes||[]).map(Number).includes(a))value+=8;
     const finish=(sc.finish_candidates||[]).find(x=>Number(x.lane)===b);if(finish)value+=Math.min(8,Number(finish.top2_rate||0)*.06+Number(finish.top3_rate||0)*.03);
     const third=(sc.finish_candidates||[]).find(x=>Number(x.lane)===c);if(third)value+=Math.min(5,Number(third.top3_rate||0)*.04);
     if((sc.candidate_lanes||[]).map(Number).includes(a)&&(sc.best_trios||[]).some(x=>Number(x.second_lane)===b&&Number(x.third_lane)===c&&Number.isInteger(x.opportunities)&&x.opportunities>=10&&Number.isInteger(x.exact_count)&&x.exact_count>0&&x.exact_count<=x.opportunities))value+=12;
    }
    combos.push({combo:a+"-"+b+"-"+c,score:value});
   }
   combos.sort((a,b)=>b.score-a.score||a.combo.localeCompare(b.combo));
   const laneOneFirst=isLaneOneClearTop(rankings);
   const selected=laneOneFirst?combos.filter(x=>x.combo.startsWith("1-")).slice(0,6):combos.slice(0,10);
   return selected.map(x=>x.combo);
  };
  return {rankings:boatRankings,bets:buildHybridTrialBets(boatRankings,scenarioRows),snapshots:boatScoreSnapshots,hasCurrent:motorScoreSources.size};
}
const reply=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{"Content-Type":"application/json"}});
const engine="standard_post_exhibition_v1";
const windLabel=n=>{n=Number(n);if(n>=3&&n<=7)return '追い風';if(n>=11&&n<=15)return '向かい風';if(n===17)return '無風';return n>=1&&n<=16?'横風':''};
Deno.serve(async req=>{
try{
if(req.method!=="POST")return reply({error:"POST only"},405);
const url=Deno.env.get("SUPABASE_URL")??"";
if(url!=="https://czvszhezzeksfftlorbz.supabase.co")return reply({error:"development only"},403);
const raw=Deno.env.get("SUPABASE_SECRET_KEYS"),key=raw?JSON.parse(raw).default:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const admin=createClient(url,key,{auth:{persistSession:false}});
const token=req.headers.get("x-cron-token");
if(!token)return reply({error:"unauthorized"},401);
const auth=await admin.rpc("verify_suijin_cron_token",{p_token:token});
if(auth.error||auth.data!==true)return reply({error:"unauthorized"},401);
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo"}).format(new Date());
const body=await req.json().catch(()=>({}));
const dryRun=body.dry_run===true;
const {data:owner,error:ownerError}=await admin.from("suijin_admins").select("user_id").order("created_at").limit(1).single();
if(ownerError)throw ownerError;
const response=await fetch("https://boatraceopenapi.github.io/api/v1/"+date.slice(0,4)+"/"+date.replaceAll("-","")+".json",{cache:"no-store",signal:AbortSignal.timeout(12000)});
if(!response.ok)throw new Error("schedule HTTP "+response.status);
const payload=await response.json();
// Use only explicit absence evidence from the already fetched payload, never missing times or refund flags.
const withdrawalRows=[];
const marker=x=>typeof x==='string'&&['欠','欠場'].includes(x.trim());
for(const [v,stadium] of Object.entries(payload?.programs?.stadiums||{}))for(const [n,race] of Object.entries(stadium.races||{})){
 for(let lane=1;lane<=6;lane++){
  const k=String(lane),entry=race.racers?.[k],preview=race.preview?.racers?.[k],result=race.result?.racers?.[k];
  const explicit=[entry?.status_source,entry?.status,preview?.status_source,preview?.status,preview?.exhibition_time_source,preview?.start_timing_source,result?.place_number_source].some(marker);
  if(explicit)withdrawalRows.push({race_date:date,venue_code:Number(v),race_no:Number(n),lane,source:'openapi_explicit'});
 }
}
if(withdrawalRows.length&&!dryRun){const {error:werr}=await admin.from('suijin_post_exhibition_withdrawals_v1').upsert(withdrawalRows,{onConflict:'race_date,venue_code,race_no,lane',ignoreDuplicates:true});if(werr)throw werr;}
const {data:withdrawn,error:withdrawError}=await admin.from('suijin_post_exhibition_withdrawals_v1').select('venue_code,race_no,lane').eq('race_date',date).limit(2000);
if(withdrawError)throw withdrawError;
const excluded=new Set([...withdrawalRows,...(withdrawn||[])].map(x=>x.venue_code+':'+x.race_no));
const {data:rows,error}=await admin.from("race_prediction_trials").select("venue_code,venue_name,race_no,engine_version,bet_combinations").eq("user_id",owner.user_id).eq("race_date",date).in("engine_version",["standard_v1","standard_pre_exhibition_v1",engine]).limit(1000);
if(error)throw error;
const saved=new Set(rows.filter(r=>r.engine_version===engine&&r.bet_combinations?.length).map(r=>r.venue_code+":"+r.race_no));
const pre=new Map(rows.filter(r=>r.engine_version!==engine).map(r=>[r.venue_code+":"+r.race_no,r]));
const exRows=[];
for(let offset=0;;offset+=500){
 const {data:page,error:exError}=await admin.from("historical_motor_entries").select("venue_code,race_no,lane,exhibition_time,lap_time,straight_time,turn_time,half_lap_time").eq("user_id",owner.user_id).eq("race_date",date).gt("exhibition_time",0).order("venue_code").order("race_no").order("lane").range(offset,offset+499);
 if(exError)throw exError;
 exRows.push(...(page??[]));
 if((page??[]).length<500)break;
}

const exByRace=new Map();
for(const row of exRows??[]){const id=row.venue_code+":"+row.race_no;if(!exByRace.has(id))exByRace.set(id,new Map());exByRace.get(id).set(Number(row.lane),row);}
const outcomes=[],targets=[]; let scanned=0, invalidDeadlines=0;
for(const [v,stadium] of Object.entries(payload?.programs?.stadiums||{})){for(const [n,race] of Object.entries(stadium.races||{})){
const id=Number(v)+":"+Number(n),raw=String(race.closed_at||"").trim();
const deadline=Date.parse(/^\d{1,2}:\d{2}(:\d{2})?$/.test(raw)?date+"T"+raw.padStart(raw.length===4||raw.length===7?raw.length+1:raw.length,"0")+"+09:00":/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)?raw.replace(" ","T")+"+09:00":raw);
scanned++; if(!Number.isFinite(deadline)){invalidDeadlines++;continue;} if(saved.has(id))continue; if(excluded.has(id)){outcomes.push({race:id,status:"withdrawn_excluded"});continue;}
const minutes=(deadline-Date.now())/60000;
if(minutes>35)continue;
const preview=race.preview||{},racers=preview.racers||{},ready=Array.from({length:6},(_,i)=>Number(racers[String(i+1)]?.exhibition_time)).every(x=>Number.isFinite(x)&&x>0);
const result=Object.values(race.result?.racers||{}).some(r=>Number(r.place_number)>0);
if(minutes<=0||result){outcomes.push({race:id,status:"closed_without_prediction",minutes});continue;}
const stored=exByRace.get(id),dbReady=Array.from({length:6},(_,i)=>Number(stored?.get(i+1)?.exhibition_time)>0).every(Boolean);
if(!ready&&!dbReady){outcomes.push({race:id,status:"waiting_exhibition",minutes});continue;}
if(!pre.has(id)){outcomes.push({race:id,status:"waiting_pre",minutes});continue;}
const originalKeys=Number(v)===1?["half_lap_time","turn_time","straight_time"]:[12,13,18].includes(Number(v))?["lap_time","turn_time"]:["lap_time","turn_time","straight_time"];
const originalReady=Number(v)===3||Array.from({length:6},(_,i)=>originalKeys.every(k=>Number(stored?.get(i+1)?.[k])>0)).every(Boolean);
if(!originalReady&&minutes>12){outcomes.push({race:id,status:"waiting_original_exhibition",minutes});continue;}

targets.push({originalReady,id,v:Number(v),n:Number(n),deadline,preview,racers,stored:dbReady?stored:null,pre:pre.get(id),openapiReadyAt:ready?new Date().toISOString():null,dbReadyAt:dbReady?new Date().toISOString():null});
}}
targets.sort((a,b)=>a.deadline-b.deadline);
await Promise.all(targets.slice(0,24).map(async t=>{
try{
const publicRaw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"),publicKey=publicRaw?JSON.parse(publicRaw).default:(Deno.env.get("SUPABASE_ANON_KEY")??"");
const analysisStartedAt=new Date().toISOString();
const response=await fetch(url+"/functions/v1/analyze-race-motors",{method:"POST",headers:{"Content-Type":"application/json","apikey":publicKey,"x-internal-service-key":key},body:JSON.stringify({date,venue_code:t.v,race_no:t.n,wind_direction:windLabel(t.preview.wind_direction_number)||null,wind_speed:t.preview.wind_speed??null,wave_height:t.preview.wave_height??null,entry_prediction:Array.from({length:6},(_,i)=>t.racers[String(i+1)]?.course_number??i+1).join("")}),signal:AbortSignal.timeout(45000)});
const data=await response.json();if(!response.ok||data.error)throw new Error(data.error||"analysis HTTP "+response.status);
const boats=data.boats||[];if(boats.length!==6||new Set(boats.map(b=>Number(b.lane))).size!==6)throw new Error("six boats required");
if(t.stored){for(const boat of boats){const row=t.stored.get(Number(boat.lane));if(!row)continue;boat.current=boat.current??{};for(const k of ["exhibition_time","lap_time","straight_time","turn_time","half_lap_time"]){if(!(Number(boat.current[k])>0)&&Number(row[k])>0)boat.current[k]=Number(row[k]);}}}
const scenarios=data.attack_scenarios?.scenarios||[],cal=calculate(boats,scenarios);
if(!cal.bets.length)throw new Error("insufficient scoring data");
if(Date.now()>=t.deadline)throw new Error("deadline passed during analysis");
 const {data:latestWithdrawal,error:latestWithdrawalError}=await admin.from('suijin_post_exhibition_withdrawals_v1').select('lane').eq('race_date',date).eq('venue_code',t.v).eq('race_no',t.n).limit(1);
 if(latestWithdrawalError)throw latestWithdrawalError;
 if(latestWithdrawal?.length){outcomes.push({race:t.id,status:"withdrawn_excluded"});return;}
 if(Date.now()>=t.deadline)throw new Error("deadline passed during analysis");
const now=new Date().toISOString(),env=data.environment_context||{};
let betRefinement=null;
// Apply only to newly generated post-exhibition 10-point forecasts on or after the next race day.
if(date>="2026-12-19"&&cal.bets.length===10&&!isLaneOneClearTop(cal.rankings)){
 try {
  const guarded=guardedPostBets(t.v,env.entry_prediction,cal.rankings,cal.snapshots,scenarios,cal.bets);
  cal.bets=guarded.bets;
  betRefinement={version:guarded.version,reason:guarded.reason,changed:guarded.changed,original_bets:guarded.original_bets};
 }catch(e){console.warn("post position guard fallback",String(e));}
}

const row={user_id:owner.user_id,race_date:date,venue_code:t.v,venue_name:t.pre.venue_name,race_no:t.n,engine_version:engine,priority_type:"STANDARD",boat_rankings:cal.rankings,scenario_snapshot:{summary:data.attack_scenarios?.summary??null,scenarios,eligibility:{mode:"STANDARD"}},input_snapshot:{exhibition_readiness:{normal:true,original:t.v===3?"unsupported":t.originalReady?"complete":"fallback",fallback_threshold_minutes:12},generated_at:now,source:data.source??null,race_search_weather:{wind_direction_number:t.preview.wind_direction_number??null,wind_speed:t.preview.wind_speed??null,wave_height:t.preview.wave_height??null},wind_direction:env.wind_direction??null,wind_speed:env.wind_speed??null,wave_height:env.wave_height??null,entry_prediction:env.entry_prediction??null,score_rule:{version:"standard_post_exhibition_score_v1_separated",motor_allocation_policy:"current_if_available_else_history",comparison_weights_pending:true,stage:"post_exhibition",minimum_weight:.40,minimum_components:2,weights:{motor:.40,start:.25,recent_form:.20,course_fit:.15}},boat_score_snapshots:cal.snapshots},bet_combinations:cal.bets,unit_stake_yen:100,investment_yen:cal.bets.length*100,forecast_snapshot:{engine_version:engine,stage:"post_exhibition",generated_at:now,source:"suijin-post-exhibition-worker",bet_strategy:isLaneOneClearTop(cal.rankings)?"1号艇1着評価・6点":"全艇総合評価順位ベース・10点",bet_combinations:cal.bets,...(betRefinement?{bet_refinement:betRefinement}:{})},outcome_status:"pending"};
if(!dryRun){const saved=await admin.from("race_prediction_trials").upsert(row,{onConflict:"user_id,race_date,venue_code,race_no,engine_version",ignoreDuplicates:true}).select("race_no");if(saved.error)throw saved.error;const savedAt=new Date().toISOString();if(date>="2026-12-13"&&date<="2026-12-26"&&saved.data?.length)try{const capture=await admin.rpc("suijin_capture_review_motor_inputs",{p_date:date,p_venue:t.v,p_race:t.n,p_stage:"post",p_boats:boats.map(b=>({lane:b.lane,motor_number:b.motor_number,motor_generation_start:b.motor_generation_start,history:b.history,current:b.current}))}).abortSignal(AbortSignal.timeout(500));if(capture.error)console.warn("review capture",capture.error.message);}catch(e){console.warn("review capture",String(e));}if(saved.data?.length)try{const timing=await admin.rpc("suijin_record_prediction_timing",{p_date:date,p_venue:t.v,p_race:t.n,p_openapi:t.openapiReadyAt,p_db:t.dbReadyAt,p_start:analysisStartedAt,p_calculated:now,p_saved:savedAt}).abortSignal(AbortSignal.timeout(500));if(timing.error)console.warn("prediction timing",timing.error.message);}catch(e){console.warn("prediction timing",String(e));}try{const observation=await admin.rpc("suijin_record_exhibition_observation",{p_date:date,p_venue:t.v,p_race:t.n,p_source:"prediction",p_metric:"post_prediction"}).abortSignal(AbortSignal.timeout(500));if(observation.error)console.warn("exhibition observation",observation.error.message);}catch(e){console.warn("exhibition observation",String(e));}}
outcomes.push({race:t.id,status:dryRun?"dry_run":"saved",db_ready:!!t.stored,minutes:(t.deadline-Date.now())/60000});
}catch(e){outcomes.push({race:t.id,status:"error",error:String(e?.message??e)});}
}));
console.log(JSON.stringify({date,targets:targets.length,outcomes}));
return reply({success:true,date,dryRun,scanned,invalidDeadlines,targets:targets.length,outcomes});
}catch(e){return reply({error:String(e?.message??e)},500);}
});
