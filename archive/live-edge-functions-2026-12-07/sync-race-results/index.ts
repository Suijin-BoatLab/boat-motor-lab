import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const venues:Record<number,string>={1:"01",2:"02",3:"03",4:"04",5:"05",6:"06",7:"07",8:"08",9:"09",10:"10",11:"11",12:"12",13:"13",14:"14",15:"15",16:"16",17:"17",18:"18",19:"19",20:"20",21:"21",22:"22",23:"23",24:"24"};
type AnyObj=Record<string,unknown>;
const norm=(v:string)=>v.toLowerCase().replace(/[\\s_\\-・]/g,"");
const keyMatch=(obj:AnyObj,aliases:string[])=>{
 const wanted=aliases.map(norm);
 for(const [k,v] of Object.entries(obj))if(wanted.includes(norm(k)))return v;
 return undefined;
};
const walk=(v:unknown,fn:(o:AnyObj)=>void)=>{
 if(Array.isArray(v)){for(const x of v)walk(x,fn);return;}
 if(v&&typeof v==="object"){const o=v as AnyObj;fn(o);for(const x of Object.values(o))walk(x,fn);}
};
async function loadBoatcastRaceTimes(date:string,venue:number,raceNo:number):Promise<Map<number,string>>{const times=new Map<number,string>();const ymd=date.replaceAll("-",""),jo=String(venue).padStart(2,"0"),rno=String(raceNo).padStart(2,"0");const url="https://race.boatcast.jp/m_txt/"+jo+"/bc_rs1_2_"+ymd+"_"+jo+"_"+rno+".txt";try{const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!response.ok)return times;const body=await response.text();for(const line of body.split(/\r?\n/)){const cells=line.split("\t");const rank=String(cells[0]??"").trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0));const boat=Number(String(cells[1]??"").trim());const time=String(cells[3]??"").trim();if(/^[1-6]$/.test(rank)&&Number.isInteger(boat)&&boat>=1&&boat<=6&&/^\d+'\d{2}"\d$/.test(time))times.set(boat,time);}}catch(_){/* retry on next sync */}return times;}
const parseDecision=(source:unknown)=>{
 const root=(source&&typeof source==="object"?source:{}) as AnyObj;
 const race=(root.race&&typeof root.race==="object"?root.race:{}) as AnyObj;
 const entries=Array.isArray(root.entries)?root.entries as AnyObj[]:[];
 const directMethod=race.kimarite??race.decision_method??race.kimari??root.decision_method??root.kimarite;
 let method=typeof directMethod==="string"&&directMethod.trim()?directMethod.trim():null;
 let winner=entries.find((entry)=>Number(entry.rank??entry.finish_rank??entry["着順"])===1)??null;
 if(!winner){
  walk(source,o=>{
   if(!winner){
    const rank=Number(keyMatch(o,["finish_rank","rank","着順","着"]));
    if(rank===1)winner=o;
   }
   if(!method){
    const v=keyMatch(o,["decision_method","kimarite","kimari","決まり手"]);
    if(typeof v==="string"&&v.trim())method=v.trim();
   }
  });
 }
 const registration=winner?(winner.regno??winner.racer_registration_no??winner.registration_no??winner.touban??winner["登録番号"]):undefined;
 const course=winner?Number(winner.course??winner.actual_course??winner.entry_course??winner["進入コース"]??winner["コース"]):NaN;
 return {method,registration:registration===undefined||registration===null?null:String(registration),course:Number.isInteger(course)&&course>=1&&course<=6?course:null,status:method&&winner?"parsed":method?"method_only":"unparsed"};
};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
 try{
  if(req.method!=="POST")return json({error:"POST only"},405);
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token||token===authHeader)return json({error:"ログインが必要です"},401);
  const supabase=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",{global:{headers:{Authorization:authHeader}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await supabase.auth.getUser(token);
  if(authError||!auth.user)return json({error:"認証を確認できません"},401);
  const body=await req.json(),date=String(body?.date??""),venue=Number(body?.venue_code),race=Number(body?.race_no);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(venue)||!venues[venue]||!Number.isInteger(race)||race<1||race>12)return json({error:"日付・競艇場・レース番号を確認してください"},400);
  const compact=date.replaceAll("-","");
  // まず日付単位の公開データを1回取得し、対象レースを抽出する。
  // 個別レースAPIへの連続アクセスを避け、HTTP 429の発生を抑える。
  const url=`https://boatraceopenapi.github.io/api/v1/${date.slice(0,4)}/${compact}.json`;
  const response=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
  if(response.status===404)return json({error:"開催データがまだ公開されていません",source_url:url},404);
  if(!response.ok)return json({error:"開催データ取得失敗 HTTP "+response.status,source_url:url},502);
  const daily=await response.json();
  const raceData=daily?.programs?.stadiums?.[String(venue)]?.races?.[String(race)];
  const result=raceData?.result;
  if(!result||typeof result!=="object")return json({error:"このレースの結果はまだ公開されていません",source_url:url},404);
  const racers=result.racers&&typeof result.racers==="object"?result.racers as Record<string,AnyObj>:{};
  const entries=Object.entries(racers).map(([key,e])=>{
   const boat=Number(e.entry_number??key),place=Number(e.place_number),st=Number(e.start_timing);
   const rank=Number.isInteger(place)&&place>=1&&place<=6?place:null;
   return {rank,result_code:rank===null?(e.place_number_source??(e.place_number==null?"—":String(e.place_number))):null,boat,name:e.name??"—",course:e.course_number??"—",st:Number.isFinite(st)?st:null,st_flag:typeof e.start_timing_source==="string"&&e.start_timing_source.trim()?e.start_timing_source.trim():(Number.isFinite(st)?(st<0?"F."+Math.round(Math.abs(st)*100).toString().padStart(2,"0"):st.toFixed(2)):"—"),regno:e.number==null?null:String(e.number),race_time:e.race_time??e.time??e.result_time??e.finish_time??e.resultTime??e["レースタイム"]??e["タイム"]??null};
  }).filter(e=>Number.isInteger(e.boat)&&e.boat>=1&&e.boat<=6).sort((a,b)=>a.boat-b.boat);
  
  const boatcastTimes=await loadBoatcastRaceTimes(date,venue,race);for(const entry of entries){const value=boatcastTimes.get(Number(entry.boat));if(value)entry.race_time=value;}const {data:existingResult}=await supabase.from("race_payout_results").select("source_data").eq("user_id",auth.user.id).eq("race_date",date).eq("venue_code",venue).eq("race_no",race).maybeSingle();const oldEntries=Array.isArray(existingResult?.source_data?.entries)?existingResult.source_data.entries:[];for(const entry of entries){if(entry.race_time!==null&&entry.race_time!==undefined&&String(entry.race_time).trim()!=="")continue;const previous=oldEntries.find((x:AnyObj)=>Number(x.boat)===Number(entry.boat));if(previous?.race_time!==null&&previous?.race_time!==undefined&&String(previous.race_time).trim()!=="")entry.race_time=previous.race_time;}
  const labels:Record<string,string>={win:"単勝",place:"複勝",exacta:"2連単",quinella:"2連複",quinella_place:"拡連複",wide:"拡連複",trifecta:"3連単",trio:"3連複"};
  const payouts:AnyObj[]=[];
  const payoutGroups=result.payouts&&typeof result.payouts==="object"?result.payouts as Record<string,unknown>:{};
  for(const [type,items] of Object.entries(payoutGroups))if(Array.isArray(items))for(const item of items as AnyObj[])payouts.push({bet_type:type,bet_label:labels[type]??type,combo:item.combination??"—",amount:item.amount??null,popularity:item.popularity??null,label:item.label??null});
  const sourceData={source:"BOAT RACE Open API",race_time_source:boatcastTimes.size?"Boatcast bc_rs1_2":null,race_time_checked_at:new Date().toISOString(),race:{date,pid:venue,rno:race,name:raceData.title??null,remarks:result.remarks??null,kimarite:result.technique_number_source??(result.technique_number==null?null:String(result.technique_number))},entries,payouts,raw_result:result};
  const decision=parseDecision(sourceData);
  const row={user_id:auth.user.id,race_date:date,venue_code:venue,race_no:race,source_name:"boatraceopenapi-v1",source_data:sourceData,result_status:"fetched",decision_method:decision.method,winning_racer_registration_no:decision.registration,winning_course:decision.course,decision_parse_status:decision.status,decision_parsed_at:new Date().toISOString(),fetched_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  const {data:saved,error:saveError}=await supabase.from("race_payout_results").upsert(row,{onConflict:"user_id,race_date,venue_code,race_no"}).select("id,race_date,venue_code,race_no,result_status,fetched_at").single();
  if(saveError)return json({error:"取得データの保存に失敗: "+saveError.message},500);
  return json({success:true,saved,decision_parse_status:decision.status,decision_method:decision.method,winning_racer_registration_no:decision.registration,winning_course:decision.course,source_url:url,source_data:sourceData,notice:"データ提供：艇愛ボートレースDB"});
 }catch(e){return json({error:e instanceof Error?e.message:"処理エラー"},500)}
});