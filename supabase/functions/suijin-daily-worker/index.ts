import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey,x-cron-token,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const venueNames:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
function rankMetric(boats:any[],value:(b:any)=>any,valid:(b:any)=>boolean,ascending=false){
 const eligible=boats.filter(valid).sort((a,b)=>ascending?Number(value(a))-Number(value(b)):Number(value(b))-Number(value(a)));
 const out=new Map<number,{score:number,raw:number}>();
 if(eligible.length<2)return out;
 let i=0;
 while(i<eligible.length){let j=i;const base=Number(value(eligible[i]));while(j+1<eligible.length&&Math.abs(Number(value(eligible[j+1]))-base)<.000001)j++;
 const score=100*(1-(i+j)/2/(eligible.length-1));
 for(let k=i;k<=j;k++)out.set(Number(eligible[k].lane),{score,raw:Number(value(eligible[k]))});
 i=j+1;}
 return out;
}
function isLaneOneClearTop(rankings:any[]){const a=[...rankings].sort((x,y)=>Number(y.score)-Number(x.score));return a.length>=2&&Number(a[0].lane)===1&&Number(a[0].score)>Number(a[1].score);}
function buildBets(rankings:any[],scenarios:any[]){
 if(rankings.length<3)return [];
 const score=new Map(rankings.map(x=>[Number(x.lane),Number(x.score)||0]));
 const lanes=[...score.keys()].filter(x=>Number.isInteger(x)&&x>=1&&x<=6),combos:any[]=[];
 for(const a of lanes)for(const b of lanes)if(b!==a)for(const c of lanes)if(c!==a&&c!==b){
  let value=(score.get(a)||0)*1.25+(score.get(b)||0)+(score.get(c)||0)*.75;
  for(const sc of scenarios||[]){
   if((sc.candidate_lanes||[]).map(Number).includes(a))value+=8;
   const f=(sc.finish_candidates||[]).find((x:any)=>Number(x.lane)===b);if(f)value+=Math.min(8,Number(f.top2_rate||0)*.06+Number(f.top3_rate||0)*.03);
   const t=(sc.finish_candidates||[]).find((x:any)=>Number(x.lane)===c);if(t)value+=Math.min(5,Number(t.top3_rate||0)*.04);
   if((sc.best_trios||[]).some((x:any)=>Number(x.second_lane)===b&&Number(x.third_lane)===c))value+=12;
  }
  combos.push({combo:a+"-"+b+"-"+c,score:value});
 }
 combos.sort((a,b)=>b.score-a.score||a.combo.localeCompare(b.combo));
 return isLaneOneClearTop(rankings)?combos.filter(x=>x.combo.startsWith("1-")).slice(0,6).map(x=>x.combo):combos.slice(0,10).map(x=>x.combo);
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({success:false,error:"POST only"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")??"",secretRaw=Deno.env.get("SUPABASE_SECRET_KEYS");
  const serviceKey=secretRaw?(JSON.parse(secretRaw).default??""):(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"");
  const publicKey=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"";
  if(!url||!serviceKey||!publicKey)return reply({success:false,error:"サーバー接続設定がありません"},500);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:verified,error:verifyError}=await admin.rpc("verify_suijin_cron_token",{p_token:req.headers.get("x-cron-token")??""});
  if(verifyError||verified!==true)return reply({success:false,error:"cron認証に失敗しました"},401);
  const body=await req.json().catch(()=>({}));
  const date=typeof body.date==="string"?body.date:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo"}).format(new Date());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return reply({success:false,error:"日付形式が不正です"},400);
  const verifyMode=body.mode==="verify",verifyMarker="suijin-verified-"+date+"-"+Math.floor(Date.now()/300000);
  const batch=Math.min(20,Math.max(1,Number(body.batch_size)||10));
  let jobsQuery=admin.from("auto_prediction_jobs").select("id,user_id,race_date,venue_code,venue_name,race_no,attempts,status").eq("race_date",date);
  if(verifyMode)jobsQuery=jobsQuery.eq("status","completed").or("locked_by.is.null,locked_by.neq."+verifyMarker);
  else jobsQuery=jobsQuery.in("status",["queued","failed"]).lt("attempts",3).lte("available_at",new Date().toISOString());
  const {data:jobs,error:jobError}=verifyMode?await jobsQuery.order("updated_at",{ascending:true}).order("venue_code").order("race_no").limit(batch):await jobsQuery.order("venue_code").order("race_no").limit(batch);
  if(jobError)throw jobError;
  const results:any[]=[];
  for(const job of jobs??[]){
   const now=new Date().toISOString();
   const lockPatch:any={status:"running",locked_at:now,locked_by:verifyMode?verifyMarker:"suijin-daily-worker",last_error:null,updated_at:now};
   if(!verifyMode)lockPatch.attempts=Number(job.attempts||0)+1;
   let lockQuery=admin.from("auto_prediction_jobs").update(lockPatch).eq("id",job.id);
   lockQuery=verifyMode?lockQuery.eq("status","completed"):lockQuery.in("status",["queued","failed"]);
   const {error:lockError}=await lockQuery;
   if(lockError){results.push({venue:job.venue_name,race:job.race_no,status:"lock_failed"});continue;}
   try{
    const analyze=await fetch(url+"/functions/v1/analyze-race-motors",{method:"POST",headers:{"Content-Type":"application/json","apikey":publicKey,"x-internal-service-key":serviceKey},body:JSON.stringify({date,venue_code:job.venue_code,race_no:job.race_no}),signal:AbortSignal.timeout(60000)});
    const data=await analyze.json();
    if(!analyze.ok||data.error)throw new Error(data.error||"分析API HTTP "+analyze.status);
    const boats=Array.isArray(data.boats)?data.boats:[];
    if(boats.length!==6)throw new Error("分析結果が6艇そろっていません");
    const motorScores=new Map<number,number>(),motorParts=new Map<number,any>();
    const specs=[{key:"exhibition_time",days:30,min:3,weight:.35},{key:"exhibition_time",days:180,min:10,weight:.25},{key:"straight_time",days:30,min:3,weight:.25},{key:"straight_time",days:180,min:10,weight:.15}];
    for(const spec of specs){
     const eligible=boats.filter(x=>{const h=x.history?.find((v:any)=>v.days===spec.days);return !!x.motor_number&&h?.[spec.key]!=null&&Number(h[spec.key+"_count"])>=spec.min;}).sort((x,y)=>Number(x.history.find((h:any)=>h.days===spec.days)[spec.key])-Number(y.history.find((h:any)=>h.days===spec.days)[spec.key]));
     if(eligible.length<2)continue;
     let i=0;while(i<eligible.length){let j=i;const base=Number(eligible[i].history.find((h:any)=>h.days===spec.days)[spec.key]);while(j+1<eligible.length&&Math.abs(Number(eligible[j+1].history.find((h:any)=>h.days===spec.days)[spec.key])-base)<=.000001)j++;
      const rank=100*(1-(i+j)/2/(eligible.length-1));
      for(let k=i;k<=j;k++){const lane=Number(eligible[k].lane),p=motorParts.get(lane)||{weighted:0,weight:0,count:0,metrics:new Set()};p.weighted+=rank*spec.weight;p.weight+=spec.weight;p.count++;p.metrics.add(spec.key);motorParts.set(lane,p);}
      i=j+1;
     }
    }
    for(const [lane,p] of motorParts)if(p.count>=2&&p.weight>0&&p.metrics.has("exhibition_time")&&p.metrics.has("straight_time"))motorScores.set(lane,Math.round(p.weighted/p.weight));
    const parts=new Map<number,any>();for(const b of boats)parts.set(Number(b.lane),{weighted:0,weight:0,components:[],breakdown:[]});
    for(const b of boats){const p=parts.get(Number(b.lane)),m=motorScores.get(Number(b.lane));if(m!==undefined){p.weighted+=m*.40;p.weight+=.40;p.components.push("モーター");p.breakdown.push({component:"モーター",score:m,weight:.40,raw_value:m});}}
    const addMetric=(name:string,value:(b:any)=>any,weight:number,valid:(b:any)=>boolean,ascending=false)=>{
     const ranked=rankMetric(boats,value,valid,ascending);for(const b of boats){const r=ranked.get(Number(b.lane));if(!r)continue;const p=parts.get(Number(b.lane));p.weighted+=r.score*weight;p.weight+=weight;p.components.push(name);p.breakdown.push({component:name,score:Number(r.score.toFixed(2)),weight,raw_value:r.raw});}
    };
    addMetric("スタート力",x=>x.racer?.start_comparison?.predicted_actual_st??x.racer?.start_prediction?.average,.25,x=>x.racer?.start_comparison?.predicted_actual_st!=null||(x.racer?.start_prediction?.average!=null&&Number(x.racer?.start_prediction?.count)>=5&&Number(x.racer?.start_prediction?.coverage)>=2),true);
    addMetric("選手近況",x=>x.racer?.history_90d?.top2_rate,.20,x=>Number(x.racer?.history_90d?.starts)>=10&&x.racer?.history_90d?.top2_rate!=null);
    addMetric("コース適性",x=>x.racer?.course_fit?.delta,.15,x=>Number(x.racer?.course_fit?.starts)>=5&&x.racer?.course_fit?.delta!=null);
    const rankings=boats.map(b=>{const p=parts.get(Number(b.lane)),score=p.weight>=.40&&p.components.length>=2?Math.round(p.weighted/p.weight):null;return {lane:Number(b.lane),name:b.racer?.name??null,score,motor_score:motorScores.get(Number(b.lane))??null,motor_trend:b.motor_signal?.trend??"判定保留",score_status:score===null?"材料不足":"確定",available_weight:Number(p.weight.toFixed(2)),component_count:p.components.length,components:p.components,score_breakdown:p.breakdown};}).filter(x=>x.score!==null).sort((a,b)=>b.score-a.score);
    const boatScoreSnapshots=boats.map(boat=>{
     const p=parts.get(Number(boat.lane))||{weighted:0,weight:0,components:[],breakdown:[]};
     const score=rankings.find(x=>Number(x.lane)===Number(boat.lane))?.score??null;
     return {lane:Number(boat.lane),name:boat.racer?.name??null,motorScore:motorScores.get(Number(boat.lane))??null,motor_score:motorScores.get(Number(boat.lane))??null,motor_trend:boat.motor_signal?.trend??"判定保留",score,score_status:score!==null?"確定":"材料不足",score_note:score!==null?"必要な評価材料を満たして算出":p.weight<.40?"有効な評価材料の重みが0.40未満":"有効な評価項目が2項目未満",available_weight:Number(p.weight.toFixed(2)),component_count:p.components.length,components:[...p.components],score_breakdown:p.breakdown,raw_inputs:{motor_score:motorScores.get(Number(boat.lane))??null,motor_trend:boat.motor_signal?.trend??null,start_st:boat.racer?.start_comparison?.predicted_actual_st??boat.racer?.start_prediction?.average??null,start_sample_count:boat.racer?.start_prediction?.count??null,history_90d_top2_rate:boat.racer?.history_90d?.top2_rate??null,history_90d_starts:boat.racer?.history_90d?.starts??null,course_fit_delta:boat.racer?.course_fit?.delta??null,course_fit_starts:boat.racer?.course_fit?.starts??null}};
    });
    const scenarios=Array.isArray(data.attack_scenarios?.scenarios)?data.attack_scenarios.scenarios:[];
    let bets=buildBets(rankings,scenarios);
    if(rankings.length<3||!bets.length)throw new Error("評価材料不足のため買い目生成を保留");
    const {data:existing,error:existingError}=await admin.from("race_prediction_trials").select("id,bet_combinations,outcome_status").eq("user_id",job.user_id).eq("race_date",date).eq("venue_code",job.venue_code).eq("race_no",job.race_no).in("engine_version",["hybrid_trial_v0.3","standard_v1"]).limit(1);
    if(existingError)throw existingError;
    let savedId=existing?.[0]?.id;
    if(existing?.length){
     const preserved=(existing[0].bet_combinations||[]).length>0||existing[0].outcome_status==="matched"||existing[0].result_status==="matched";
     if(preserved){bets=[...(existing[0].bet_combinations||bets)];}
     else{
      const {error:updateError}=await admin.from("race_prediction_trials").update({engine_version:"standard_v1",priority_type:"STANDARD",boat_rankings:rankings,scenario_snapshot:{scenarios,summary:data.attack_scenarios?.summary??null,eligibility:{mode:"STANDARD"}},bet_combinations:bets,unit_stake_yen:100,investment_yen:bets.length*100,forecast_snapshot:{engine_version:"standard_v1",generated_at:now,bet_strategy:isLaneOneClearTop(rankings)?"1号艇1着評価・6点":"全艇総合評価順位ベース・10点",bet_combinations:bets},updated_at:now}).eq("id",savedId).eq("user_id",job.user_id);
      if(updateError)throw updateError;
     }
    }else{
     const {data:inserted,error:insertError}=await admin.from("race_prediction_trials").insert({user_id:job.user_id,race_date:date,venue_code:job.venue_code,venue_name:job.venue_name||venueNames[Number(job.venue_code)],race_no:job.race_no,engine_version:"standard_v1",priority_type:"STANDARD",boat_rankings:rankings,scenario_snapshot:{scenarios,summary:data.attack_scenarios?.summary??null,eligibility:{mode:"STANDARD"}},input_snapshot:{generated_at:now,source:data.source??null,boat_score_snapshots:boatScoreSnapshots,score_rule:{version:"standard_score_v1",minimum_weight:.40,minimum_components:2,weights:{motor:.40,start:.25,recent_form:.20,course_fit:.15}}},bet_combinations:bets,unit_stake_yen:100,investment_yen:bets.length*100,forecast_snapshot:{engine_version:"standard_v1",generated_at:now,bet_strategy:isLaneOneClearTop(rankings)?"1号艇1着評価・6点":"全艇総合評価順位ベース・10点",bet_combinations:bets},outcome_status:"pending"}).select("id").single();
     if(insertError)throw insertError;savedId=inserted.id;
    }
    // 12/5〜12/7：A/B4/B1を実購入とは分離したシャドー記録として保存
    if(date>="2026-12-05"&&date<="2026-12-07"){
     const allScores=boatScoreSnapshots.map(x=>({lane:Number(x.lane),name:x.name,score:x.score===null?null:Number(x.score)}));
     const scoreByLane=new Map(allScores.map(x=>[x.lane,x.score]));
     const scored=allScores.filter(x=>x.score!==null&&Number.isFinite(Number(x.score)));
     const shadowCombos:any[]=[];
     for(const a of scored)for(const b of scored)for(const c of scored){
      if(a.lane===b.lane||a.lane===c.lane||b.lane===c.lane)continue;
      const rankScore=Number(a.score)*1.25+Number(b.score)+Number(c.score)*.75;
      shadowCombos.push({combo:String(a.lane)+"-"+String(b.lane)+"-"+String(c.lane),rankScore,lanes:[a.lane,b.lane,c.lane]});
     }
     shadowCombos.sort((x,y)=>y.rankScore-x.rankScore||x.combo.localeCompare(y.combo));
     const maxPoints=bets.length;
     const variants:any[]=[{variant:"A",combos:bets}];
     const b1=shadowCombos.filter(x=>Number(scoreByLane.get(x.lanes[0]))>=50).slice(0,maxPoints).map(x=>x.combo);
     const b4=shadowCombos.filter(x=>x.lanes.filter((lane:number)=>Number(scoreByLane.get(lane))>=50).length>=2).slice(0,maxPoints).map(x=>x.combo);
     variants.push({variant:"B1",combos:b1},{variant:"B4",combos:b4});
     const shadowRows=variants.map(v=>({user_id:job.user_id,race_date:date,venue_code:job.venue_code,venue_name:job.venue_name||venueNames[Number(job.venue_code)],race_no:job.race_no,variant:v.variant,engine_version:"shadow_score50_v1",bet_combinations:v.combos,unit_stake_yen:100,investment_yen:v.combos.length*100,score_snapshot:allScores,source_trial_id:savedId}));
     const {error:shadowError}=await admin.from("suijin_shadow_prediction_trials").upsert(shadowRows,{onConflict:"user_id,race_date,venue_code,race_no,variant",ignoreDuplicates:true});
     if(shadowError)throw shadowError;
    }
    // 既存の穴ロジック・パターン8定義を同じキー・条件でサーバー側検証する。
    const racerNames=boatScoreSnapshots.map(x=>String(x.name||"").trim()).filter(Boolean);
    const fromDate=new Date(date+"T12:00:00Z");fromDate.setUTCDate(fromDate.getUTCDate()-180);
    const historyFrom=fromDate.toISOString().slice(0,10);
    const historyByName=new Map<string,any>(),raceDayByName=new Map<string,any>(),recent10ByName=new Map<string,number[]>();
    if(racerNames.length){
     const {data:todayRows,error:todayError}=await admin.from("historical_racer_entries").select("racer_name,actual_course,actual_st,finish_rank,decision_method").eq("user_id",job.user_id).eq("race_date",date).in("racer_name",racerNames);
     if(todayError)throw todayError;
     for(const h of todayRows||[])raceDayByName.set(String(h.racer_name||"").trim(),h);
     let offset=0;while(true){
      const {data:historyRows,error:historyError}=await admin.from("historical_racer_entries").select("racer_name,actual_course,decision_method,race_date,race_no,actual_st,actual_st_is_f").eq("user_id",job.user_id).in("racer_name",racerNames).gte("race_date",historyFrom).lt("race_date",date).order("race_date",{ascending:false}).order("race_no",{ascending:false}).range(offset,offset+999);
      if(historyError)throw historyError;const page=historyRows||[];
      for(const h of page){const name=String(h.racer_name||"").trim(),course=Number(h.actual_course),decision=String(h.decision_method||"").trim();if(!name)continue;if(h.actual_st!==null&&h.actual_st!==undefined&&!h.actual_st_is_f&&Number.isFinite(Number(h.actual_st))&&Number(h.actual_st)>0){if(!recent10ByName.has(name))recent10ByName.set(name,[]);const recent=recent10ByName.get(name)!;if(recent.length<10)recent.push(Number(h.actual_st));}if(course<1||course>6||!decision)continue;if(!historyByName.has(name))historyByName.set(name,{});const byCourse=historyByName.get(name);if(!byCourse[course])byCourse[course]={total:0,methods:{}};const g=byCourse[course];g.total++;g.methods[decision]=(g.methods[decision]||0)+1;}
      if(page.length<1000)break;offset+=1000;
     }
    }
    const {data:exRows,error:exError}=await admin.from("historical_motor_entries").select("lane,motor_number,exhibition_time,exhibition_st,straight_time,turn_time,lap_time,half_lap_time,actual_course,source_data").eq("user_id",job.user_id).eq("race_date",date).eq("venue_code",job.venue_code).eq("race_no",job.race_no).limit(6);
    if(exError)throw exError;const exByLane=new Map((exRows||[]).map(x=>[Number(x.lane),x]));
    const methodBoats=boatScoreSnapshots.map(b=>{
     const raw=b.raw_inputs||{},today=raceDayByName.get(String(b.name||"").trim())||{},hist=historyByName.get(String(b.name||"").trim())||{},courseStats:any={};
     for(let course=1;course<=6;course++){const g=hist[course];if(!g)continue;const methods=g.methods||{},total=g.total||0,dominant=Object.entries(methods).sort((a:any,b:any)=>b[1]-a[1])[0]?.[0]||"";courseStats[course]={dominant_method:dominant,makuri_rate:total?(Number(methods["まくり"]||0)+Number(methods["まくり差し"]||0))/total*100:0,makuri_sashi_rate:total?Number(methods["まくり差し"]||0)/total*100:0,starts:total,method_counts:methods};}
     const ex:any=exByLane.get(Number(b.lane))||{};
     const breakdown=b.score_breakdown||[],courseComponent=breakdown.find((x:any)=>String(x.component||"").includes("コース適性"));
     const recent=recent10ByName.get(String(b.name||"").trim())||[],racerSource=ex.source_data?.racer||{};return {...b,lane:Number(b.lane),overallScore:Number(b.score),motorScore:Number(raw.motor_score),averageSt:Number(raw.start_st),recent10AvgSt:recent.length>=10?recent.reduce((a,v)=>a+v,0)/10:null,motor2Rate:Number(racerSource.motor_top_2_percent??ex.source_data?.motor_top_2_percent),tilt:Number(racerSource.tilt_adjustment??racerSource.tilt??ex.source_data?.tilt_adjustment??ex.source_data?.tilt),courseFit:Number(raw.course_fit_delta??courseComponent?.score),attackProfile:{course:courseStats},exhibitionTime:ex.exhibition_time??null,exhibitionSt:ex.exhibition_st??null,straightTime:ex.straight_time??null,turnTime:ex.turn_time??null,lapTime:ex.lap_time??null,halfLapTime:ex.half_lap_time??null,actualSt:Number(today.actual_st),finishRank:Number(today.finish_rank),decisionMethod:String(today.decision_method||""),actualCourse:Number(today.actual_course??ex.actual_course)};
    }).sort((a,b)=>a.lane-b.lane);
    const mDefs:any[]=[
     {category:"logic",key:"logic_3_top",name:"ロジック①｜3号艇優位型",bets:["312","314","315","321","324","325"]},
     {category:"logic",key:"logic_inner_123",name:"ロジック②｜内3艇・差し＋まくり差し型",bets:["123","132","213","231","312","321"]},
     {category:"pattern",key:"pattern_4_start_5_follow",name:"パターン①｜4号艇スタート一撃＋5号艇連動型",bets:(()=>{const a:string[]=[];for(const second of [1,5])for(let third=1;third<=6;third++)if(third!==4&&third!==second)a.push("4"+second+third);for(let third=1;third<=6;third++)if(third!==5&&third!==4)a.push("54"+third);return [...new Set(a)];})()},
     {category:"pattern",key:"pattern_3course_late_avg_fast_actual",name:"パターン②｜3コース平均ST遅め・本番先手まくり型",bets:[],afterRace:true},
     {category:"pattern",key:"pattern_4_start_fast_motor1",name:"パターン③｜4コース・スタート優位＋1号艇機力上位型",bets:(()=>{const a:string[]=[];for(let t=1;t<=6;t++)if(t!==1&&t!==4)a.push("41"+t);for(const s of [2,3,5,6])a.push("4"+s+"1");return a;})()},
     {category:"pattern",key:"pattern_same_day_multi_exhibition_leaders",name:"パターン④｜当日展示・複数項目最速型",bets:[],afterExhibition:true},
     {category:"pattern",key:"pattern_4_start_gap_3_score",name:"パターン⑤｜4号艇スタート優位＋3号艇低スコア型",bets:(()=>{const a:string[]=[];for(const second of [1,5])for(let t=1;t<=6;t++)if(t!==4&&t!==second)a.push("4"+second+t);return a;})()},
     {category:"pattern",key:"pattern_35_branch",name:"パターン⑥｜35-35分岐型",bets:(()=>{const a:string[]=[];for(const first of [3,5])for(const second of [5,3])if(first!==second)for(let t=1;t<=6;t++)if(t!==first&&t!==second)a.push(""+first+second+t);for(let t=1;t<=6;t++)if(t!==5&&t!==1)a.push("51"+t);return [...new Set(a)];})()},
     {category:"pattern",key:"pattern_56_5_first_20261206",name:"パターン⑦｜56・5号艇先着型（12/6追加）",bets:["561","562","563","564"]},
     {category:"pattern",key:"pattern_56_6_reversal_20261206",name:"パターン⑧｜56・6号艇逆転型（12/6追加）",bets:["651","652","653","654"]},
     {category:"pattern",key:"pattern_45_linked_20261206",name:"45連動型（12/6追加）",bets:["451","452","453","456","541","542","543","546"]},
     {category:"pattern",key:"pattern_45_reverse_20261206",name:"45連動型・逆転（12/6追加）",bets:["451","452","453","456","541","542","543","546"]},
     {category:"pattern",key:"pattern_35_linked_20261206",name:"35連動型（12/6追加）",bets:["351","352","354","356","531","532","534","536"]},
     {category:"pattern",key:"pattern_35_reverse_20261206",name:"35連動型・逆転（12/6追加）",bets:["531","532","534","536","351","352","354","356"]},
     {category:"pattern",key:"pattern_3course_attack_20261206",name:"3コース攻撃型（12/6追加）",bets:["341","342","345","346","431","432","435","436"]},
     {category:"pattern",key:"pattern_6head_5course_exhibition_top3_20261206",name:"6頭・5コース展示上位型（12/6追加・事後抽出）",bets:["641","642","643","621","623","624","631","632","634"],afterRace:true,afterExhibition:true},
     {category:"pattern",key:"pattern_6head_6course_tilt_plus_20261206",name:"6頭・6コースチルト伸び型（12/6追加・事後抽出）",bets:["632","634","635","642","643","645","652","653","654"],afterRace:true,afterExhibition:true}
    ];
    const num=(v:any)=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
    const methodMatch=(key:string,boats:any[])=>{
     const by=new Map(boats.map(b=>[Number(b.lane),b])),score=(b:any)=>Number(b?.overallScore??b?.score),fit=(b:any)=>Number(b?.courseFit),st=(b:any)=>Number(b?.averageSt),valid=(n:number)=>by.has(n);
     const method=(b:any,c:number)=>String(b?.attackProfile?.course?.[String(c)]?.dominant_method||b?.attackProfile?.course?.[c]?.dominant_method||b?.attackProfile?.dominant_method||"");
     if(key==="logic_3_top"){const b3:any=by.get(3),b1:any=by.get(1),b2:any=by.get(2);return !!(b3&&b1&&b2&&Number.isFinite(score(b3))&&score(b3)>=Math.max(...boats.map(score).filter(Number.isFinite))&&Number.isFinite(fit(b3))&&fit(b3)>=Math.max(...boats.map(fit).filter(Number.isFinite))&&Number.isFinite(st(b3))&&Number.isFinite(st(b1))&&st(b3)<st(b1));}
     if(key==="logic_inner_123")return [1,2,3].every(valid)&&[1,2,3].every(n=>Number.isFinite(score(by.get(n))))&&method(by.get(2),2)==="差し"&&method(by.get(3),3)==="まくり差し";
     if(key==="pattern_4_start_5_follow"){const b4:any=by.get(4),b5:any=by.get(5);if(!b4||!b5)return false;const st4=st(b4),inner=[1,2,3].map(n=>st(by.get(n))).filter(v=>Number.isFinite(v)&&v>0),c4=b4.attackProfile?.course?.["4"]||{},m4=String(c4.dominant_method||b4.attackProfile?.dominant_method||""),ms=boats.map(b=>Number(b.motorScore)).filter(Number.isFinite),m5=Number(b5.motorScore),attack=["まくり","まくり差し"].some(x=>m4.includes(x))||Number(c4.makuri_rate||0)>=10||Number(c4.makuri_sashi_rate||0)>=10,mid=ms.length>=4&&Number.isFinite(m5)&&m5>=ms.sort((a,b)=>a-b)[Math.floor((ms.length-1)/2)];return Number.isFinite(st4)&&st4>0&&inner.length>=2&&st4<=Math.min(...inner)&&attack&&mid;}
     if(key==="pattern_3course_late_avg_fast_actual"){const b1:any=by.get(1),b2:any=by.get(2),b3:any=by.get(3);if(!b1||!b2||!b3)return false;const a=st(b1),b=st(b2),c=st(b3),actual=Number(b3.actualSt),actuals=boats.map(x=>Number(x.actualSt)).filter(v=>Number.isFinite(v)&&v>0);return Number.isFinite(a)&&Number.isFinite(b)&&Number.isFinite(c)&&c>Math.max(a,b)&&Number.isFinite(actual)&&actual>0&&actuals.length>=4&&actual===Math.min(...actuals)&&Number(b3.finishRank)===1&&String(b3.decisionMethod||"").includes("まくり");}
     if(key==="pattern_same_day_multi_exhibition_leaders"){const b3:any=by.get(3);if(!b3)return false;const metrics=["lapTime","turnTime","straightTime"],validMetrics=metrics.filter(k=>boats.filter(b=>Number.isFinite(Number(b[k]))&&Number(b[k])>0).length>=4);if(validMetrics.length<2)return false;const leaders=validMetrics.filter(k=>{const v=Number(b3[k]),values=boats.map(x=>Number(x[k])).filter(x=>Number.isFinite(x)&&x>0);return Number.isFinite(v)&&v>0&&v===Math.min(...values);}).length;return leaders>=2;}
     if(key==="pattern_4_start_fast_motor1"){const b4:any=by.get(4),b1:any=by.get(1);if(!b4||!b1)return false;const ss=boats.map(st).filter(v=>Number.isFinite(v)&&v>0),ms=boats.map(x=>x?.motorScore).filter(v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))).map(Number),s4=st(b4),m1=Number(b1.motorScore);return ss.length>=4&&Number.isFinite(s4)&&s4>0&&s4===Math.min(...ss)&&ms.length>=4&&Number.isFinite(m1)&&m1>0&&m1===Math.max(...ms);}
     if(key==="pattern_4_start_gap_3_score"){const b3:any=by.get(3),b4:any=by.get(4);if(!b3||!b4)return false;const s3=st(b3),s4=st(b4),v3=score(b3),v4=score(b4);return Number.isFinite(s3)&&s3>0&&Number.isFinite(s4)&&s4>0&&(s3-s4)>=.03&&Number.isFinite(v3)&&Number.isFinite(v4)&&v4>v3;}
     if(key==="pattern_35_branch"){const b3:any=by.get(3),b5:any=by.get(5);if(!b3||!b5)return false;const pct=(boat:any,course:number,keys:string[])=>{const roots=[boat?.attackProfile?.course?.[String(course)],boat?.attackProfile?.course?.[course],boat?.attackProfile,boat?.decisionMethodStats?.[course],boat?.courseStats?.[course],boat];for(const root of roots)for(const k of keys){const v=Number(root?.[k]);if(root?.[k]!==null&&root?.[k]!==undefined&&root?.[k]!==""&&Number.isFinite(v))return v>1?v:v*100;}return NaN;};if(!(pct(b3,3,["makuri_rate","makuriRate","makuri"])>=10&&pct(b5,5,["makuri_sashi_rate","makuriSashiRate","makuri_sashi"])>=10))return false;const metrics=[{key:"averageSt",value:b3.averageSt,lower:true},{key:"courseFit",value:b3.courseFit,lower:false},{key:"straightTime",value:b3.straightTime,lower:true},{key:"turnTime",value:b3.turnTime,lower:true},{key:"exhibitionTime",value:b3.exhibitionTime,lower:true}];return metrics.some(m=>{const v=Number(m.value),values=boats.map(x=>x[m.key]).filter(num).map(Number);if(!num(m.value)||values.length<4)return false;return v===(m.lower?Math.min(...values):Math.max(...values));});}
     if(["pattern_45_linked_20261206","pattern_45_reverse_20261206","pattern_35_linked_20261206","pattern_35_reverse_20261206"].includes(key)){const a=key.startsWith("pattern_45")?by.get(4):by.get(3),b=by.get(5);if(!a||!b)return false;const sa=st(a),sb=st(b),ea=Number(a.exhibitionTime),eb=Number(b.exhibitionTime);if(![sa,sb,ea,eb].every(v=>Number.isFinite(v)&&v>0))return false;const reverse=key.endsWith("_reverse_20261206");return reverse?(sb<sa&&ea<eb):(sa<sb&&eb<ea);}
     if(key==="pattern_3course_attack_20261206"){const b3:any=by.get(3),c=b3?.attackProfile?.course?.["3"]||b3?.attackProfile?.course?.[3]||{};const rate=Number(c.makuri_rate);return Number.isFinite(rate)&&rate>=80;}
     if(key==="pattern_6head_5course_exhibition_top3_20261206"){const b6:any=by.get(6);if(!b6||Number(b6.actualCourse)!==5)return false;const complete=boats.length===6&&boats.every(b=>num(b.exhibitionTime)&&Number(b.exhibitionTime)>0&&num(b.exhibitionSt)&&Number(b.exhibitionSt)>0);if(!complete)return false;const er=1+boats.filter(b=>Number(b.exhibitionTime)<Number(b6.exhibitionTime)).length,sr=1+boats.filter(b=>Number(b.exhibitionSt)<Number(b6.exhibitionSt)).length;return er<=3&&sr<=3;}
     if(key==="pattern_6head_6course_tilt_plus_20261206"){const b6:any=by.get(6),tilt=Number(b6?.tilt);if(!b6||Number(b6.actualCourse)!==6||!Number.isFinite(tilt)||tilt<=0)return false;const complete=boats.length===6&&boats.every(b=>num(b.exhibitionTime)&&Number(b.exhibitionTime)>0);return complete&&1+boats.filter(b=>Number(b.exhibitionTime)<Number(b6.exhibitionTime)).length<=3;}
     if(key==="pattern_56_5_first_20261206"||key==="pattern_56_6_reversal_20261206"){const b5:any=by.get(5),b6:any=by.get(6),inner=[1,2,3,4].map(n=>by.get(n));if(!b5||!b6||inner.some(b=>!b))return false;const avg=inner.map(b=>Number(b.averageSt)),innerAvg=avg.every(v=>Number.isFinite(v)&&v>0)?avg.reduce((a,v)=>a+v,0)/4:NaN,st5=Number(b5.recent10AvgSt),st6=Number(b6.recent10AvgSt),ex5=Number(b5.exhibitionTime),ex6=Number(b6.exhibitionTime);if(![innerAvg,st5,st6,ex5,ex6].every(Number.isFinite))return false;const common=st5<=.16&&st6<=.16&&st5<innerAvg&&st6<innerAvg&&ex5<ex6;if(key==="pattern_56_5_first_20261206")return common;const m5=Number(b5.motor2Rate),m6=Number(b6.motor2Rate);return common&&innerAvg>=.22&&Number.isFinite(m5)&&Number.isFinite(m6)&&m5>m6;}
     return false;
    };
    const methodRows:any[]=[];
    if(methodBoats.length===6&&methodBoats.every(b=>Number.isInteger(b.lane)&&b.lane>=1&&b.lane<=6)){
     for(const def of mDefs){
      const hasEarly=methodBoats.every(b=>num(b.overallScore)&&num(b.averageSt));
      if(!hasEarly)continue;
      if(def.afterRace&&!methodBoats.some(b=>Number.isFinite(b.actualSt)&&b.actualSt>0&&b.finishRank>0&&b.decisionMethod))continue;
      if(def.afterExhibition&&!["pattern_6head_5course_exhibition_top3_20261206","pattern_6head_6course_tilt_plus_20261206"].includes(def.key)&&["lapTime","turnTime","straightTime"].filter(k=>methodBoats.filter(b=>num(b[k])&&Number(b[k])>0).length>=4).length<2)continue;
      if(def.key==="pattern_35_branch"&&!methodBoats.some(b=>(num(b.exhibitionTime)&&Number(b.exhibitionTime)>0)||num(b.straightTime)||num(b.turnTime))){const b3=methodBoats.find(b=>b.lane===3),standout=["averageSt","courseFit"].some(key=>{const v=Number(b3?.[key]),values=methodBoats.map(x=>Number(x[key])).filter(num);return num(v)&&values.length>=4&&v===(key==="averageSt"?Math.min(...values):Math.max(...values));});if(!standout)continue;}
      if(!methodMatch(def.key,methodBoats))continue;
      let testBets=[...(def.bets||[])];
      if(def.key==="pattern_4_start_5_follow"){const b5=methodBoats.find(b=>b.lane===5),c5=historyByName.get(String(b5?.name||"").trim())?.[5],m5=c5?.methods||{},n5=Number(c5?.total||0),fiveSashi=n5>0&&Number(m5["まくり差し"]||0)/n5>=.10;if(!fiveSashi)testBets=testBets.filter(x=>!x.startsWith("54"));}
      const ruleNotes:Record<string,string>={logic_3_top:"初回予想6艇評価：3号艇が総合評価・コース適性とも最上位、平均STが1号艇より速い",logic_inner_123:"初回予想6艇評価＋過去180日実績：2号艇の実コース2決まり手最多が差し、3号艇の実コース3決まり手最多がまくり差し",pattern_4_start_5_follow:"4号艇の平均STが内3艇の最速以上、4号艇にまくり系実績があり、5号艇モーター評価が中央値以上",pattern_3course_late_avg_fast_actual:"3号艇の平均STは1・2号艇より遅いが、本番STは全艇最速で、3号艇がまくりで1着（事後検証）",pattern_same_day_multi_exhibition_leaders:"当日オリジナル展示の1周・回り足・直線のうち、同じ艇が2項目以上で最速（展示後検証）",pattern_4_start_fast_motor1:"4号艇が平均ST最速、1号艇のモーター評価が全艇最上位",pattern_4_start_gap_3_score:"4号艇が3号艇より平均STで0.03秒以上速く、総合評価も上回る",pattern_35_branch:"3号艇のまくり率・5号艇のまくり差し率が各10%以上で、3号艇が平均ST・コース適性・展示項目のいずれかで突出",pattern_56_5_first_20261206:"5・6号艇の直近10走平均STがともに0.16以下かつ内側4艇平均より速く、5号艇展示タイムが6号艇より速い",pattern_56_6_reversal_20261206:"内側4艇平均ST0.22以上、5・6号艇の直近10走平均STがともに0.16以下かつ内側平均より速く、5号艇展示タイム・モーター2連率が6号艇より優位",pattern_45_linked_20261206:"4号艇平均STが5号艇より速く、5号艇展示タイムが4号艇より速い",pattern_45_reverse_20261206:"5号艇平均STが4号艇より速く、4号艇展示タイムが5号艇より速い",pattern_35_linked_20261206:"3号艇平均STが5号艇より速く、5号艇展示タイムが3号艇より速い",pattern_35_reverse_20261206:"5号艇平均STが3号艇より速く、3号艇展示タイムが5号艇より速い",pattern_3course_attack_20261206:"3号艇選手の3コース決まり手率（まくり＋まくり差し）が80%以上",pattern_6head_5course_exhibition_top3_20261206:"6号艇の実進入コースが5コース。展示タイム・展示STがともに上位3位以内",pattern_6head_6course_tilt_plus_20261206:"6号艇の実進入コースが6コース、チルトがプラス、展示タイムが上位3位以内"};
      methodRows.push({user_id:job.user_id,race_date:date,venue_code:job.venue_code,venue_name:job.venue_name||venueNames[Number(job.venue_code)],race_no:job.race_no,method_category:def.category,method_key:def.key,method_name:def.name,condition_snapshot:{rule_version:"2026-12-04-v4",rule_note:ruleNotes[def.key],boats:methodBoats.map(b=>({lane:b.lane,name:b.name,overallScore:b.overallScore,motorScore:b.motorScore,averageSt:b.averageSt,actualSt:b.actualSt,finishRank:b.finishRank,decisionMethod:b.decisionMethod,courseFit:b.courseFit,attackProfile:b.attackProfile,exhibitionTime:b.exhibitionTime,straightTime:b.straightTime,turnTime:b.turnTime,lapTime:b.lapTime}))},forecast_snapshot:{engine_version:"standard_v1",original_bets:bets,source:"suijin-daily-worker"},test_bets:testBets,unit_stake_yen:100,investment_yen:testBets.length*100,result_status:"pending"});
     }
    }
    if(methodRows.length){const {error:methodError}=await admin.from("prediction_method_trials").upsert(methodRows,{onConflict:"user_id,race_date,venue_code,race_no,method_key",ignoreDuplicates:true});if(methodError)throw methodError;}
    // 保存済み初回評価から、既存の2種類のレースパターンを独立抽出する（既存スナップショットは上書きしない）。
    const ranked=[...rankings].sort((a,b)=>Number(b.score)-Number(a.score)||Number(a.lane)-Number(b.lane));
    const patternRows:any[]=[];
    const make45=(pair:number[],thirdLane:number)=>{const out:string[]=[];for(const a of pair)for(const b of pair)if(a!==b)for(let c=1;c<=6;c++)if(c!==a&&c!==b)out.push(""+a+b+c);for(const a of pair)for(const b of pair)if(a!==b)out.push(""+thirdLane+a+b);return [...new Set(out)];};
    if(ranked.length>=6&&ranked[0].lane===4&&ranked[1].lane===5&&ranked[2].lane===3){
     patternRows.push({user_id:job.user_id,race_date:date,venue_code:job.venue_code,venue_name:job.venue_name||venueNames[Number(job.venue_code)],race_no:job.race_no,pattern_type:"45_attack",pattern_snapshot:{boat_rankings:ranked,score_gap:Number(ranked[0].score)-Number(ranked[1].score),rule:"総合評価1位=4号艇、2位=5号艇、3位=3号艇。機力評価・モーター傾向を含む抽出時スナップショット。"},test_bets:make45([4,5],3),unit_stake_yen:100,investment_yen:1000});
    }
    const oneFour=ranked.filter(x=>x.lane===1||x.lane===4).sort((a,b)=>Number(b.score)-Number(a.score));
    if(ranked.length>=2&&oneFour.length===2&&ranked[0].lane!==ranked[1].lane&&ranked[0].lane===oneFour[0].lane&&ranked[1].lane===oneFour[1].lane&&Math.abs(Number(oneFour[0].score)-Number(oneFour[1].score))<=5){
     const byLane=new Map(ranked.map(x=>[Number(x.lane),x]));
     const rating=(lane:number)=>{const b:any=byLane.get(lane)||{},overall=Number(b.score),motor=Number(b.motor_score),trend=String(b.motor_trend||"");return (Number.isFinite(overall)?overall:0)*.55+(Number.isFinite(motor)?motor:0)*.40+(trend==="上向き"?5:trend==="下向き"?-5:0);};
     const r2=rating(2),r3=rating(3),preferred=r2>=r3?2:3,other=preferred===2?3:2;
     const outside=[1,4,5,6].sort((a,b)=>rating(b)-rating(a)||a-b),six:string[]=[];
     for(const third of outside.slice(0,2))six.push(""+preferred+other+third);
     for(const second of outside.slice(0,2))six.push(""+preferred+second+other);
     for(const third of outside.slice(0,2))six.push(""+other+preferred+third);
     const hybrid=[...new Set(six)].slice(0,6),fixed45:string[]=[];
     for(const a of [4,5])for(const b of [4,5])if(a!==b)for(let c=1;c<=6;c++)if(c!==a&&c!==b)fixed45.push(""+a+b+c);
     const combined=[...new Set([...fixed45,...hybrid])];
     patternRows.push({user_id:job.user_id,race_date:date,venue_code:job.venue_code,venue_name:job.venue_name||venueNames[Number(job.venue_code)],race_no:job.race_no,pattern_type:"1_4_close",pattern_snapshot:{boat_rankings:ranked,score_gap:Math.abs(Number(oneFour[0].score)-Number(oneFour[1].score)),rule:"総合評価上位2艇が1号艇・4号艇で、評価差5点以内。機力評価・モーター傾向を含む抽出時スナップショット。",hybrid_strategy:"45-45-全8点＋2/3号艇のレース別評価6点",inside_evaluation:{bets:hybrid,preferred,other,score2:Number(r2.toFixed(2)),score3:Number(r3.toFixed(2)),outside_order:outside,reason:"総合評価55%＋モーター評価40%＋機力傾向補正（上向き+5／下向き-5）で2・3号艇を比較。"}},test_bets:combined,unit_stake_yen:100,investment_yen:combined.length*100});
    }
    if(patternRows.length){const {error:patternError}=await admin.from("race_pattern_trials").upsert(patternRows,{onConflict:"user_id,race_date,venue_code,race_no,pattern_type",ignoreDuplicates:true});if(patternError)throw patternError;}
    await admin.from("auto_prediction_jobs").update({status:"completed",locked_by:verifyMode?verifyMarker:"suijin-daily-worker",forecast_snapshot:verifyMode?undefined:{engine_version:"standard_v1",race_prediction_trial_id:savedId,bet_combinations:bets},bet_combinations:verifyMode?undefined:bets,unit_stake_yen:verifyMode?undefined:100,generated_at:verifyMode?undefined:now,completed_at:verifyMode?undefined:now,last_error:null,updated_at:now}).eq("id",job.id);
    results.push({venue:job.venue_name,race:job.race_no,status:"completed",bets:bets.length});
   }catch(e){
    const msg=String(e instanceof Error?e.message:(()=>{try{return JSON.stringify(e)}catch{return String(e)}})()).slice(0,900);
    await admin.from("auto_prediction_jobs").update({status:verifyMode?"completed":(Number(job.attempts||0)+1>=3?"failed":"queued"),last_error:msg,locked_at:null,locked_by:verifyMode?verifyMarker:null,attempts:verifyMode?job.attempts:Number(job.attempts||0)+1,updated_at:new Date().toISOString()}).eq("id",job.id);
    results.push({venue:job.venue_name,race:job.race_no,status:"failed",error:msg});
   }
  }
  return reply({success:true,date,processed:results.length,completed:results.filter(x=>x.status==="completed").length,failed:results.filter(x=>x.status==="failed").length,results,remaining_batch:results.length===batch});
 }catch(e){console.error("suijin worker error",e);return reply({success:false,error:e instanceof Error?e.message:"処理エラー"},500);}
});