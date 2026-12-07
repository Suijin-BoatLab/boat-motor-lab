import postgres from "npm:postgres@3.4.5";
import * as cheerio from "npm:cheerio@1.0.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-token","Access-Control-Allow-Methods":"POST, OPTIONS"};
type Source={name:string,url:string};
const sources:Record<number,Source>={
  3:{name:"江戸川",url:"https://www.boatrace-edogawa.com/modules/kouryaku/tokutenritsu.php"},
  5:{name:"多摩川",url:"https://www.boatrace-tamagawa.com/modules/raceinfo/?page=index_tokutenrank"},
  6:{name:"浜名湖",url:"https://www.boatrace-hamanako.jp/modules/raceinfo/?page=index_tokutenrank"},
  8:{name:"常滑",url:"https://www.boatrace-tokoname.jp/sp/index.php?page=raceinfo-tokutenrank"},
  9:{name:"津",url:"https://www.boatrace-tsu.com/modules/raceinfo/?page=index_tokutenrank"},
  10:{name:"三国",url:"https://www.boatrace-mikuni.jp/modules/raceinfo/?page=index_tokutenrank"},
  11:{name:"びわこ",url:"https://www.boatrace-biwako.jp/modules/raceinfo/?page=index_tokutenrank"},
  13:{name:"尼崎",url:"https://www.boatrace-amagasaki.jp/modules/raceinfo/?page=index_tokutenrank"},
  14:{name:"鳴門",url:"https://www.n14.jp/modules/raceinfo/?page=index_tokutenrank"},
  15:{name:"丸亀",url:"https://www.marugameboat.jp/asp/htmlmade/marugame/rank/rank.htm"},
  16:{name:"児島",url:"https://www.kojimaboat.jp/asp/htmlmade/kojima/rank/rank.htm"},
  18:{name:"徳山",url:"https://www.boatrace-tokuyama.jp/modules/raceinfo/?page=index_tokutenrank"},
  19:{name:"下関",url:"https://www.boatrace-shimonoseki.jp/modules/raceinfo/?page=index_tokutenrank"},
  20:{name:"若松",url:"https://www.wmb.jp/modules/raceinfo/?page=index_tokutenrank"},
  23:{name:"唐津",url:"https://www.boatrace-karatsu.jp/modules/raceinfo/?page=index_tokutenrank"},
  24:{name:"大村",url:"https://omurakyotei.jp/rank/point.php"}
};
const jstDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const norm=(s:string)=>s.replace(/[\s　\r\n]+/g,"").replace(/[：:]/g,"").trim();
const num=(s:string|undefined)=>{if(!s)return null;const m=s.replace(/,/g,"").match(/-?\d+(?:\.\d+)?/);return m?Number(m[0]):null;};
const exact=(headers:string[],label:string)=>headers.findIndex(x=>x===label);
function parsePage(html:string,src:Source,venue:number){
 const $=cheerio.load(html),body=$("body").text().replace(/[\s　]+/g," ").trim();
 const updated=(body.match(/(?:更新日\s*[：:]?\s*)?20\d{2}[年/.-]\d{1,2}[月/.-]\d{1,2}日?(?:\s*現在)?/)||[])[0]??null;
 const dayText=body.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0));
 const eventDay=(dayText.match(/(?:初\s*日|[0-9]+\s*日目)/)||[])[0]?.replace(/\s/g,"")??null;
 const headings=$("h1,h2,h3").toArray().map(el=>$(el).text().replace(/[\s　]+/g," ").trim()).filter(Boolean);
 const seriesName=headings.find(x=>/(杯|カップ|競走|選手権|シリーズ|記念|賞)/.test(x)&&x!=="得点率ランキング")??(body.match(/第[０-９0-9一二三四五六七八九十百〇]{1,12}.{1,24}(?:杯|カップ|賞|競走|選手権|シリーズ)/)?.[0]??null);
 let parsed:any[]=[];
 let diagnostic:any=null;
 $("table").each((_,table)=>{
   const rows=$(table).find("tr").toArray().map(tr=>$(tr).find("th,td").toArray().map(td=>$(td).text().replace(/[\s　]+/g," ").trim())).filter(r=>r.length);
   const headerIndex=rows.findIndex(r=>r.some(c=>norm(c)==="得点率")&&r.some(c=>/登録番号|登番/.test(norm(c))));
   if(headerIndex<0)return;
   const h=rows[headerIndex].map(norm);
   const idx=(patterns:string[])=>h.findIndex(x=>patterns.some(p=>x.includes(p)));
   const rankI=idx(["順位"]),regI=idx(["登録番号","登番"]),nameI=idx(["選手名","選手"]),classI=idx(["級別"]),branchI=idx(["支部"]),scoreI=exact(h,"得点率"),pointsI=exact(h,"得点"),deductI=exact(h,"減点"),startsI=idx(["出走回数"]),resultsI=idx(["節間成績","日別成績"]),notesI=idx(["備考"]);
   const data=rows.slice(headerIndex+1).filter(r=>r.some(c=>/\b\d{4}\b/.test(c)));
   diagnostic={headers:rows[headerIndex],candidateRows:data.length,sample:data.slice(0,2)};
   for(const r of data){
     const regCell=r[regI>=0?regI:0]??"";
     const regMatch=(regCell.match(/\b\d{4}\b/)||r.join(" ").match(/\b\d{4}\b/)||[])[0];
     if(!regMatch)continue;
     const reg=regMatch;
     const combined=regCell;
     let name=nameI>=0?r[nameI]??"":combined.replace(reg,"").trim();
     let branch=branchI>=0&&branchI!==regI?r[branchI]||null:null;
     if(nameI===regI||nameI<0){
       const rest=combined.replace(reg,"").trim();
       const parts=rest.split(/\s+/).filter(Boolean);
       const knownBranches=["北海道","青森","岩手","宮城","秋田","山形","福島","茨城","栃木","群馬","埼玉","千葉","東京","神奈川","新潟","富山","石川","福井","山梨","長野","岐阜","静岡","愛知","三重","滋賀","京都","大阪","兵庫","奈良","和歌山","鳥取","島根","岡山","広島","山口","徳島","香川","愛媛","高知","福岡","佐賀","長崎","熊本","大分","宮崎","鹿児島","沖縄"];
       if(parts.length>1&&knownBranches.includes(parts[parts.length-1])){branch=parts.pop()??null;}
       name=parts.join(" ")||rest;
     }
     const score=num(r[scoreI]??"");
     if(score===null||score<0||score>20)continue;
     let total=pointsI>=0?num(r[pointsI]):null;
     let deduction=deductI>=0?num(r[deductI]):null;
     let seriesResults=resultsI>=0?r[resultsI]||null:null;
     let notes=notesI>=0?r[notesI]||null:null;
     if(venue===24&&h.some(x=>x==="得減点")){
       total=num(r[7]);
       deduction=num(r[6]);
       seriesResults=r.slice(8,13).filter(Boolean).join(" / ")||null;
       notes=r[13]||null;
     }
     parsed.push({rank:rankI>=0?num(r[rankI]):null,racer_registration_no:reg,racer_name:name||null,racer_class:classI>=0?r[classI]||null:null,racer_branch:branch,score_rate:score,total_points:total,deduction_points:deduction,starts_count:startsI>=0?num(r[startsI]):null,series_results:seriesResults,notes,source_row:r});
   }
 });
 return {parsed,updated,eventDay,seriesName,diagnostic,hasNextWait:/次節開催まで|情報を提供しておりません|更新までしばらくお待ちください/.test(body)};
}
async function collect(sql:ReturnType<typeof postgres>,venue:number){
 const src=sources[venue];if(!src)return{venue_code:venue,status:"unsupported"};
 const response=await fetch(src.url,{headers:{"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,application/xhtml+xml"},signal:AbortSignal.timeout(20000)});
 if(!response.ok)return{venue_code:venue,venue_name:src.name,status:"http_error",http_status:response.status};
 const html=await response.text(),result=parsePage(html,src,venue);
 if(result.parsed.length<6)return{venue_code:venue,venue_name:src.name,status:result.hasNextWait?"not_published":"no_valid_rows",row_count:result.parsed.length,table:result.diagnostic};
 const date=jstDate();
 const dateMatch=result.updated?.match(/(20\d{2})[年/.-](\d{1,2})[月/.-](\d{1,2})/);
 if(dateMatch){
  const sourceDate=dateMatch[1]+"-"+String(dateMatch[2]).padStart(2,"0")+"-"+String(dateMatch[3]).padStart(2,"0");
  const sourceDay=Date.parse(sourceDate+"T00:00:00Z"),raceDay=Date.parse(date+"T00:00:00Z");
  if(Number.isFinite(sourceDay)&&sourceDay<raceDay-2*86400000){
   return{venue_code:venue,venue_name:src.name,status:"stale_source_no_write",row_count:result.parsed.length,source_updated_label:result.updated,source_url:src.url,note:"公式ページの更新日が開催日より2日以上古いため保存を見送りました"};
  }
 }

 for(const row of result.parsed){
  await sql`insert into public.official_series_score_snapshots
   (race_date,venue_code,venue_name,series_name,event_day,racer_registration_no,racer_name,racer_class,racer_branch,rank,score_rate,total_points,deduction_points,starts_count,series_results,notes,source_url,source_updated_label,source_checked_at,source_row)
   values(${date}::date,${venue},${src.name},${result.seriesName},${result.eventDay},${row.racer_registration_no},${row.racer_name},${row.racer_class},${row.racer_branch},${row.rank},${row.score_rate},${row.total_points},${row.deduction_points},${row.starts_count},${row.series_results},${row.notes},${src.url},${result.updated},now(),${sql.json(row.source_row)})
   on conflict(race_date,venue_code,racer_registration_no) do update set
    series_name=excluded.series_name,event_day=excluded.event_day,racer_name=excluded.racer_name,racer_class=excluded.racer_class,racer_branch=excluded.racer_branch,rank=excluded.rank,score_rate=excluded.score_rate,total_points=excluded.total_points,deduction_points=excluded.deduction_points,starts_count=excluded.starts_count,series_results=excluded.series_results,notes=excluded.notes,source_url=excluded.source_url,source_updated_label=excluded.source_updated_label,source_checked_at=now(),source_row=excluded.source_row,updated_at=now()`;
 }
 return{venue_code:venue,venue_name:src.name,status:"saved",row_count:result.parsed.length,series_name:result.seriesName,event_day:result.eventDay,source_updated_label:result.updated,source_url:src.url,sample:result.parsed.slice(0,3)};
}
Deno.serve(async(req:Request)=>{
 const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";if(!db)return reply({error:"DB connection missing"},500);
 const sql=postgres(db,{max:1,connect_timeout:10});
 try{
  const token=req.headers.get("x-cron-token")??"";
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"Unauthorized"},401);
  const body=await req.json().catch(()=>({}));
  const venues=Array.isArray(body?.venue_codes)?body.venue_codes.map(Number):[Number(body?.venue_code??6)];
  if(!venues.length||venues.length>8||venues.some((v:number)=>!sources[v]))return reply({error:"Choose 1 to 8 supported venues",supported:Object.keys(sources).map(Number)},400);
  const results=[];for(const venue of venues){try{results.push(await collect(sql,venue));}catch(e){results.push({venue_code:venue,status:"error",message:e instanceof Error?e.message:String(e)});}}
  return reply({success:results.every((r:any)=>r.status==="saved"||r.status==="not_published"||r.status==="no_valid_rows"),date:jstDate(),results});
 }catch(e){console.error(e);return reply({error:e instanceof Error?e.message:String(e)},500);}
 finally{await sql.end({timeout:5});}
});