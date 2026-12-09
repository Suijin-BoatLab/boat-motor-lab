const assert=require('node:assert/strict');const {performance}=require('node:perf_hooks');// Isolated validation: never infer availability at a historical deadline.
const dbOriginalKeys=["lap_time","half_lap_time","straight_time","turn_time"];
const dbPositive=(v)=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))&&Number(v)>0;
function resolveDbExhibition(rows,roster){
 if(rows.length!==6)return null;
 const byLane={};
 for(const row of rows){
  const lane=Number(row.lane),reg=String(row.racer_registration_no??"").trim(),expected=String(roster[String(lane)]?.number??roster[String(lane)]?.registration_number??"").trim();
  if(!Number.isInteger(lane)||lane<1||lane>6||byLane[lane]||!/^\d+$/.test(reg)||reg!==expected||!dbPositive(row.exhibition_time)||!dbOriginalKeys.some(k=>dbPositive(row[k])))return null;
  byLane[lane]={exhibition_time:Number(row.exhibition_time),...Object.fromEntries(dbOriginalKeys.map(k=>[k,dbPositive(row[k])?Number(row[k]):null])),start_timing:row.exhibition_st_raw??(row.exhibition_st_is_f?"F":row.exhibition_st??null)};
 }
 return byLane;
}
async function readDbExhibition(client,owner,date,venue,race,roster){
 const {data,error}=await client.from("historical_motor_entries").select("lane,racer_registration_no,exhibition_time,lap_time,half_lap_time,straight_time,turn_time,exhibition_st_raw,exhibition_st,exhibition_st_is_f").eq("user_id",owner).eq("race_date",date).eq("venue_code",venue).eq("race_no",race).limit(7);
 if(error)throw error;
 return resolveDbExhibition(data??[],roster);
}

const old=(()=>{function isLaneOneClearTop(rankings){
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
  const motorScoreSources=new Map();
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
    motorScores.clear();
    for(const [lane,p] of fallbackScores){motorScores.set(lane,Math.round(p.weighted/p.weight));motorScoreSources.set(lane,'当日展示比較');}
   }
  }
  const parts=new Map();for(const boat of boats)parts.set(boat.lane,{weighted:0,weight:0,components:[],breakdown:[]});
  for(const boat of boats){const p=parts.get(boat.lane),m=motorScores.get(boat.lane);if(m!==undefined){p.weighted+=m*.40;p.weight+=.40;p.components.push('モーター');p.breakdown.push({component:'モーター',score:m,weight:.40,raw_value:m});}}
  const rankMetric=(name,value,weight,valid,ascending=false)=>{const eligible=boats.filter(valid).sort((a,b)=>ascending?Number(value(a))-Number(value(b)):Number(value(b))-Number(value(a)));if(eligible.length<2)return;let i=0;while(i<eligible.length){let j=i;const base=Number(value(eligible[i]));while(j+1<eligible.length&&Math.abs(Number(value(eligible[j+1]))-base)<.000001)j++;const rank=100*(1-(i+j)/2/(eligible.length-1));for(let k=i;k<=j;k++){const p=parts.get(eligible[k].lane);p.weighted+=rank*weight;p.weight+=weight;p.components.push(name);p.breakdown.push({component:name,score:Number(rank.toFixed(2)),weight,raw_value:Number(value(eligible[k]))});}i=j+1;}};
  rankMetric('スタート力',x=>x.racer?.start_comparison?.predicted_actual_st??x.racer?.start_prediction?.average,.25,x=>(x.racer?.start_comparison?.predicted_actual_st!=null)||(x.racer?.start_prediction?.average!=null&&Number(x.racer?.start_prediction?.count)>=5&&Number(x.racer?.start_prediction?.coverage)>=2),true);
  rankMetric('選手近況',x=>x.racer?.history_90d?.top2_rate,.20,x=>Number(x.racer?.history_90d?.starts)>=10&&x.racer?.history_90d?.top2_rate!=null);
  rankMetric('コース適性',x=>x.racer?.course_fit?.delta,.15,x=>Number(x.racer?.course_fit?.starts)>=5&&x.racer?.course_fit?.delta!=null);
  for(const boat of boats){const lane=Number(boat.lane);if(motorScoreSources.has(lane)){const p=parts.get(lane);if(p&&!p.components.includes('当日展示比較')){const m=motorScores.get(lane);p.weighted+=m*.40;p.weight+=.40;p.components.push('当日展示比較');p.breakdown.push({component:'当日展示比較',score:m,weight:.40,raw_value:m,note:'今回の展示タイム・直線・回り足・1周の艇間順位'});}}}
  const scores=new Map();for(const [lane,p] of parts)if(p.weight>=.40&&(p.components.length>=2||p.components.includes('当日展示比較')))scores.set(lane,Math.round(p.weighted/p.weight));
  const boatScoreSnapshots=boats.map(boat=>{
   const p=parts.get(boat.lane)||{weighted:0,weight:0,components:[],breakdown:[]},score=scores.has(boat.lane)?scores.get(boat.lane):null;
   const complete=score!==null;
   return {lane:Number(boat.lane),name:boat.racer?.name??null,score,score_status:complete?'確定':'材料不足',score_note:complete?'必要な評価材料を満たして算出':p.weight<.40?'有効な評価材料の重みが0.40未満':'有効な評価項目が2項目未満',available_weight:Number(p.weight.toFixed(2)),component_count:p.components.length,components:[...p.components],score_breakdown:p.breakdown,raw_inputs:{motor_score:motorScores.get(boat.lane)??null,motor_trend:boat.motor_signal?.trend??null,start_st:boat.racer?.start_comparison?.predicted_actual_st??boat.racer?.start_prediction?.average??null,start_sample_count:boat.racer?.start_prediction?.count??null,history_90d_top2_rate:boat.racer?.history_90d?.top2_rate??null,history_90d_starts:boat.racer?.history_90d?.starts??null,course_fit_delta:boat.racer?.course_fit?.delta??null,course_fit_starts:boat.racer?.course_fit?.starts??null}};
  });
  const boatRankings=boats.map(b=>({lane:Number(b.lane),name:b.racer?.name??null,score:scores.get(Number(b.lane))??null,motor_score:motorScores.get(Number(b.lane))??null,motor_trend:b.motor_signal?.trend??"判定保留"})).filter(x=>x.score!==null).sort((a,b)=>b.score-a.score);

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
     if((sc.best_trios||[]).some(x=>Number(x.second_lane)===b&&Number(x.third_lane)===c))value+=12;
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
;return calculate})();const newer=(()=>{function isLaneOneClearTop(rankings){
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
  const motorScoreSources=new Map();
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
    motorScores.clear();
    for(const [lane,p] of fallbackScores){motorScores.set(lane,Math.round(p.weighted/p.weight));motorScoreSources.set(lane,'当日展示比較');}
   }
  }
  const parts=new Map();for(const boat of boats)parts.set(boat.lane,{weighted:0,weight:0,components:[],breakdown:[]});
  for(const boat of boats){const p=parts.get(boat.lane),m=motorScores.get(boat.lane);if(m!==undefined){p.weighted+=m*.40;p.weight+=.40;p.components.push('モーター');p.breakdown.push({component:'モーター',score:m,weight:.40,raw_value:m});}}
  const rankMetric=(name,value,weight,valid,ascending=false)=>{const eligible=boats.filter(valid).sort((a,b)=>ascending?Number(value(a))-Number(value(b)):Number(value(b))-Number(value(a)));if(eligible.length<2)return;let i=0;while(i<eligible.length){let j=i;const base=Number(value(eligible[i]));while(j+1<eligible.length&&Math.abs(Number(value(eligible[j+1]))-base)<.000001)j++;const rank=100*(1-(i+j)/2/(eligible.length-1));for(let k=i;k<=j;k++){const p=parts.get(eligible[k].lane);p.weighted+=rank*weight;p.weight+=weight;p.components.push(name);p.breakdown.push({component:name,score:Number(rank.toFixed(2)),weight,raw_value:Number(value(eligible[k]))});}i=j+1;}};
  rankMetric('スタート力',x=>x.racer?.start_comparison?.predicted_actual_st??x.racer?.start_prediction?.average,.25,x=>(x.racer?.start_comparison?.predicted_actual_st!=null)||(x.racer?.start_prediction?.average!=null&&Number(x.racer?.start_prediction?.count)>=5&&Number(x.racer?.start_prediction?.coverage)>=2),true);
  rankMetric('選手近況',x=>x.racer?.history_90d?.top2_rate,.20,x=>Number(x.racer?.history_90d?.starts)>=10&&x.racer?.history_90d?.top2_rate!=null);
  rankMetric('コース適性',x=>x.racer?.course_fit?.delta,.15,x=>Number(x.racer?.course_fit?.starts)>=5&&x.racer?.course_fit?.delta!=null);
  for(const boat of boats){const lane=Number(boat.lane);if(motorScoreSources.has(lane)){const p=parts.get(lane);if(p&&!p.components.includes('当日展示比較')){const m=motorScores.get(lane);p.weighted+=m*.40;p.weight+=.40;p.components.push('当日展示比較');p.breakdown.push({component:'当日展示比較',score:m,weight:.40,raw_value:m,note:'今回の展示タイム・直線・回り足・1周の艇間順位'});}}}
  const scores=new Map();for(const [lane,p] of parts)if(p.weight>=.40&&(p.components.length>=2||p.components.includes('当日展示比較')))scores.set(lane,Math.round(p.weighted/p.weight));
  const boatScoreSnapshots=boats.map(boat=>{
   const p=parts.get(boat.lane)||{weighted:0,weight:0,components:[],breakdown:[]},score=scores.has(boat.lane)?scores.get(boat.lane):null;
   const complete=score!==null;
   return {lane:Number(boat.lane),name:boat.racer?.name??null,score,score_status:complete?'確定':'材料不足',score_note:complete?'必要な評価材料を満たして算出':p.weight<.40?'有効な評価材料の重みが0.40未満':'有効な評価項目が2項目未満',available_weight:Number(p.weight.toFixed(2)),component_count:p.components.length,components:[...p.components],score_breakdown:p.breakdown,raw_inputs:{motor_score:motorScores.get(boat.lane)??null,motor_trend:boat.motor_signal?.trend??null,start_st:boat.racer?.start_comparison?.predicted_actual_st??boat.racer?.start_prediction?.average??null,start_sample_count:boat.racer?.start_prediction?.count??null,history_90d_top2_rate:boat.racer?.history_90d?.top2_rate??null,history_90d_starts:boat.racer?.history_90d?.starts??null,course_fit_delta:boat.racer?.course_fit?.delta??null,course_fit_starts:boat.racer?.course_fit?.starts??null}};
  });
  const boatRankings=boats.map(b=>({lane:Number(b.lane),name:b.racer?.name??null,score:scores.get(Number(b.lane))??null,motor_score:motorScores.get(Number(b.lane))??null,motor_trend:b.motor_signal?.trend??"判定保留"})).filter(x=>x.score!==null).sort((a,b)=>b.score-a.score);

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
     if((sc.best_trios||[]).some(x=>Number(x.second_lane)===b&&Number(x.third_lane)===c))value+=12;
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
;return calculate})();const rows=require('./rows.json'),snaps=require('./snaps.json');
let n=0,eq=0,storedBets=0,storedRanks=0,oldMs=0,newMs=0;const details=[];
for(const s of snaps){const rr=rows.filter(r=>r.venue_code===s.venue_code&&r.race_no===s.race_no);const roster=Object.fromEntries(rr.map(r=>[r.lane,{number:r.roster_reg}]));const d=resolveDbExhibition(rr,roster);if(!d||s.scores?.length!==6)continue;
const boats=s.scores.map(x=>{const r=x.raw_inputs;return {lane:x.lane,current:Object.fromEntries(['exhibition_time','lap_time','half_lap_time','straight_time','turn_time'].map(k=>[k,rr.find(y=>y.lane===x.lane)[k]==null?null:Number(rr.find(y=>y.lane===x.lane)[k])])),motor_signal:{trend:r.motor_trend},racer:{name:x.name,start_prediction:{average:r.start_st,count:r.start_sample_count,coverage:x.components.includes('スタート力')?2:0},history_90d:{top2_rate:r.history_90d_top2_rate,starts:r.history_90d_starts},course_fit:{delta:r.course_fit_delta,starts:r.course_fit_starts}}}});
let t=performance.now();const a=old(boats,s.scenarios);oldMs+=performance.now()-t;t=performance.now();const c=newer(boats.map(x=>({...x,current:d[x.lane]})),s.scenarios);newMs+=performance.now()-t;assert.deepEqual(a,c);assert.ok(c.bets.length);n++;eq++;const bets=JSON.stringify(c.bets)===JSON.stringify(s.bet_combinations);const ranks=JSON.stringify(c.rankings.map(x=>[x.lane,x.score]))===JSON.stringify(s.boat_rankings.map(x=>[x.lane,x.score]));storedBets+=bets;storedRanks+=ranks;details.push({race:s.venue_code+':'+s.race_no,bets,ranks});}
console.log(JSON.stringify({n,eq,storedBets,storedRanks,oldMs,newMs,details}));