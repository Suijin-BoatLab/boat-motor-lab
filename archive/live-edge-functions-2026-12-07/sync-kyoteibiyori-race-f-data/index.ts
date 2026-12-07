import postgres from "npm:postgres@3.4.5";
const ORIGIN="https://www.kyoteibiyori.com";
const VENUES:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
const headers={"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,application/json,*/*"};
const date8=(v:string)=>/^\d{8}$/.test(v)?v:v.replaceAll("-","");
const num=(v:any)=>{if(v===null||v===undefined||v==="")return null;const n=Number(v);return Number.isFinite(n)?n:null};
async function getRace(date:string,place:number,race:number){
 const url=`${ORIGIN}/race_shusso.php?hiduke=${date}&place_no=${place}&race_no=${race}`;
 let html="";
 for(let attempt=0;attempt<4;attempt++){
  try{
   const pr=await fetch(url,{headers,signal:AbortSignal.timeout(22000)});
   if(pr.status===404)return {skip:true,why:"page_http_404"};
   if(!pr.ok)throw new Error("page_http_"+pr.status);
   html=await pr.text();break;
  }catch(e){if(attempt===3)return {skip:true,why:String(e)};await new Promise(r=>setTimeout(r,1200*(attempt+1)));}
 }
 const hidden:Record<string,string>={};
 for(const m of html.matchAll(/<input[^>]+type=["']hidden["'][^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi))hidden[m[1]]=m[2];
 const csrf=html.match(/(?:var|let|const)\s+CSRF_TOKEN\s*=\s*["']([^"']+)["']/i)?.[1]??html.match(/name=["']csrf-token["']\s+content=["']([^"']+)["']/i)?.[1]??"";
 if(!csrf)return {skip:true,why:"csrf_missing"};
 const detail={place_no:place,race_no:race,hiduke:date,race_name:hidden.race_name??"",season:hidden.season??date.slice(0,4),term:hidden.term??"",kaisai_key:hidden.kaisai_key??"",taikai_count:hidden.taikai_count??"0",group_no:hidden.group_no??"0",type:0,grade:0};
 let data:any=null;
 for(let attempt=0;attempt<4;attempt++){
  try{
   const dr=await fetch(ORIGIN+"/request_race_shusso_detail_v4.php",{method:"POST",headers:{...headers,"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest","Referer":url},body:new URLSearchParams({data:JSON.stringify(detail),token:csrf}).toString(),signal:AbortSignal.timeout(22000)});
   if(!dr.ok)throw new Error("detail_http_"+dr.status);
   data=await dr.json();break;
  }catch(e){if(attempt===3)return {skip:true,why:String(e)};await new Promise(r=>setTimeout(r,1500*(attempt+1)));}
 }
 return {skip:false,data,url};
}
Deno.serve(async(req:Request)=>{
 const h={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"};
 const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:h});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"",token=req.headers.get("x-cron-token")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 try{
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"認証失敗"},401);
  const body=await req.json().catch(()=>({}));
  const date=date8(String(body.date??new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"})));
  if(!/^\d{8}$/.test(date))return reply({error:"日付形式はYYYYMMDD"},400);
  const places=Array.isArray(body.place_nos)?body.place_nos.map(Number).filter((n:number)=>VENUES[n]):body.place_no?[Number(body.place_no)]:Object.keys(VENUES).map(Number);
  const races=body.race_no?[Number(body.race_no)]:Array.from({length:12},(_,i)=>i+1);
  let scanned=0,success=0,stored=0,skipped=0,errors:string[]=[];
  const jobs=places.flatMap(place=>races.map(race=>({place,race})));
  let cursor=0;
  async function worker(){
   while(cursor<jobs.length){
    const job=jobs[cursor++];scanned++;
    try{
     const result=await getRace(date,job.place,job.race);
     if(result.skip){skipped++;continue;}
     const list=Array.isArray(result.data?.race_list)?result.data.race_list:[];
     if(!list.length){skipped++;continue;}
     success++;
     for(const p of list){
      const reg=String(p.player_no??"").trim();
      if(!/^\d{4}$/.test(reg))continue;
      const current=num(p.flying),unserved=num(p.mishoka_flying),previous=num(p.zenki_flying),points=num(p.jiko_ten),rate=num(p.jiko_ritsu);
      const master=await sql`select user_id,racer_name from public.racer_master where racer_registration_no=${reg} limit 1`;
      if(!master.length)continue;
      await sql`insert into public.racer_incident_source_snapshots
       (user_id,racer_registration_no,racer_name,source_name,source_url,captured_at,current_f_count,unserved_f_count,previous_f_count,accident_points,accident_rate,data_status,source_data,notes)
       values(${master[0].user_id},${reg},${String(p.player_name??master[0].racer_name)},'ボートレース日和（出走表詳細）',${result.url},now(),${current},${unserved},${previous},${points},${rate},'partial',${sql.json(p)},${"取得日 "+date+" "+VENUES[job.place]+" "+job.race+"R"})
       on conflict(user_id,racer_registration_no,source_name) do update set
       racer_name=excluded.racer_name,source_url=excluded.source_url,captured_at=excluded.captured_at,
       current_f_count=excluded.current_f_count,unserved_f_count=excluded.unserved_f_count,
       previous_f_count=excluded.previous_f_count,accident_points=excluded.accident_points,
       accident_rate=excluded.accident_rate,data_status='partial',source_data=excluded.source_data,
       notes=excluded.notes,updated_at=now()`;
      stored++;
     }
    }catch(e){errors.push(VENUES[job.place]+" "+job.race+"R: "+String(e).slice(0,180));}
   }
  }
  await worker();
  const coverage=await sql`select count(distinct racer_registration_no)::int as racers,
    count(*) filter(where current_f_count is not null)::int as current_f,
    count(*) filter(where accident_points is not null)::int as accident_points
    from public.racer_incident_source_snapshots where source_name='ボートレース日和（出走表詳細）'`;
  return reply({ok:true,date,places:places.length,races_per_place:races.length,scanned,successful_races:success,skipped,stored_rows:stored,coverage:coverage[0],errors:errors.slice(0,20),note:"その日に出走表が取得できた選手のデータを保存。未出走選手の値を0とは扱いません。"});
 }catch(e){return reply({error:String(e)},500);}finally{await sql.end();}
});