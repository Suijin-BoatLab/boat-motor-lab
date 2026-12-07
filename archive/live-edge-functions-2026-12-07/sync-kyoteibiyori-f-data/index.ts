import postgres from "npm:postgres@3.4.5";
const ORIGIN="https://www.kyoteibiyori.com";
const VENUES:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
function date8(v:any):string|null{const s=String(v??"");return /^\d{8}$/.test(s)?s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8):null;}
Deno.serve(async(req:Request)=>{
 const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"};
 const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const token=req.headers.get("x-cron-token")??"",db=Deno.env.get("SUPABASE_DB_URL")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 let runId:number|null=null;
 try{
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"認証失敗"},401);
  const run=await sql`insert into public.kyoteibiyori_f_sync_runs default values returning id`;
  runId=Number(run[0].id);
  const page=await fetch(ORIGIN+"/data/",{headers:{"User-Agent":"Mozilla/5.0","Accept":"text/html"},signal:AbortSignal.timeout(20000)});
  if(!page.ok)throw new Error("データ分析ページ HTTP "+page.status);
  const html=await page.text();
  const jsMatch=html.match(/<script[^>]+src=["']([^"']*\/data\/data\.js[^"']*)["']/i);
  if(!jsMatch)throw new Error("データ分析ページから取得用スクリプトを確認できません");
  const jsUrl=new URL(jsMatch[1],ORIGIN).toString();
  const jsRes=await fetch(jsUrl,{headers:{"User-Agent":"Mozilla/5.0","Referer":ORIGIN+"/data/"},signal:AbortSignal.timeout(20000)});
  if(!jsRes.ok)throw new Error("取得用スクリプト HTTP "+jsRes.status);
  const js=await jsRes.text();
  if(!js.includes("function GetFlyingYasumiKikan")||!js.includes("request_odds_best.php"))throw new Error("F休み取得処理の構造が想定と異なります");
  const res=await fetch(ORIGIN+"/data/request_odds_best.php",{
   method:"POST",
   headers:{"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest","Referer":ORIGIN+"/data/","Accept":"application/json, text/javascript, */*; q=0.01"},
   body:new URLSearchParams({data:JSON.stringify({tab:9})}).toString(),
   signal:AbortSignal.timeout(30000)
  });
  if(!res.ok)throw new Error("F休み一覧 HTTP "+res.status);
  const data=await res.json();
  if(!Array.isArray(data?.flying_list))throw new Error("F休み一覧の形式が確認できません");
  const ownerRows=await sql`select user_id from public.racer_master group by user_id order by count(*) desc limit 1`;
  const owner=ownerRows[0]?.user_id;if(!owner)throw new Error("選手マスターの保存先がありません");
  const roster=await sql`select racer_registration_no from public.racer_master where user_id=${owner}`;
  const known=new Set(roster.map((x:any)=>String(x.racer_registration_no)));
  const now=new Date().toISOString().slice(0,10);
  let saved=0,skipped=0,matched=0;
  const perRacer=new Map<string,any[]>();
  for(const x of data.flying_list){
   const reg=String(x.player_no??"").trim(),incident=date8(x.hiduke),start=date8(x.start_hiduke),end=date8(x.end_hiduke);
   const rank=Number(x.rank);
   if(!/^\d{4}$/.test(reg)||rank!==-1||!incident||!start||!end){skipped++;continue;}
   if(known.has(reg))matched++;
   const venue=Number(x.place_no),race=Number(x.race_no);
   await sql`
    insert into public.racer_f_incidents(user_id,racer_registration_no,racer_name,incident_date,venue_code,venue_name,race_no,lane,f_type,suspension_start_date,suspension_end_date,source_name,source_data,notes,updated_at)
    values(${owner},${reg},${String(x.player_name??"")||null},${incident},${venue>=1&&venue<=24?venue:null},${String(x.place_name??VENUES[venue]??"")||null},${Number.isInteger(race)&&race>=1&&race<=12?race:null},null,'F',${start},${end},'ボートレース日和（自動取得）',${sql.json(x)},'F休み期間一覧から取得',now())
    on conflict(user_id,racer_registration_no,incident_date,(coalesce(venue_code,0)),(coalesce(race_no,0)),(coalesce(lane,0)))
    do update set racer_name=excluded.racer_name,venue_name=excluded.venue_name,suspension_start_date=excluded.suspension_start_date,suspension_end_date=excluded.suspension_end_date,source_name=excluded.source_name,source_data=excluded.source_data,updated_at=now()
   `;
   saved++;
   const arr=perRacer.get(reg)??[];arr.push(x);perRacer.set(reg,arr);
  }
  for(const [reg,arr] of perRacer){
   const sorted=arr.filter(x=>date8(x.start_hiduke)&&date8(x.end_hiduke)).sort((a,b)=>String(b.start_hiduke).localeCompare(String(a.start_hiduke)));
   const current=sorted.find(x=>date8(x.end_hiduke)!==null&&date8(x.end_hiduke)!<now);
   const active=sorted.filter(x=>{const e=date8(x.end_hiduke);return e!==null&&e>=now;});
   const latest=active[0]??sorted[0];
   await sql`
    insert into public.racer_incident_source_snapshots(user_id,racer_registration_no,racer_name,source_name,source_url,captured_at,current_f_count,unserved_f_count,previous_f_count,accident_points,accident_rate,suspension_start_date,suspension_end_date,data_status,source_data,notes,updated_at)
    values(${owner},${reg},${String(latest?.player_name??"")||null},'ボートレース日和','https://www.kyoteibiyori.com/data/',now(),null,null,null,null,null,${latest?date8(latest.start_hiduke):null},${latest?date8(latest.end_hiduke):null},'partial',${sql.json({flying_records:sorted})},'F休み期間一覧を自動取得。今期・前期F回数と事故点・事故率は別データ取得待ち。',now())
    on conflict(user_id,racer_registration_no,source_name)
    do update set racer_name=excluded.racer_name,captured_at=now(),unserved_f_count=null,suspension_start_date=excluded.suspension_start_date,suspension_end_date=excluded.suspension_end_date,data_status='partial',source_data=excluded.source_data,notes=excluded.notes,updated_at=now()
   `;
  }
  const unmatchedRegs=[...perRacer.keys()].filter(reg=>!known.has(reg));
  const unmatched=unmatchedRegs.length;
  await sql`update public.kyoteibiyori_f_sync_runs set finished_at=now(),status='success',source_count=${data.flying_list.length},matched_racers=${perRacer.size-unmatched},unmatched_racers=${unmatched},inserted_or_updated=${saved},skipped_count=${skipped},details=${sql.json({source:"ボートレース日和 F休み期間",source_url:ORIGIN+"/data/",f_records:data.flying_list.length,unique_racers:perRacer.size,race_list_count:Array.isArray(data.race_list)?data.race_list.length:0,imported_at:now})} where id=${runId}`;
  return reply({ok:true,run_id:runId,source_records:data.flying_list.length,unique_racers:perRacer.size,matched_racers:perRacer.size-unmatched,unmatched_racers:unmatched,inserted_or_updated:saved,skipped});
 }catch(e){
  if(runId!==null)await sql`update public.kyoteibiyori_f_sync_runs set finished_at=now(),status='error',error=${String(e)} where id=${runId}`;
  return reply({ok:false,run_id:runId,error:String(e)},500);
 }finally{await sql.end({timeout:5});}
});