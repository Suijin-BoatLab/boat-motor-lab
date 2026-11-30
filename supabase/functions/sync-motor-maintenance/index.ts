import postgres from "npm:postgres@3.4.5";
import { load } from "npm:cheerio@1.0.0";

const ORIGIN = "https://www.kyoteibiyori.com";
const VENUES: Record<string, number> = {"桐生":1,"戸田":2,"江戸川":3,"平和島":4,"多摩川":5,"浜名湖":6,"蒲郡":7,"常滑":8,"津":9,"三国":10,"びわこ":11,"住之江":12,"尼崎":13,"鳴門":14,"丸亀":15,"児島":16,"宮島":17,"徳山":18,"下関":19,"若松":20,"芦屋":21,"福岡":22,"唐津":23,"大村":24};
const VENUE_NAMES = Object.fromEntries(Object.entries(VENUES).map(([name,code])=>[String(code),name]));
const jstDate = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const validDate = (s:string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s+"T00:00:00Z")) && new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
const clean = (s:string) => s.replace(/\s+/g," ").replace(/\u00a0/g," ").trim();

Deno.serve(async(req:Request)=>{
 const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"};
 const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
 if(req.method==="OPTIONS")return new Response("ok",{headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-cron-token","Access-Control-Allow-Methods":"POST,OPTIONS"}});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const token=req.headers.get("x-cron-token")??"", db=Deno.env.get("SUPABASE_DB_URL")??"";
 if(!db)return reply({error:"DB接続設定なし"},500);
 const sql=postgres(db,{max:1,idle_timeout:20,connect_timeout:10});
 try{
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"認証失敗"},401);
  let body:any={};try{body=await req.json()}catch{}
  const to=String(body.to??jstDate()),from=String(body.from??to);
  if(!validDate(from)||!validDate(to)||from>to)return reply({error:"日付指定が正しくありません"},400);
  const days=Math.floor((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000)+1;
  if(days>30)return reply({error:"一度に取得できるのは30日分までです"},400);
  const saved:any[]=[],empty:any[]=[],errors:any[]=[];
  for(let i=0;i<days;i++){
   const date=new Date(Date.parse(from+"T00:00:00Z")+i*86400000).toISOString().slice(0,10);
   const url=ORIGIN+"/blog/"+date.replaceAll("-","")+"0001";
   try{
    const res=await fetch(url,{headers:{"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,application/xhtml+xml","Referer":ORIGIN+"/"},signal:AbortSignal.timeout(20000)});
    if(res.status===404){empty.push({date,reason:"日別データ未公開"});continue;}
    if(!res.ok)throw new Error("HTTP "+res.status);
    const html=await res.text();
    const $=load(html);
    let table:any=null;
    $("table").each((_,el)=>{
     const head=clean($(el).find("tr").first().text());
     if(head.includes("部品交換")&&head.includes("モーター")&&head.includes("場")){table=el;return false;}
    });
    if(!table){
     $("table").each((_,el)=>{
      let found=false;
      $(el).find("tr").each((__,tr)=>{
       const cells=$(tr).find("th,td").map((___,td)=>clean($(td).text())).get();
       if(cells.length>=3&&VENUES[cells[0]]&&/^\\d+$/.test(cells[1])&&cells[2]){table=el;found=true;return false;}
      });
      if(found)return false;
     });
    }
    if(!table){
     const text=clean($("body").text());
     if(text.includes("本日の中間整備はありません")||text.includes("中間整備情報")){empty.push({date,reason:"掲載情報なし、または場・モーターを特定できる行なし"});continue;}
     throw new Error("中間整備情報テーブルが見つかりません（ページ構造変更の可能性）");
    }
    const rows:any[]=[];
    $(table).find("tr").each((idx,tr)=>{
     if(idx===0)return;
     const cells=$(tr).find("th,td").map((_,td)=>clean($(td).text())).get();
     if(cells.length<3)return;
     const venueName=cells[0],venueCode=VENUES[venueName];
     const motorMatch=cells[1].match(/\d+/),motorNumber=motorMatch?Number(motorMatch[0]):NaN;
     const detail=cells[2];
     if(!venueCode||!Number.isInteger(motorNumber)||motorNumber<=0||!detail)return;
     const tail=cells.slice(3);
     const regIndex=tail.findIndex((x:string)=>/\d{4}/.test(x));
     const regMatch=regIndex>=0?tail[regIndex].match(/\d{4}/):null;
     const racerRegistrationNo=regMatch?regMatch[0]:null;
     const racerName=regIndex>=0?(tail[regIndex].replace(/\d{4}/,"").trim()||tail[regIndex+1]||null):(tail.find((x:string)=>/[ぁ-んァ-ヶ一-龠]/.test(x)&&!/^\d{1,2}R$/.test(x))??null);
     const raceCell=tail.find((x:string)=>/^\d{1,2}R$/.test(x));
     const laneCell=tail.find((x:string)=>/^[1-6]$/.test(x));
     rows.push({venue_code:venueCode,venue_name:venueName,motor_number:motorNumber,maintenance_date:date,maintenance_type:"部品交換・中間整備",maintenance_detail:detail,racer_name:racerName,racer_registration_no:racerRegistrationNo,race_no:raceCell?Number(raceCell.replace("R","")):null,lane:laneCell?Number(laneCell):null,source:"kyoteibiyori_daily",source_url:url,source_payload:{cells}});
    });
    if(!rows.length){empty.push({date,reason:"中間整備情報の掲載なし"});continue;}
    let count=0;
    for(const row of rows){
     const result=await sql`insert into public.motor_maintenance_source_events(venue_code,venue_name,motor_number,maintenance_date,maintenance_type,maintenance_detail,racer_name,racer_registration_no,race_no,lane,source,source_url,source_payload,updated_at)
      values(${row.venue_code},${row.venue_name},${row.motor_number},${row.maintenance_date},${row.maintenance_type},${row.maintenance_detail},${row.racer_name},${row.racer_registration_no},${row.race_no},${row.lane},${row.source},${row.source_url},${sql.json(row.source_payload)},now())
      on conflict(venue_code,motor_number,maintenance_date,maintenance_detail,(coalesce(racer_registration_no,'')))
      do update set venue_name=excluded.venue_name,racer_name=coalesce(excluded.racer_name,motor_maintenance_source_events.racer_name),race_no=coalesce(excluded.race_no,motor_maintenance_source_events.race_no),lane=coalesce(excluded.lane,motor_maintenance_source_events.lane),source_url=excluded.source_url,source_payload=excluded.source_payload,updated_at=now()
      returning id`;
     if(result.length)count++;
    }
    saved.push({date,source_rows:rows.length,upserted:count,url});
   }catch(e){errors.push({date,error:String(e)});}
  }
  return reply({ok:errors.length===0,from,to,days,saved,empty,errors});
 }catch(e){return reply({ok:false,error:String(e)},500)}
 finally{await sql.end({timeout:5})}
});