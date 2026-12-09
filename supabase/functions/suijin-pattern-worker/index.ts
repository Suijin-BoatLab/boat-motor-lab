import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey,x-cron-token,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const num=(v:any)=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
const venueNames:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};

const defs:any[]=[
 {category:"logic",key:"logic_3_top",name:"ロジック①｜3号艇優位型",bets:["312","314","315","321","324","325"]},
 {category:"logic",key:"logic_inner_123",name:"ロジック②｜内3艇・差し＋まくり差し型",bets:["123","132","213","231","312","321"]},
 {category:"pattern",key:"pattern_4_start_5_follow",name:"パターン①｜4号艇スタート一撃＋5号艇連動型",bets:(()=>{const a:string[]=[];for(const s of [1,5])for(let t=1;t<=6;t++)if(t!==4&&t!==s)a.push("4"+s+t);for(let t=1;t<=6;t++)if(t!==5&&t!==4)a.push("54"+t);return [...new Set(a)];})()},
 {category:"pattern",key:"pattern_3course_late_avg_fast_actual",name:"パターン②｜3コース平均ST遅め・本番先手まくり型",bets:[],afterRace:true},
 {category:"pattern",key:"pattern_4_start_fast_motor1",name:"パターン③｜4コース・スタート優位＋1号艇機力上位型",bets:(()=>{const a:string[]=[];for(let t=1;t<=6;t++)if(t!==1&&t!==4)a.push("41"+t);for(const s of [2,3,5,6])a.push("4"+s+"1");return a;})()},
 {category:"pattern",key:"pattern_same_day_multi_exhibition_leaders",name:"パターン④｜当日展示・複数項目最速型",bets:[],afterExhibition:true},
 {category:"pattern",key:"pattern_4_start_gap_3_score",name:"パターン⑤｜4号艇スタート優位＋3号艇低スコア型",bets:(()=>{const a:string[]=[];for(const s of [1,5])for(let t=1;t<=6;t++)if(t!==4&&t!==s)a.push("4"+s+t);return a;})()},
 {category:"pattern",key:"pattern_35_branch",name:"パターン⑥｜35-35分岐型",bets:(()=>{const a:string[]=[];for(const a1 of [3,5])for(const b of [5,3])if(a1!==b)for(let t=1;t<=6;t++)if(t!==a1&&t!==b)a.push(""+a1+b+t);for(let t=1;t<=6;t++)if(t!==5&&t!==1)a.push("51"+t);return [...new Set(a)];})()},
 {category:"pattern",key:"pattern_56_5_first_20261206",name:"パターン⑦｜56・5号艇先着型（12/6追加）",bets:["561","562","563","564"]},
 {category:"pattern",key:"pattern_56_6_reversal_20261206",name:"パターン⑧｜56・6号艇逆転型（12/6追加）",bets:["651","652","653","654"]},
 {category:"pattern",key:"pattern_45_linked_20261206",name:"45連動型（12/6追加）",bets:["451","452","453","456","541","542","543","546"]},
 {category:"pattern",key:"pattern_45_reverse_20261206",name:"45連動型・逆転（12/6追加）",bets:["451","452","453","456","541","542","543","546"]},
 {category:"pattern",key:"pattern_35_linked_20261209_v2",name:"35連動型・展開6点（12/9改）",bets:["245","231","214","436","425","421"]},
 {category:"pattern",key:"pattern_35_reverse_20261206",name:"35連動型・逆転（12/6追加）",bets:["531","532","534","536","351","352","354","356"]},
 {category:"pattern",key:"pattern_3course_attack_20261206",name:"3コース攻撃型（12/6追加）",bets:["341","342","345","346","431","432","435","436"]},
 {category:"pattern",key:"pattern_6head_5course_exhibition_top3_20261206",name:"6頭・5コース展示上位型（12/6追加・事後抽出）",bets:["641","642","643","621","623","624","631","632","634"],afterRace:true,afterExhibition:true},
 {category:"pattern",key:"pattern_6head_6course_tilt_plus_20261206",name:"6頭・6コースチルト伸び型（12/6追加・事後抽出）",bets:["632","634","635","642","643","645","652","653","654"],afterRace:true,afterExhibition:true}
];

function match(def:any,boats:any[]){
 const by=new Map(boats.map(b=>[Number(b.lane),b]));
 const score=(b:any)=>Number(b?.overallScore??b?.score),fit=(b:any)=>Number(b?.courseFit),st=(b:any)=>Number(b?.averageSt);
 const method=(b:any,c:number)=>String(b?.attackProfile?.course?.[String(c)]?.dominant_method||b?.attackProfile?.course?.[c]?.dominant_method||b?.attackProfile?.dominant_method||"");
 const valid=(n:number)=>by.has(n);
 if(def.key==="logic_3_top"){const b3:any=by.get(3),b1:any=by.get(1),b2:any=by.get(2);return !!(b3&&b1&&b2&&Number.isFinite(score(b3))&&score(b3)>=Math.max(...boats.map(score).filter(Number.isFinite))&&Number.isFinite(fit(b3))&&fit(b3)>=Math.max(...boats.map(fit).filter(Number.isFinite))&&Number.isFinite(st(b3))&&Number.isFinite(st(b1))&&st(b3)<st(b1));}
 if(def.key==="logic_inner_123")return [1,2,3].every(valid)&&[1,2,3].every(n=>Number.isFinite(score(by.get(n))))&&method(by.get(2),2)==="差し"&&method(by.get(3),3)==="まくり差し";
 if(def.key==="pattern_45_linked_20261206"||def.key==="pattern_45_reverse_20261206"||def.key==="pattern_35_linked_20261209_v2"||def.key==="pattern_35_reverse_20261206"){const a:any=by.get(def.key.startsWith("pattern_45")?4:3),b:any=by.get(5);if(!a||!b)return false;const sa=st(a),sb=st(b),ea=Number(a.exhibitionTime),eb=Number(b.exhibitionTime);if(![sa,sb,ea,eb].every(v=>Number.isFinite(v)&&v>0))return false;const rev=def.key.endsWith("_reverse_20261206");return rev?(sb<sa&&ea<eb):(sa<sb&&eb<ea);}
 if(def.key==="pattern_3course_attack_20261206"){const b3:any=by.get(3),c=b3?.attackProfile?.course?.["3"]||b3?.attackProfile?.course?.[3]||{};const rate=Number(c.makuri_rate);return Number.isFinite(rate)&&rate>=80;}
 if(def.key==="pattern_6head_5course_exhibition_top3_20261206"){const b6:any=by.get(6);if(!b6||Number(b6.actualCourse)!==5)return false;const complete=boats.length===6&&boats.every(b=>num(b.exhibitionTime)&&Number(b.exhibitionTime)>0&&num(b.exhibitionSt)&&Number(b.exhibitionSt)>0);if(!complete)return false;return 1+boats.filter(b=>Number(b.exhibitionTime)<Number(b6.exhibitionTime)).length<=3&&1+boats.filter(b=>Number(b.exhibitionSt)<Number(b6.exhibitionSt)).length<=3;}
 if(def.key==="pattern_6head_6course_tilt_plus_20261206"){const b6:any=by.get(6),tilt=Number(b6?.tilt);if(!b6||Number(b6.actualCourse)!==6||!Number.isFinite(tilt)||tilt<=0)return false;return boats.length===6&&boats.every(b=>num(b.exhibitionTime)&&Number(b.exhibitionTime)>0)&&1+boats.filter(b=>Number(b.exhibitionTime)<Number(b6.exhibitionTime)).length<=3;}
 if(def.key==="pattern_56_5_first_20261206"||def.key==="pattern_56_6_reversal_20261206"){const b5:any=by.get(5),b6:any=by.get(6),inner=[1,2,3,4].map(n=>by.get(n));if(!b5||!b6||inner.some(b=>!b))return false;const avg=inner.map(b=>Number(b.averageSt)),innerAvg=avg.every(v=>Number.isFinite(v)&&v>0)?avg.reduce((a,v)=>a+v,0)/4:NaN,st5=Number(b5.recent10AvgSt),st6=Number(b6.recent10AvgSt),ex5=Number(b5.exhibitionTime),ex6=Number(b6.exhibitionTime);if(![innerAvg,st5,st6,ex5,ex6].every(Number.isFinite))return false;const common=st5<=.16&&st6<=.16&&st5<innerAvg&&st6<innerAvg&&ex5<ex6;if(def.key==="pattern_56_5_first_20261206")return common;const m5=Number(b5.motor2Rate),m6=Number(b6.motor2Rate);return common&&innerAvg>=.22&&Number.isFinite(m5)&&Number.isFinite(m6)&&m5>m6;}
 if(def.key==="pattern_4_start_5_follow"){const b4:any=by.get(4),b5:any=by.get(5);if(!b4||!b5)return false;const s4=st(b4),inner=[1,2,3].map(n=>st(by.get(n))).filter(v=>Number.isFinite(v)&&v>0),c4=b4.attackProfile?.course?.["4"]||{},m4=String(c4.dominant_method||b4.attackProfile?.dominant_method||""),ms=boats.map(b=>Number(b.motorScore)).filter(Number.isFinite),m5=Number(b5.motorScore),attack=["まくり","まくり差し"].some(x=>m4.includes(x))||Number(c4.makuri_rate||0)>=10||Number(c4.makuri_sashi_rate||0)>=10,mid=ms.length>=4&&Number.isFinite(m5)&&m5>=ms.sort((a,b)=>a-b)[Math.floor((ms.length-1)/2)];return Number.isFinite(s4)&&s4>0&&inner.length>=2&&s4<=Math.min(...inner)&&attack&&mid;}
 if(def.key==="pattern_3course_late_avg_fast_actual"){const b1:any=by.get(1),b2:any=by.get(2),b3:any=by.get(3);if(!b1||!b2||!b3)return false;const a=st(b1),b=st(b2),c=st(b3),actual=Number(b3.actualSt),actuals=boats.map(x=>Number(x.actualSt)).filter(v=>Number.isFinite(v)&&v>0);return Number.isFinite(a)&&Number.isFinite(b)&&Number.isFinite(c)&&c>Math.max(a,b)&&Number.isFinite(actual)&&actual>0&&actuals.length>=4&&actual===Math.min(...actuals)&&Number(b3.finishRank)===1&&String(b3.decisionMethod||"").includes("まくり");}
 if(def.key==="pattern_same_day_multi_exhibition_leaders"){const b3:any=by.get(3);if(!b3)return false;const metrics=["lapTime","turnTime","straightTime"],validMetrics=metrics.filter(k=>boats.filter(b=>num(b[k])&&Number(b[k])>0).length>=4);if(validMetrics.length<2)return false;return validMetrics.filter(k=>{const v=Number(b3[k]),values=boats.map(x=>Number(x[k])).filter(x=>Number.isFinite(x)&&x>0);return Number.isFinite(v)&&v>0&&v===Math.min(...values);}).length>=2;}
 if(def.key==="pattern_4_start_fast_motor1"){const b4:any=by.get(4),b1:any=by.get(1);if(!b4||!b1)return false;const ss=boats.map(st).filter(v=>Number.isFinite(v)&&v>0),ms=boats.map(x=>x.motorScore).filter((v:any)=>num(v)).map(Number),s4=st(b4),m1=Number(b1.motorScore);return ss.length>=4&&Number.isFinite(s4)&&s4>0&&s4===Math.min(...ss)&&ms.length>=4&&Number.isFinite(m1)&&m1>0&&m1===Math.max(...ms);}
 if(def.key==="pattern_4_start_gap_3_score"){const b3:any=by.get(3),b4:any=by.get(4);if(!b3||!b4)return false;const s3=st(b3),s4=st(b4),v3=score(b3),v4=score(b4);return Number.isFinite(s3)&&s3>0&&Number.isFinite(s4)&&s4>0&&s3-s4>=.03&&Number.isFinite(v3)&&Number.isFinite(v4)&&v4>v3;}
 if(def.key==="pattern_35_branch"){const b3:any=by.get(3),b5:any=by.get(5);if(!b3||!b5)return false;const pct=(boat:any,course:number,keys:string[])=>{const roots=[boat?.attackProfile?.course?.[String(course)],boat?.attackProfile?.course?.[course],boat?.attackProfile,boat?.decisionMethodStats?.[course],boat?.courseStats?.[course],boat];for(const root of roots)for(const k of keys){const v=Number(root?.[k]);if(root?.[k]!==null&&root?.[k]!==undefined&&root?.[k]!==""&&Number.isFinite(v))return v>1?v:v*100;}return NaN;};if(!(pct(b3,3,["makuri_rate","makuriRate","makuri"])>=10&&pct(b5,5,["makuri_sashi_rate","makuriSashiRate","makuri_sashi"])>=10))return false;return [{v:b3.averageSt,lower:true},{v:b3.courseFit,lower:false},{v:b3.straightTime,lower:true},{v:b3.turnTime,lower:true},{v:b3.exhibitionTime,lower:true}].some((m:any,i:number)=>{const keys=["averageSt","courseFit","straightTime","turnTime","exhibitionTime"],values=boats.map(x=>x[keys[i]]).filter(num).map(Number);return num(m.v)&&values.length>=4&&Number(m.v)===(m.lower?Math.min(...values):Math.max(...values));});}
 return false;
}
const ruleNotes:Record<string,string>={
 logic_3_top:"初回予想6艇評価：3号艇が総合評価・コース適性とも最上位、平均STが1号艇より速い",
 logic_inner_123:"初回予想6艇評価＋過去180日実績：2号艇の実コース2決まり手最多が差し、3号艇の実コース3決まり手最多がまくり差し",
 pattern_4_start_5_follow:"4号艇の平均STが内3艇の最速以上、4号艇にまくり系実績があり、5号艇モーター評価が中央値以上",
 pattern_3course_late_avg_fast_actual:"3号艇の平均STは1・2号艇より遅いが、本番STは全艇最速で、3号艇がまくりで1着（事後検証）",
 pattern_same_day_multi_exhibition_leaders:"当日オリジナル展示の1周・回り足・直線のうち、同じ艇が2項目以上で最速（展示後検証）",
 pattern_4_start_fast_motor1:"4号艇が平均ST最速、1号艇のモーター評価が全艇最上位",
 pattern_4_start_gap_3_score:"4号艇が3号艇より平均STで0.03秒以上速く、総合評価も上回る",
 pattern_35_branch:"3号艇のまくり率・5号艇のまくり差し率が各10%以上で、3号艇が平均ST・コース適性・展示項目のいずれかで突出",
 pattern_56_5_first_20261206:"5・6号艇の直近10走平均STがともに0.16以下かつ内側4艇平均より速く、5号艇展示タイムが6号艇より速い",
 pattern_56_6_reversal_20261206:"内側4艇平均ST0.22以上、5・6号艇の直近10走平均STがともに0.16以下かつ内側平均より速く、5号艇展示タイム・モーター2連率が6号艇より優位",
 pattern_45_linked_20261206:"4号艇平均STが5号艇より速く、5号艇展示タイムが4号艇より速い",
 pattern_45_reverse_20261206:"5号艇平均STが4号艇より速く、4号艇展示タイムが5号艇より速い",
 pattern_35_linked_20261209_v2:"3号艇平均STが5号艇より速く、5号艇展示タイムが3号艇より速い。展開6点：245・231・214・436・425・421",
 pattern_35_reverse_20261206:"5号艇平均STが3号艇より速く、3号艇展示タイムが5号艇より速い",
 pattern_3course_attack_20261206:"3号艇選手の3コース決まり手率（まくり＋まくり差し）が80%以上",
 pattern_6head_5course_exhibition_top3_20261206:"6号艇の実進入コースが5コース。展示タイム・展示STがともに上位3位以内",
 pattern_6head_6course_tilt_plus_20261206:"6号艇の実進入コースが6コース、チルトがプラス、展示タイムが上位3位以内"
};

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 try{
  const body=await req.json().catch(()=>({}));
  const date=typeof body.date==="string"?body.date:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo"}).format(new Date());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return reply({error:"日付形式が不正です"},400);
  const rawSecret=Deno.env.get("SUPABASE_SECRET_KEYS");
  const serviceKey=rawSecret?(JSON.parse(rawSecret).default??""):(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"");
  const url=Deno.env.get("SUPABASE_URL")??"";
  if(!url||!serviceKey)return reply({error:"サーバー接続設定がありません"},500);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authorized,error:authError}=await admin.rpc("verify_suijin_cron_token",{p_token:req.headers.get("x-cron-token")??""});
  if(authError||authorized!==true)return reply({error:"cron認証に失敗しました"},401);
  const {data:all,error:allError}=await admin.from("race_prediction_trials")
   .select("user_id,race_date,venue_code,venue_name,race_no,forecast_snapshot,input_snapshot,boat_rankings,bet_combinations,unit_stake_yen,created_at")
   .eq("race_date",date).neq("result_status","cancelled").order("venue_code").order("race_no").limit(2000);
  if(allError)throw allError;
  const races=all||[];
  if(!races.length)return reply({success:true,date,total:0,scanned:0,candidates:0,message:"当日の初回予想はまだありません"});
  const resultByRace=new Map<string,any>();
  try{
   const compact=date.replaceAll("-","");
   const response=await fetch("https://boatraceopenapi.github.io/api/v1/"+date.slice(0,4)+"/"+compact+".json",{signal:AbortSignal.timeout(12000)});
   if(response.ok){
    const official=await response.json(),stadiums=official?.programs?.stadiums||{};
    for(const [venue,stadium] of Object.entries(stadiums) as any){
     for(const [raceNo,race] of Object.entries((stadium as any)?.races||{}) as any){
      if((race as any)?.result)resultByRace.set(Number(venue)+"|"+Number(raceNo),(race as any).result);
     }
    }
   }
  }catch(e){console.warn("official race result fetch skipped",e);}
  const batchSize=48,offset=(Math.floor(Date.now()/300000)*batchSize)%races.length;
  const selected=[...races.slice(offset,offset+batchSize),...races.slice(0,Math.max(0,offset+batchSize-races.length))];
  const grouped=new Map<string,any[]>();
  for(const r of selected){const uid=String(r.user_id);if(!grouped.has(uid))grouped.set(uid,[]);grouped.get(uid)!.push(r);}
  const output:any[]=[];let historyCount=0,exhibitionRows=0,missingSix=0,historyBackfilledDays=0,historyBackfilledRows=0;
  for(const [uid,userRaces] of grouped){
   const rawByRace=new Map<string,any[]>();
   const namesSet=new Set<string>();
   for(const race of userRaces){
    const snap=race.forecast_snapshot||{},input=race.input_snapshot||{};
    const boats=Array.isArray(snap.boats)?snap.boats:Array.isArray(input.boat_score_snapshots)?input.boat_score_snapshots:Array.isArray(race.boat_rankings)?race.boat_rankings:[];
    rawByRace.set(Number(race.venue_code)+"|"+Number(race.race_no),boats);
    for(const b of boats){const name=String(b.name||b.racer_name||"").trim();if(name)namesSet.add(name);}
   }
   const names=[...namesSet];
   if(!names.length)continue;
   // Backfill actual course / decision-method history for today's predicted racers.
   // Five historical days are imported per five-minute cycle until the 180-day window is complete.
   const historyNamesSet=new Set<string>();
   for(const oldRace of races.filter((x:any)=>String(x.user_id)===uid)){
    const oldSnap=oldRace.forecast_snapshot||{},oldInput=oldRace.input_snapshot||{};
    const oldBoats=Array.isArray(oldSnap.boats)?oldSnap.boats:Array.isArray(oldInput.boat_score_snapshots)?oldInput.boat_score_snapshots:Array.isArray(oldRace.boat_rankings)?oldRace.boat_rankings:[];
    for(const b of oldBoats){const n=String(b.name||b.racer_name||"").trim();if(n)historyNamesSet.add(n);}
   }
   const historyNames=[...historyNamesSet];
   const historyStart=new Date(date+"T12:00:00Z");historyStart.setUTCDate(historyStart.getUTCDate()-180);
   const cycle=Math.floor(Date.now()/300000)%36,dayOffset=cycle*5;
   const historyDates=Array.from({length:5},(_,i)=>{const d=new Date(historyStart);d.setUTCDate(d.getUTCDate()+dayOffset+i);return d.toISOString().slice(0,10);}).filter(d=>d<date);
   const historyWork=await Promise.all(historyDates.map(async(histDate)=>{
    const {count,error:countError}=await admin.from("historical_racer_entries").select("id",{count:"exact",head:true}).eq("user_id",uid).eq("race_date",histDate);
    if(countError)throw countError;
    if(Number(count||0)>0)return {date:histDate,rows:[] as any[],skipped:true};
    const compact=histDate.replaceAll("-","");
    const response=await fetch("https://boatraceopenapi.github.io/api/v1/"+histDate.slice(0,4)+"/"+compact+".json",{signal:AbortSignal.timeout(12000)});
    if(!response.ok)return {date:histDate,rows:[] as any[],skipped:true};
    const official=await response.json(),stadiums=official?.programs?.stadiums||{},rows:any[]=[];
    for(const [venue,stadium] of Object.entries(stadiums) as any){
     for(const [raceNo,race] of Object.entries((stadium as any)?.races||{}) as any){
      const result=(race as any)?.result,racers=result?.racers||{};
      if(!result||!Object.values(racers).some((x:any)=>Number(x?.place_number)>=1&&Number(x?.place_number)<=6))continue;
      for(const [laneKey,resultRacer] of Object.entries(racers) as any){
       const entry=(race as any)?.racers?.[String(laneKey)]||{},name=String((resultRacer as any)?.name||entry.name||"").trim();
       if(!historyNamesSet.has(name))continue;
       const lane=Number((resultRacer as any)?.entry_number??laneKey),course=Number((resultRacer as any)?.course_number),place=Number((resultRacer as any)?.place_number),st=Number((resultRacer as any)?.start_timing);
       if(!Number.isInteger(lane)||lane<1||lane>6)continue;
       rows.push({user_id:uid,race_date:histDate,venue_code:Number(venue),venue_name:venueNames[Number(venue)],race_no:Number(raceNo),lane,racer_name:name,racer_registration_no:String((resultRacer as any)?.number??entry.number??"")||null,actual_course:Number.isInteger(course)&&course>=1&&course<=6?course:null,finish_rank:Number.isInteger(place)&&place>=1&&place<=6?place:null,actual_st:Number.isFinite(st)?st:null,actual_st_raw:(resultRacer as any)?.start_timing==null?null:String((resultRacer as any).start_timing),actual_st_is_f:Number.isFinite(st)&&st<0,decision_method:String(result.technique_number_source||""),source_name:"boatraceopenapi-v1-history",source_data:{technique_number_source:result.technique_number_source??null,technique_number:result.technique_number??null}});
      }
     }
    }
    return {date:histDate,rows,skipped:false};
   }));
   for(const day of historyWork){
    if(!day.rows.length)continue;
    for(let k=0;k<day.rows.length;k+=500){
     const {error:insertError}=await admin.from("historical_racer_entries").insert(day.rows.slice(k,k+500));
     if(insertError)throw insertError;
    }
    historyBackfilledDays++;historyBackfilledRows+=day.rows.length;
   }
   const {data:todayRows,error:todayError}=await admin.from("historical_racer_entries")
    .select("racer_name,actual_course,actual_st,actual_st_is_f,finish_rank,decision_method")
    .eq("user_id",uid).eq("race_date",date).in("racer_name",names);
   if(todayError)throw todayError;
   const todayByName=new Map((todayRows||[]).map((x:any)=>[String(x.racer_name||"").trim(),x]));
   const historyByName=new Map<string,any>(),recent10ByName=new Map<string,number[]>();
   const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-180);const fromDate=d.toISOString().slice(0,10);
   let offsetRows=0;
   while(true){
    const {data:page,error}=await admin.from("historical_racer_entries")
     .select("racer_name,actual_course,decision_method,race_date,race_no,actual_st,actual_st_is_f")
     .eq("user_id",uid).in("racer_name",names).gte("race_date",fromDate).lt("race_date",date)
     .order("race_date",{ascending:false}).order("race_no",{ascending:false}).range(offsetRows,offsetRows+999);
    if(error)throw error;
    const rows=page||[];historyCount+=rows.length;
    for(const h of rows){
     const name=String(h.racer_name||"").trim();if(!name)continue;
     if(h.actual_st!==null&&h.actual_st!==undefined&&!h.actual_st_is_f&&Number.isFinite(Number(h.actual_st))&&Number(h.actual_st)>0){if(!recent10ByName.has(name))recent10ByName.set(name,[]);const recent=recent10ByName.get(name)!;if(recent.length<10)recent.push(Number(h.actual_st));}
     const course=Number(h.actual_course),decision=String(h.decision_method||"").trim();
     if(course<1||course>6||!decision)continue;
     if(!historyByName.has(name))historyByName.set(name,{});
     const byCourse=historyByName.get(name);if(!byCourse[course])byCourse[course]={total:0,methods:{}};
     const g=byCourse[course];g.total++;g.methods[decision]=(g.methods[decision]||0)+1;
    }
    if(rows.length<1000)break;offsetRows+=1000;
   }
   const {data:exRows,error:exError}=await admin.from("historical_motor_entries")
    .select("venue_code,race_no,lane,motor_number,exhibition_time,exhibition_st,straight_time,turn_time,lap_time,half_lap_time,actual_course,source_data")
    .eq("user_id",uid).eq("race_date",date).limit(3000);
   if(exError)throw exError;exhibitionRows+=(exRows||[]).length;
   const exByKey=new Map((exRows||[]).map((x:any)=>[Number(x.venue_code)+"|"+Number(x.race_no)+"|"+Number(x.lane),x]));
   for(const race of userRaces){
    const raw=rawByRace.get(Number(race.venue_code)+"|"+Number(race.race_no))||[];
    if(raw.length<6)continue;
    const boats=raw.map((b:any)=>{
     const lane=Number(b.lane),name=String(b.name||b.racer_name||"").trim(),today:any=todayByName.get(name)||{},officialResult:any=resultByRace.get(Number(race.venue_code)+"|"+Number(race.race_no))||{},resultRacer:any=officialResult.racers?.[String(lane)]||{},hist=historyByName.get(name)||{},ex:any=exByKey.get(Number(race.venue_code)+"|"+Number(race.race_no)+"|"+lane)||{},source=ex.source_data?.racer||{},previewSource=ex.source_data?.preview||{};
     const courseStats:any={};
     for(let course=1;course<=6;course++){const g=hist[course];if(!g)continue;const methods=g.methods||{},total=g.total||0,dominant=Object.entries(methods).sort((a:any,b:any)=>b[1]-a[1])[0]?.[0]||"";courseStats[course]={dominant_method:dominant,makuri_rate:total?(Number(methods["まくり"]||0)+Number(methods["まくり差し"]||0))/total*100:0,makuri_sashi_rate:total?Number(methods["まくり差し"]||0)/total*100:0,starts:total,method_counts:methods};}
     const breakdown=Array.isArray(b.score_breakdown)?b.score_breakdown:[],courseComp=breakdown.find((x:any)=>String(x.component||"").includes("コース適性")),rawInput=b.raw_inputs||{};
     const recent=recent10ByName.get(name)||[];
     return {...b,lane,name,overallScore:Number(b.overallScore??b.score),motorScore:Number(b.motorScore??b.motor_score??rawInput.motor_score),averageSt:Number(b.averageSt??b.average_st??rawInput.start_st),recent10AvgSt:recent.length>=10?recent.reduce((a,v)=>a+v,0)/10:null,motor2Rate:Number(source.motor_top_2_percent??ex.source_data?.motor_top_2_percent),tilt:Number(source.tilt_adjustment??source.tilt??previewSource.tilt_adjustment??ex.source_data?.tilt_adjustment??ex.source_data?.tilt),courseFit:Number(b.courseFit??rawInput.course_fit_delta??courseComp?.score),attackProfile:{course:courseStats},exhibitionTime:ex.exhibition_time??b.exhibitionTime,exhibitionSt:ex.exhibition_st??b.exhibitionSt,straightTime:ex.straight_time??b.straightTime,turnTime:ex.turn_time??b.turnTime,lapTime:ex.lap_time??b.lapTime,halfLapTime:ex.half_lap_time??b.halfLapTime,actualSt:Number(today.actual_st??resultRacer.start_timing),finishRank:Number(today.finish_rank??resultRacer.place_number),decisionMethod:String(today.decision_method||officialResult.technique_number_source||""),actualCourse:Number(today.actual_course??resultRacer.course_number??ex.actual_course)};
    }).sort((a:any,b:any)=>a.lane-b.lane);
    if(boats.length!==6||boats.some((b:any)=>!Number.isInteger(b.lane)||b.lane<1||b.lane>6)||new Set(boats.map((b:any)=>b.lane)).size!==6){missingSix++;continue;}
    for(const def of defs){
     const hasEarly=boats.every((b:any)=>num(b.overallScore)&&num(b.averageSt));
     if(!hasEarly&&!["pattern_45_linked_20261206","pattern_45_reverse_20261206","pattern_35_linked_20261209_v2","pattern_35_reverse_20261206","pattern_3course_attack_20261206","pattern_6head_5course_exhibition_top3_20261206","pattern_6head_6course_tilt_plus_20261206"].includes(def.key))continue;
     if(def.afterRace&&!boats.some((b:any)=>Number.isFinite(b.actualSt)&&b.actualSt>0&&b.finishRank>0&&b.decisionMethod))continue;
     if(def.afterExhibition&&!["pattern_6head_5course_exhibition_top3_20261206","pattern_6head_6course_tilt_plus_20261206"].includes(def.key)&&["lapTime","turnTime","straightTime"].filter(k=>boats.filter((b:any)=>num(b[k])&&Number(b[k])>0).length>=4).length<2)continue;
     if(!match(def,boats))continue;
     let bets=[...(def.bets||[])];
     if(def.key==="pattern_4_start_5_follow"){const b5=boats.find((b:any)=>b.lane===5),c5=historyByName.get(String(b5?.name||""))?.[5],m5=c5?.methods||{},n5=Number(c5?.total||0),fiveSashi=n5>0&&Number(m5["まくり差し"]||0)/n5>=.10;if(!fiveSashi)bets=bets.filter((x:string)=>!x.startsWith("54"));}
     const row={user_id:uid,race_date:date,venue_code:Number(race.venue_code),venue_name:race.venue_name||venueNames[Number(race.venue_code)],race_no:Number(race.race_no),method_category:def.category,method_key:def.key,method_name:def.name,condition_snapshot:{rule_version:"2026-12-07-server-v1",rule_note:ruleNotes[def.key],boats:boats.map((b:any)=>({lane:b.lane,name:b.name,overallScore:b.overallScore,motorScore:b.motorScore,averageSt:b.averageSt,recent10AvgSt:b.recent10AvgSt,motor2Rate:b.motor2Rate,tilt:b.tilt,actualSt:b.actualSt,finishRank:b.finishRank,decisionMethod:b.decisionMethod,actualCourse:b.actualCourse,courseFit:b.courseFit,attackProfile:b.attackProfile,exhibitionTime:b.exhibitionTime,exhibitionSt:b.exhibitionSt,straightTime:b.straightTime,turnTime:b.turnTime,lapTime:b.lapTime}))},forecast_snapshot:{engine_version:race.forecast_snapshot?.engine_version||"saved_first_forecast",original_bets:race.bet_combinations||[],source:"suijin-pattern-worker"},test_bets:bets,unit_stake_yen:Number(race.unit_stake_yen)||100,investment_yen:bets.length*(Number(race.unit_stake_yen)||100),result_status:"pending"};
     output.push(row);
    }
   }
  }
  let saved=0;
  if(output.length){const {data,error}=await admin.from("prediction_method_trials").upsert(output,{onConflict:"user_id,race_date,venue_code,race_no,method_key",ignoreDuplicates:true}).select("id");if(error)throw error;saved=data?.length??0;}
  const counts:Record<string,number>={};for(const x of output)counts[x.method_key]=(counts[x.method_key]||0)+1;
  return reply({success:true,date,total:races.length,scanned:selected.length,offset,candidates:output.length,saved,counts,history_rows:historyCount,history_backfilled_days:historyBackfilledDays,history_backfilled_rows:historyBackfilledRows,exhibition_rows:exhibitionRows,missing_six_boat_snapshots:missingSix,generated_at:new Date().toISOString()});
 }catch(e){console.error("suijin pattern worker error",e);return reply({error:e instanceof Error?e.message:"パターン自動抽出エラー"},500);}
});
