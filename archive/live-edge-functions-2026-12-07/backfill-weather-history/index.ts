import postgres from "npm:postgres@3.4.5";
type Obj=Record<string,any>;
const H={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-cron-token","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:H});
const n=(v:unknown)=>{if(v===null||v===undefined||v==="")return null;const x=Number(v);return Number.isFinite(x)?x:null;};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:H});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const sql=postgres(Deno.env.get("SUPABASE_DB_URL")??"",{max:1,connect_timeout:10});
 try{
  const token=req.headers.get("x-cron-token")??"";
  const a=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) ok`;
  if(!a[0]?.ok)return reply({error:"認証失敗"},401);
  const b=await req.json(),from=String(b.date_from??""),to=String(b.date_to??"");
  if(!/^2026-\d\d-\d\d$/.test(from)||!/^2026-\d\d-\d\d$/.test(to)||from>"2026-11-26"||from>to)return reply({error:"日付指定が不正です"},400);
  const days=(Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000+1;
  if(days>7)return reply({error:"一度に最大7日分です"},400);
  const totals={days:0,races_seen:0,saved:0,missing_preview:0,missing_days:0};const detail:Obj[]=[];
  for(let i=0;i<days;i++){
   const d=new Date(Date.parse(from+"T00:00:00Z")+i*86400000).toISOString().slice(0,10),compact=d.replaceAll("-","");
   const url=`https://boatraceopenapi.github.io/api/v1/2026/${compact}.json`;
   const res=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
   if(res.status===404){totals.missing_days++;detail.push({date:d,status:"no_data"});continue;}
   if(!res.ok)throw new Error(d+" HTTP "+res.status);
   const data=await res.json(),stadiums=data?.programs?.stadiums??{};const rows:Obj[]=[];let races=0,missing=0;
   for(const [vk,stadium] of Object.entries(stadiums)){
    const venue=Number(vk);if(venue<1||venue>24)continue;
    for(const [rk,race] of Object.entries((stadium as Obj)?.races??{})){
     const raceNo=Number(rk);if(raceNo<1||raceNo>12)continue;races++;
     const p=((race as Obj)?.preview&&typeof (race as Obj).preview==="object"?(race as Obj).preview:{}) as Obj;
     const row={race_date:d,venue_code:venue,race_no:raceNo,wind_speed:n(p.wind_speed),wind_direction_number:n(p.wind_direction_number),wave_height:n(p.wave_height),weather_number:n(p.weather_number),air_temperature:n(p.air_temperature),water_temperature:n(p.water_temperature),observation_time:p.observation_time??p.weather_observation_time??p.measured_at??null,source_data:{source_url:url,preview:p}};
     if([row.wind_speed,row.wind_direction_number,row.wave_height,row.weather_number,row.air_temperature,row.water_temperature].every(x=>x===null)){missing++;continue;}
     rows.push(row);
    }
   }
   if(rows.length){
    await sql`insert into public.historical_weather_entries(race_date,venue_code,race_no,wind_speed,wind_direction_number,wave_height,weather_number,air_temperature,water_temperature,observation_time,source_name,source_data,fetched_at)
      select x.race_date,x.venue_code,x.race_no,x.wind_speed,x.wind_direction_number,x.wave_height,x.weather_number,x.air_temperature,x.water_temperature,x.observation_time,'boatraceopenapi-v1',x.source_data,now()
      from jsonb_to_recordset(${sql.json(rows)}) as x(race_date date,venue_code smallint,race_no smallint,wind_speed numeric,wind_direction_number smallint,wave_height numeric,weather_number smallint,air_temperature numeric,water_temperature numeric,observation_time text,source_data jsonb)
      on conflict(race_date,venue_code,race_no) do update set wind_speed=excluded.wind_speed,wind_direction_number=excluded.wind_direction_number,wave_height=excluded.wave_height,weather_number=excluded.weather_number,air_temperature=excluded.air_temperature,water_temperature=excluded.water_temperature,observation_time=excluded.observation_time,source_name=excluded.source_name,source_data=excluded.source_data,fetched_at=now()`;
   }
   totals.days++;totals.races_seen+=races;totals.saved+=rows.length;totals.missing_preview+=missing;
   detail.push({date:d,status:"ok",races_seen:races,saved:rows.length,missing_preview:missing});
  }
  return reply({success:true,source:"BOAT RACE Open API v1 preview",range:{from,to},totals,detail});
 }catch(e){return reply({error:e instanceof Error?e.message:"weather backfill failed"},500);}
 finally{await sql.end({timeout:5});}
});