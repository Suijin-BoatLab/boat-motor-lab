import postgres from "npm:postgres@3.4.5";
const ORIGIN="https://www.kyoteibiyori.com";
const headers={"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,*/*"};
const clean=(s:string)=>s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&").replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCharCode(parseInt(h,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/\s+/g," ").trim();
Deno.serve(async(req:Request)=>{
 const headersOut={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"};
 const reply=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:headersOut});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"",token=req.headers.get("x-cron-token")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,connect_timeout:10});
 try{
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"認証失敗"},401);
  const body=await req.json().catch(()=>({}));
  const date=String(body.date??new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"})).replaceAll("-","");
  if(!/^\d{8}$/.test(date))return reply({error:"日付はYYYYMMDD"},400);
  const url=`${ORIGIN}/shinsa/kyubetsu/?hiduke=${date}&mode=2`;
  const res=await fetch(url,{headers,signal:AbortSignal.timeout(30000)});
  if(!res.ok)return reply({error:"取得元HTTPエラー",status:res.status},502);
  const html=await res.text();
  const rows:Array<{reg:string,name:string,accident:number,raw:string}>=[];
  for(const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const cells=[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>clean(x[1]));
   if(cells.length<6)continue;
   const first=cells[0].match(/^(\d{4})\s*(.+)$/);
   if(!first)continue;
   const reg=first[1],name=first[2].replace(/[♥♡]/g,"").trim();
   const rateIndex=cells.findIndex((v,i)=>i>2 && /^⚠?\d+\.\d{2}$/.test(v));
   if(rateIndex<0)continue;
   const accident=Number(cells[rateIndex].replace("⚠",""));
   if(!Number.isFinite(accident))continue;
   rows.push({reg,name,accident,raw:cells.join(" | ")});
  }
  if(rows.length<100)return reply({error:"選手一覧の解析件数が少ないため保存を中止",parsed:rows.length,html_length:html.length},422);
  let matched=0,stored=0,unmatched=0;
  for(const p of rows){
   const master=await sql`select user_id,racer_name from public.racer_master where racer_registration_no=${p.reg} limit 1`;
   if(!master.length){unmatched++;continue;}
   matched++;
   await sql`insert into public.racer_incident_source_snapshots
    (user_id,racer_registration_no,racer_name,source_name,source_url,captured_at,accident_rate,data_status,source_data,notes)
    values(${master[0].user_id},${p.reg},${p.name||master[0].racer_name},'ボートレース日和（級別審査・参考事故率）',${url},now(),${p.accident},'partial',${sql.json({row:p.raw,as_of:date,accident_rate_is_reference:true})},'ボートレース日和の級別審査一覧から取得した参考事故率')
    on conflict(user_id,racer_registration_no,source_name) do update set
    racer_name=excluded.racer_name,source_url=excluded.source_url,captured_at=excluded.captured_at,
    accident_rate=excluded.accident_rate,data_status='partial',source_data=excluded.source_data,notes=excluded.notes,updated_at=now()`;
   stored++;
  }
  return reply({ok:true,date,source:url,parsed_rows:rows.length,matched,unmatched,stored,source_policy:"ボートレース日和の参考事故率をそのまま保存。出走表詳細のF関連データは上書きしない。"});
 }catch(e){return reply({error:String(e)},500)}finally{await sql.end()}
});