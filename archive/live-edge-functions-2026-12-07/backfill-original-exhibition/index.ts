import postgres from "npm:postgres@3.4.5";
const VENUES:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-cron-token","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers});
const num=(v:unknown):number|null=>{if(v===null||v===undefined||v==="")return null;const n=Number(String(v).trim());return Number.isFinite(n)&&n>0?n:null;};
async function getRace(date:string,venue:number,raceNo:number){
 const v=String(venue).padStart(2,"0"),r=String(raceNo).padStart(2,"0"),d=date.replaceAll("-","");
 const res=await fetch(`https://race.boatcast.jp/txt/${v}/bc_oriten_${d}_${v}_${r}.txt`,{headers:{Accept:"text/plain"},signal:AbortSignal.timeout(10000)});
 if(res.status===404)return {status:"not_published",boats:null};
 if(!res.ok)return {status:"http_"+res.status,boats:null};
 const lines=(await res.text()).replace(/^\uFEFF/,"").split(/\r?\n/).map(x=>x.split("\t"));
 if(lines[0]?.[0]?.trim()!=="data="||lines[1]?.[0]?.trim()!=="1")return {status:"no_data",boats:null};
 const count=Number(lines[1]?.[1])||0,labels=lines[2]??[];
 const map:Record<string,string>={"一周":"lap_time","半周ラップ":"half_lap_time","まわり足":"turn_time","回り足":"turn_time","直線":"straight_time"};
 const keys:Record<number,string>={};
 for(let i=0;i<Math.min(count,labels.length);i++){const k=String(labels[i]??"").replace(/\s/g,"");if(map[k])keys[i+2]=map[k];}
 if(!Object.keys(keys).length)return {status:"unsupported_metrics",boats:null};
 const boats:any={};
 for(let lane=1;lane<=6;lane++){const row=lines[lane+2]??[],vals:any={};for(const [idx,key] of Object.entries(keys))vals[key]=num(row[Number(idx)]);boats[lane]=vals;}
 return {status:"ok",boats,metrics:[...new Set(Object.values(keys))]};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 try{
  const token=req.headers.get("x-cron-token")??"";
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"認証失敗"},401);
  const body=await req.json(),date=String(body?.date??"");
  if(!/^2026-\d{2}-\d{2}$/.test(date)||new Date(date+"T00:00:00Z").toISOString().slice(0,10)!==date)return reply({error:"2026年の日付をYYYY-MM-DDで指定してください"},400);
  const [y,m,d]=date.split("-");
  const api=await fetch(`https://boatraceopenapi.github.io/api/v1/${y}/${y}${m}${d}.json`,{signal:AbortSignal.timeout(15000)});
  if(!api.ok)return reply({date,error:"出走表データ取得失敗",http_status:api.status},502);
  const data=await api.json(),stadiums=data?.programs?.stadiums??{};
  const owners=await sql`select user_id from public.original_exhibition_collection_checks limit 1`;
  const fallback=owners[0]?.user_id?[]:await sql`select user_id from public.historical_motor_entries limit 1`;
  const owner=owners[0]?.user_id??fallback[0]?.user_id;if(!owner)return reply({error:"保存先ユーザーなし"},500);
  const targets:any[]=[];
  for(const [v,stadium] of Object.entries(stadiums)){const venue=Number(v);if(venue===3)continue;for(const r of Object.keys((stadium as any)?.races??{}))targets.push({venue,raceNo:Number(r)});}
  let cursor=0,savedRaces=0,savedBoats=0,failed=0,metricCounts:any={lap_time:0,half_lap_time:0,turn_time:0,straight_time:0};
  const details:any[]=[];
  const workers=Array.from({length:4},async()=>{
   while(cursor<targets.length){
    const t=targets[cursor++];try{
     const race=stadiums[String(t.venue)]?.races?.[String(t.raceNo)];const result=await getRace(date,t.venue,t.raceNo);
     if(result.status!=="ok"){details.push({venue:t.venue,race:t.raceNo,status:result.status});continue;}
     const racers=race?.racers??{},preview=race?.preview?.racers??{},rows=[];
     for(let lane=1;lane<=6;lane++){
      const racer=racers[String(lane)]??{},pv=preview[String(lane)]??{},o=result.boats[lane]??{};
      rows.push({user_id:owner,race_date:date,venue_code:t.venue,venue_name:VENUES[t.venue],race_no:t.raceNo,lane,racer_name:racer.racer_name??racer.name??null,racer_registration_no:racer.number==null?null:String(racer.number),racer_class:racer.rank_number==null?null:String(racer.rank_number),motor_number:num(racer.motor_number),boat_number:num(racer.boat_number),exhibition_time:num(pv.exhibition_time),exhibition_st_raw:pv.start_timing_source==null?(pv.start_timing==null?null:String(pv.start_timing)):String(pv.start_timing_source),exhibition_st:num(pv.start_timing),exhibition_st_is_f:String(pv.start_timing_source??"").toUpperCase().startsWith("F")||Number(pv.start_timing)<0,lap_time:o.lap_time??null,half_lap_time:o.half_lap_time??null,turn_time:o.turn_time??null,straight_time:o.straight_time??null});
     }
     for(const row of rows){
      const res=await sql`insert into public.historical_motor_entries(user_id,race_date,venue_code,venue_name,race_no,lane,racer_name,racer_registration_no,racer_class,motor_number,boat_number,exhibition_time,exhibition_st_raw,exhibition_st,exhibition_st_is_f,lap_time,half_lap_time,turn_time,straight_time,source_name,source_data)
      values(${row.user_id},${row.race_date},${row.venue_code},${row.venue_name},${row.race_no},${row.lane},${row.racer_name},${row.racer_registration_no},${row.racer_class},${row.motor_number},${row.boat_number},${row.exhibition_time},${row.exhibition_st_raw},${row.exhibition_st},${row.exhibition_st_is_f},${row.lap_time},${row.half_lap_time},${row.turn_time},${row.straight_time},'boatraceopenapi-v1+boatcast-original-exhibition',${sql.json({original_exhibition_source:"BOATCAST"})})
      on conflict(user_id,race_date,venue_code,race_no,lane) do update set
      racer_name=coalesce(excluded.racer_name,historical_motor_entries.racer_name),racer_registration_no=coalesce(excluded.racer_registration_no,historical_motor_entries.racer_registration_no),racer_class=coalesce(excluded.racer_class,historical_motor_entries.racer_class),motor_number=coalesce(excluded.motor_number,historical_motor_entries.motor_number),boat_number=coalesce(excluded.boat_number,historical_motor_entries.boat_number),exhibition_time=coalesce(excluded.exhibition_time,historical_motor_entries.exhibition_time),exhibition_st_raw=coalesce(excluded.exhibition_st_raw,historical_motor_entries.exhibition_st_raw),exhibition_st=coalesce(excluded.exhibition_st,historical_motor_entries.exhibition_st),exhibition_st_is_f=excluded.exhibition_st_is_f,lap_time=coalesce(excluded.lap_time,historical_motor_entries.lap_time),half_lap_time=coalesce(excluded.half_lap_time,historical_motor_entries.half_lap_time),turn_time=coalesce(excluded.turn_time,historical_motor_entries.turn_time),straight_time=coalesce(excluded.straight_time,historical_motor_entries.straight_time),source_name='boatraceopenapi-v1+boatcast-original-exhibition',source_data=historical_motor_entries.source_data||excluded.source_data returning id`;
      savedBoats+=res.length;
      for(const k of Object.keys(metricCounts))if((row as any)[k]!=null)metricCounts[k]++;
     }
     savedRaces++;details.push({venue:t.venue,race:t.raceNo,status:"saved",boats:6,metrics:result.metrics});
     await sql`insert into public.original_exhibition_collection_checks(user_id,race_date,venue_code,race_no,status,lap_found,half_lap_found,turn_found,straight_found,saved_boats,detail,checked_at)
     values(${owner},${date},${t.venue},${t.raceNo},'saved',${result.metrics.includes("lap_time")},${result.metrics.includes("half_lap_time")},${result.metrics.includes("turn_time")},${result.metrics.includes("straight_time")},6,'BOATCAST backfill',now())
     on conflict(user_id,race_date,venue_code,race_no) do update set status='saved',lap_found=excluded.lap_found,half_lap_found=excluded.half_lap_found,turn_found=excluded.turn_found,straight_found=excluded.straight_found,saved_boats=greatest(original_exhibition_collection_checks.saved_boats,6),detail='BOATCAST backfill',checked_at=now()`;
    }catch(e){failed++;details.push({venue:t.venue,race:t.raceNo,status:"error",message:e instanceof Error?e.message:String(e)});}
   }
  });
  await Promise.all(workers);
  return reply({success:true,date,target_races:targets.length,saved_races:savedRaces,saved_boats:savedBoats,failed,metricCounts,details});
 }catch(e){return reply({error:e instanceof Error?e.message:String(e)},500);}finally{await sql.end({timeout:5});}
});