import postgres from "npm:postgres@3.4.5";

const VENUES: Record<string,string> = {
 "1":"桐生","2":"戸田","3":"江戸川","4":"平和島","5":"多摩川","6":"浜名湖",
 "7":"蒲郡","8":"常滑","9":"津","10":"三国","11":"びわこ","12":"住之江",
 "13":"尼崎","14":"鳴門","15":"丸亀","16":"児島","17":"宮島","18":"徳山",
 "19":"下関","20":"若松","21":"芦屋","22":"福岡","23":"唐津","24":"大村"
};
const headers = {"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-cron-token","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
function jstYesterday(){
 const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const get=(key:string)=>p.find(x=>x.type===key)?.value??"";
 const today=new Date(Date.UTC(Number(get("year")),Number(get("month"))-1,Number(get("day"))));
 today.setUTCDate(today.getUTCDate()-1);
 return today.toISOString().slice(0,10);
}
function numeric(value:unknown):number|null{
 if(value===null||value===undefined||value==="")return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
function startTiming(value:unknown){
 const raw=value==null?"":String(value).trim();
 if(!raw)return {raw:null,value:null,isF:false};
 if(/^F/i.test(raw))return {raw,value:null,isF:true};
 const n=Number(raw);
 if(!Number.isFinite(n))return {raw,value:null,isF:false};
 if(n<0)return {raw,value:null,isF:true};
 return {raw,value:n,isF:false};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const token=req.headers.get("x-cron-token")??"";
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 try{
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"自動収集の認証に失敗しました"},401);
  const date=jstYesterday(),year=date.slice(0,4),compact=date.replaceAll("-","");
  const owners=await sql`select distinct user_id from public.historical_motor_entries`;
  if(!owners.length)return reply({error:"履歴データの保存先ユーザーがありません。先にクラウドへログインして履歴を作成してください。"},409);
  const upstream=await fetch(`https://boatraceopenapi.github.io/api/v1/${year}/${compact}.json`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(25000)});
  if(upstream.status===404)return reply({success:true,date,status:"not_published_or_no_races",saved_users:0});
  if(!upstream.ok)throw new Error("公開データ HTTP "+upstream.status);
  const payload=await upstream.json();
  const stadiums=payload?.programs?.stadiums;
  if(!stadiums||typeof stadiums!=="object")throw new Error("公開データの形式を確認できません");
  const venues:Record<string,any>={};
  const detailRows:any[]=[];
  let racesSeen=0,entriesSeen=0;
  for(const [venueCode,stadium] of Object.entries(stadiums)){
   const venueOut:Record<string,any>={};
   for(const [raceKey,race] of Object.entries((stadium as any)?.races??{}) as [string,any][]){
    racesSeen++;
    const raceNo=Number(race?.race_number??raceKey);
    if(!Number.isInteger(raceNo)||raceNo<1||raceNo>12)continue;
    const racers=race?.racers??{},previewRacers=race?.preview?.racers??{},resultRacers=race?.result?.racers??{};
    for(let lane=1;lane<=6;lane++){
     const b=racers[String(lane)]??{},p=previewRacers[String(lane)]??{},r=resultRacers[String(lane)]??{};
     const motor=Number(b.motor_number);
     if(!Number.isInteger(motor)||motor<=0)continue;
     const key=String(motor);
     const m=venueOut[key]??={motor_number:motor,entries:0,first_places:0,exhibition_sum:0,exhibition_count:0,lap_sum:0,lap_count:0,straight_sum:0,straight_count:0,turn_sum:0,turn_count:0,exhibition_st_sum:0,exhibition_st_count:0,exhibition_f_count:0};
     m.entries++;entriesSeen++;
     const exST=startTiming(p.start_timing),actualST=startTiming(r.start_timing);
     detailRows.push({
      race_date:date,venue_code:Number(venueCode),venue_name:VENUES[String(venueCode)]??String(venueCode),
      race_no:raceNo,lane,racer_name:b.racer_name??b.name??null,
      racer_registration_no:b.registration_number==null?null:String(b.registration_number),
      racer_class:b.rank_number==null?null:String(b.rank_number),
      motor_number:motor,boat_number:Number(b.boat_number)||null,
      exhibition_time:numeric(p.exhibition_time),lap_time:numeric(p.lap_time),
      straight_time:numeric(p.straight_time),turn_time:numeric(p.turn_time),
      exhibition_st_raw:exST.raw,exhibition_st:exST.value,exhibition_st_is_f:exST.isF,
      actual_st_raw:actualST.raw,actual_st:actualST.value,actual_st_is_f:actualST.isF,
      finish_rank:numeric(r.place_number),actual_course:numeric(r.course_number),
      source_data:{racer:b,preview:p,result:r}
     });
     if(Number(r.place_number)===1)m.first_places++;
     const add=(value:unknown,sumKey:string,countKey:string)=>{
      const n=numeric(value);
      if(n!==null&&n>0){m[sumKey]+=n;m[countKey]++;}
     };
     add(p.exhibition_time,"exhibition_sum","exhibition_count");
     add(p.lap_time,"lap_sum","lap_count");
     add(p.straight_time,"straight_sum","straight_count");
     add(p.turn_time,"turn_sum","turn_count");
     if(exST.isF)m.exhibition_f_count++;
     else if(exST.value!==null){m.exhibition_st_sum+=exST.value;m.exhibition_st_count++;}
    }
   }
   venues[String(venueCode)]=Object.values(venueOut).map((m:any)=>({
    ...m,
    avg_exhibition:m.exhibition_count?m.exhibition_sum/m.exhibition_count:null,
    avg_lap:m.lap_count?m.lap_sum/m.lap_count:null,
    avg_straight:m.straight_count?m.straight_sum/m.straight_count:null,
    avg_turn:m.turn_count?m.turn_sum/m.turn_count:null,
    avg_exhibition_st:m.exhibition_st_count?m.exhibition_st_sum/m.exhibition_st_count:null
   }));
  }
  if(!detailRows.length)return reply({success:true,date,status:"no_motor_entries",races_seen:racesSeen,saved_users:0});
  const results:any[]=[];
  for(const owner of owners){
   let saved=0;
   for(const row of detailRows){
    await sql`insert into public.historical_motor_entries
     (user_id,race_date,venue_code,venue_name,race_no,lane,racer_name,racer_registration_no,racer_class,motor_number,boat_number,
      exhibition_time,lap_time,straight_time,turn_time,exhibition_st_raw,exhibition_st,exhibition_st_is_f,
      actual_st_raw,actual_st,actual_st_is_f,finish_rank,actual_course,source_name,source_data)
     values
     (${owner.user_id},${date},${row.venue_code},${row.venue_name},${row.race_no},${row.lane},${row.racer_name},${row.racer_registration_no},${row.racer_class},${row.motor_number},${row.boat_number},
      ${row.exhibition_time},${row.lap_time},${row.straight_time},${row.turn_time},${row.exhibition_st_raw},${row.exhibition_st},${row.exhibition_st_is_f},
      ${row.actual_st_raw},${row.actual_st},${row.actual_st_is_f},${row.finish_rank},${row.actual_course},'boatraceopenapi-v1',${sql.json(row.source_data)})
     on conflict(user_id,race_date,venue_code,race_no,lane) do update set
      venue_name=excluded.venue_name,racer_name=coalesce(excluded.racer_name,historical_motor_entries.racer_name),
      racer_registration_no=coalesce(excluded.racer_registration_no,historical_motor_entries.racer_registration_no),
      racer_class=coalesce(excluded.racer_class,historical_motor_entries.racer_class),
      motor_number=excluded.motor_number,boat_number=coalesce(excluded.boat_number,historical_motor_entries.boat_number),
      exhibition_time=coalesce(excluded.exhibition_time,historical_motor_entries.exhibition_time),
      lap_time=coalesce(excluded.lap_time,historical_motor_entries.lap_time),
      straight_time=coalesce(excluded.straight_time,historical_motor_entries.straight_time),
      turn_time=coalesce(excluded.turn_time,historical_motor_entries.turn_time),
      exhibition_st_raw=coalesce(excluded.exhibition_st_raw,historical_motor_entries.exhibition_st_raw),
      exhibition_st=coalesce(excluded.exhibition_st,historical_motor_entries.exhibition_st),
      exhibition_st_is_f=excluded.exhibition_st_is_f,
      actual_st_raw=coalesce(excluded.actual_st_raw,historical_motor_entries.actual_st_raw),
      actual_st=coalesce(excluded.actual_st,historical_motor_entries.actual_st),
      actual_st_is_f=excluded.actual_st_is_f,
      finish_rank=coalesce(excluded.finish_rank,historical_motor_entries.finish_rank),
      actual_course=coalesce(excluded.actual_course,historical_motor_entries.actual_course),
      source_data=coalesce(historical_motor_entries.source_data,'{}'::jsonb)||excluded.source_data`;
    saved++;
   }
   await sql`insert into public.historical_motor_daily(user_id,race_date,source,motor_data,imported_at)
    values(${owner.user_id},${date},'boatraceopenapi-v1',${sql.json({venues,races_seen:racesSeen,entries_seen:entriesSeen})},now())
    on conflict(user_id,race_date) do update set source=excluded.source,motor_data=excluded.motor_data,imported_at=now()`;
   results.push({user_id:String(owner.user_id),saved_entries:saved});
  }
  return reply({success:true,date,source:"boatraceopenapi-v1",races_seen:racesSeen,entries_seen:entriesSeen,saved_users:results.length,results});
 }catch(error){return reply({error:error instanceof Error?error.message:"自動収集エラー"},500);}
 finally{await sql.end({timeout:5});}
});
