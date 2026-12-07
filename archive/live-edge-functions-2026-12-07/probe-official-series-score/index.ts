import postgres from "npm:postgres@3.4.5";
import * as cheerio from "npm:cheerio@1.0.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-token","Access-Control-Allow-Methods":"POST, OPTIONS"};
const sources:Record<number,{name:string,url:string,mode:string}> = {
  4:{name:"平和島",url:"https://www.heiwajima.gr.jp/asp/htmlmade/heiwajima/rank/rank.htm",mode:"html"},
  5:{name:"多摩川",url:"https://www.boatrace-tamagawa.com/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  8:{name:"常滑",url:"https://www.boatrace-tokoname.jp/sp/index.php?page=raceinfo-tokutenrank",mode:"html"},
  6:{name:"浜名湖",url:"https://www.boatrace-hamanako.jp/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  9:{name:"津",url:"https://www.boatrace-tsu.com/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  10:{name:"三国",url:"https://www.boatrace-mikuni.jp/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  11:{name:"びわこ",url:"https://www.boatrace-biwako.jp/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  14:{name:"鳴門",url:"https://www.n14.jp/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  15:{name:"丸亀",url:"https://www.marugameboat.jp/asp/htmlmade/marugame/rank/rank.htm",mode:"html"},
  16:{name:"児島",url:"https://www.kojimaboat.jp/asp/htmlmade/kojima/rank/rank.htm",mode:"html"},
  17:{name:"宮島",url:"https://www.boatrace-miyajima.com/yosen_point_rank.html",mode:"html"},
  21:{name:"芦屋",url:"https://www.boatrace-ashiya.com/modules/raceinfo/?page=index_tokutenrank",mode:"html"},
  22:{name:"福岡",url:"https://www.boatrace-fukuoka.com/modules/raceinfo/?page=index_tokuten",mode:"image"},
  24:{name:"大村",url:"https://omurakyotei.jp/rank/point.php",mode:"html"}
};
const norm=(s:string)=>s.replace(/[\s　\r\n]+/g,"").replace(/[：:]/g,"").trim();
function inspect(html:string,url:string){
 const $=cheerio.load(html);
 const title=$("title").first().text().trim();
 const body=$("body").text().replace(/[\s　]+/g," ").trim();
 const tables:unknown[]=[];
 $("table").each((_,table)=>{
   const rows=$(table).find("tr").toArray().map(tr=>$(tr).find("th,td").toArray().map(td=>$(td).text().replace(/[\s　]+/g," ").trim()).filter(Boolean)).filter(r=>r.length);
   if(rows.length<2)return;
   const header=rows.slice(0,3).flat().join(" ");
   const text=norm(header);
   const score=text.includes("得点率");
   const reg=text.includes("登録番号")||text.includes("登番")||text.includes("登録");
   const name=text.includes("選手名")||text.includes("選手");
   if(score&&reg&&name){
     const candidates=rows.slice(1).filter(r=>r.some(c=>/^\d{4}$/.test(c.replace(/[^0-9]/g,""))));
     tables.push({headerRows:rows.slice(0,8),dataRows:candidates.length,sample:candidates.slice(0,6)});
   }
 });
 const day=(body.match(/(?:一般|Ｇ[123]|G[123]|SG|ＳＧ)[^ ]{0,8}(?:初日|[0-9]+日目)/)||[])[0]??null;
 const series=(body.match(/(?:##?\s*)?([^ ]{3,50}(?:杯|カップ|競走|選手権|記念|シリーズ)[^ ]{0,12})/)||[])[1]??null;
 const updated=(body.match(/更新日\s*[：:]?\s*20\d{2}[年/.-]\d{1,2}[月/.-]\d{1,2}日?/)||[])[0]??null;
 return {title,url,bodyExcerpt:body.slice(0,700),day,series,updated,tableCount:tables.length,tables,hasNextWait:/次節開催まで|情報を提供しておりません|更新までしばらくお待ちください/.test(body)};
}
Deno.serve(async(req:Request)=>{
 const reply=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST only"},405);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";
 if(!db)return reply({error:"DB connection missing"},500);
 const sql=postgres(db,{max:1,connect_timeout:10});
 try{
  const token=req.headers.get("x-cron-token")??"";
  const auth=await sql`select exists(select 1 from vault.decrypted_secrets where name='race_result_sync_cron_token' and decrypted_secret=${token}) as ok`;
  if(!auth[0]?.ok)return reply({error:"Unauthorized"},401);
  const body=await req.json().catch(()=>({}));
  const venue=Number(body?.venue_code??6);
  if(!sources[venue])return reply({error:"Unsupported venue",supported:Object.keys(sources).map(Number)},400);
  const src=sources[venue];
  const res=await fetch(src.url,{headers:{"User-Agent":"Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)","Accept":"text/html,application/xhtml+xml"},signal:AbortSignal.timeout(20000)});
  const html=await res.text();
  if(!res.ok)return reply({success:false,venue_code:venue,venue_name:src.name,http_status:res.status,url:src.url,html_excerpt:html.slice(0,300)},502);
  const result=inspect(html,src.url);
  return reply({success:true,venue_code:venue,venue_name:src.name,source_mode:src.mode,http_status:res.status,html_bytes:html.length,...result});
 }catch(e){console.error(e);return reply({error:e instanceof Error?e.message:String(e)},502);}
 finally{await sql.end({timeout:5});}
});