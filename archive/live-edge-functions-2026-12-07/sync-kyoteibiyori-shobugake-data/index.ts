import postgres from "npm:postgres@3.4.5";
const ORIGIN="https://www.kyoteibiyori.com";
const VENUES:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
const headers={"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,application/json,*/*"};
const clean=(s:string)=>s.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&quot;/g,'"').replace(/&amp;/g,"&").replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/\s+/g," ").trim();
Deno.serve(async(req:Request)=>{
 const h={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
 const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:h});
 if(req.method==="OPTIONS")return new Response("ok",{status:200,headers:h});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 try{
  const authHeader=req.headers.get("Authorization")??"";
  const supabaseUrl=Deno.env.get("SUPABASE_URL")??"";
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")??"";
  if(!authHeader.startsWith("Bearer ")||!supabaseUrl||!anonKey)return reply({error:"ログイン認証が必要です"},401);
  const userResponse=await fetch(supabaseUrl+"/auth/v1/user",{headers:{apikey:anonKey,Authorization:authHeader}});
  if(!userResponse.ok)return reply({error:"ログイン認証に失敗しました"},401);
  const authUser=await userResponse.json();
  if(!authUser?.id)return reply({error:"ユーザー情報を確認できません"},401);
  const body=await req.json().catch(()=>({}));
  const date=String(body.date??new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Tokyo"})).replaceAll("-","");
  const place=Number(body.place_no),race=Number(body.race_no);
  if(!/^\d{8}$/.test(date)||!VENUES[place]||race<1||race>12)return reply({error:"date(YYYYMMDD), place_no(1-24), race_no(1-12)を指定してください"},400);
  const url=`${ORIGIN}/race_shusso.php?hiduke=${date}&place_no=${place}&race_no=${race}`;
  const page=await fetch(url,{headers,signal:AbortSignal.timeout(25000)});
  if(!page.ok)return reply({error:"出走表取得失敗",status:page.status,url},502);
  const html=await page.text();
  const hidden:Record<string,string>={};
  for(const m of html.matchAll(/<input[^>]+type=["']hidden["'][^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi))hidden[m[1]]=m[2];
  const csrf=html.match(/(?:var|let|const)\s+CSRF_TOKEN\s*=\s*["']([^"']+)["']/i)?.[1]??html.match(/name=["']csrf-token["']\s+content=["']([^"']+)["']/i)?.[1]??"";
  if(!csrf)return reply({error:"CSRFトークンを確認できません",url},502);
  const detail={place_no:place,race_no:race,hiduke:date,race_name:hidden.race_name??"",season:hidden.season??date.slice(0,4),term:hidden.term??"",kaisai_key:hidden.kaisai_key??"",taikai_count:hidden.taikai_count??"0",group_no:hidden.group_no??"0",type:0,grade:0};
  const dr=await fetch(ORIGIN+"/request_race_shusso_detail_v4.php",{method:"POST",headers:{...headers,"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest","Referer":url},body:new URLSearchParams({data:JSON.stringify(detail),token:csrf}).toString(),signal:AbortSignal.timeout(25000)});
  if(!dr.ok)return reply({error:"出走表詳細API取得失敗",status:dr.status,url},502);
  const payload=await dr.json(),racers=Array.isArray(payload?.race_list)?payload.race_list:[];
  if(!racers.length)return reply({ok:true,date,venue:VENUES[place],race_no:race,found:0,saved:0,note:"出走選手データがありません"});
  const rows:string[]=[];
  for(const tr of html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)){
   const row=tr[0],plain=clean(row);
   if(!/勝負駆け|勝負がけ|勝負掛け/.test(plain))continue;
   const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>clean(m[1]));
   for(let i=0;i<Math.min(cells.length,racers.length);i++){
    const text=cells[i];
    if(/勝負駆け|勝負がけ|勝負掛け/.test(text))rows.push(JSON.stringify({lane:i+1,racer:racers[i],text}));
   }
  }
  let saved=0,unmatched=0;
  for(const raw of [...new Set(rows)]){
   const item=JSON.parse(raw),p=item.racer,reg=String(p.player_no??"").trim();
   if(!/^\d{4}$/.test(reg)){unmatched++;continue}
   const master=await sql`select racer_name from public.racer_master where racer_registration_no=${reg} limit 1`;
   if(!master.length){unmatched++;continue}
   await sql`insert into public.racer_shobugake_source_snapshots
    (user_id,race_date,venue_no,venue_name,race_no,lane,racer_registration_no,racer_name,shobugake_text,shobugake_category,source_name,source_url,source_data,captured_at)
    values(${authUser.id},to_date(${date},'YYYYMMDD'),${place},${VENUES[place]},${race},${item.lane},${reg},${String(p.player_name??master[0].racer_name)},${item.text},'コメント記載', 'ボートレース日和',${url},${sql.json(p)},now())
    on conflict(user_id,race_date,venue_no,race_no,racer_registration_no,source_name) do update set
    lane=excluded.lane,racer_name=excluded.racer_name,shobugake_text=excluded.shobugake_text,source_url=excluded.source_url,source_data=excluded.source_data,captured_at=now(),updated_at=now()`;
   saved++;
  }
  return reply({ok:true,date,venue:VENUES[place],race_no:race,participants:racers.length,found:rows.length,saved,unmatched,url,note:"出走表のコメント欄に勝負がけ表現がある選手のみ保存。文言の自動推測は行いません。"});
 }catch(e){return reply({error:String(e)},500)}finally{await sql.end()}
});