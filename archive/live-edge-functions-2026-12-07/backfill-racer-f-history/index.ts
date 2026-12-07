import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const venueNames: Record<string, number> = {
  "桐生":1,"戸田":2,"江戸川":3,"平和島":4,"多摩川":5,"浜名湖":6,"蒲郡":7,"常滑":8,
  "津":9,"三国":10,"びわこ":11,"住之江":12,"尼崎":13,"鳴門":14,"丸亀":15,"児島":16,
  "宮島":17,"徳山":18,"下関":19,"若松":20,"芦屋":21,"福岡":22,"唐津":23,"大村":24
};
const norm = (s: string) => s.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[\s　_-]/g, "");
function parseCsv(input: string): string[][] {
  const out: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i=0; i<input.length; i++) {
    const c=input[i];
    if (quoted) {
      if (c === '"' && input[i+1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted=false; else cell += c;
    } else if (c === '"') quoted=true;
    else if (c === ",") { row.push(cell); cell=""; }
    else if (c === "\n") { row.push(cell); out.push(row); row=[]; cell=""; }
    else if (c !== "\r") cell += c;
  }
  row.push(cell); if (row.some(x=>x.trim())) out.push(row); return out;
}
const aliases: Record<string,string[]> = {
  date:["race_date","date","開催日","日付","レース日","年月日","開催年月日"],
  venue:["venue_code","venue","stadium","stadium_name","stadium_code","venue_name","競艇場","場","場名","場コード","競艇場コード","レース場コード","レース場"],
  race:["race_no","race_number","r","race","レース番号","レース回","レースR","レース"],
  lane:["lane","boat","boat_no","boat_number","艇番","艇","枠番","枠"],
  name:["racer_name","name","選手名"],
  course:["actual_course","course","進入","進入コース","コース"],
  rank:["finish_rank","rank","着順","着"],
  st:["actual_st","start_timing","st","本番ST","スタートタイミング"],
  method:["decision_method","kimarite","kimari","決まり手","決り手","決まり手名"],
};
function pick(o: Record<string,string>, key: string) {
  for (const a of aliases[key] || []) { const v=o[norm(a)]; if (v !== undefined && v.trim() !== "") return v.trim(); }
  return "";
}
function dateNorm(s: string) { const v=s.trim().replace(/[/.]/g,"-"); if (/^\d{8}$/.test(v)) return v.slice(0,4)+"-"+v.slice(4,6)+"-"+v.slice(6,8); return v; }
function validDate(s: string) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s+"T00:00:00Z")) && new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s; }
function int(s: string,min: number,max: number) { const n=Number(String(s).replace(/R$/i,"")); return Number.isInteger(n)&&n>=min&&n<=max?n:null; }
function plusDays(s: string, days: number) { const d=new Date(s+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); }

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json"}});
  try {
    if (req.method !== "POST") return json({error:"POST only"},405);
    const ah=req.headers.get("Authorization")??"", token=ah.replace(/^Bearer\s+/i,"");
    if (!token || token===ah) return json({error:"ログインが必要です"},401);
    const supabase=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",{global:{headers:{Authorization:ah}},auth:{persistSession:false}});
    const {data:auth,error:authError}=await supabase.auth.getUser(token);
    if (authError || !auth.user) return json({error:"認証を確認できません"},401);

    const body=await req.json().catch(()=>({}));
    const today=new Date().toISOString().slice(0,10);
    const to=dateNorm(String(body?.to_date??today));
    const from=dateNorm(String(body?.from_date??plusDays(to,-179)));
    const offset=Number(body?.offset??0), batchSize=Number(body?.batch_size??6);
    if (!validDate(from)||!validDate(to)||from>to) return json({error:"期間を正しく指定してください"},400);
    const span=Math.round((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000)+1;
    if (span>180) return json({error:"一度に取得できる期間は最大180日です"},400);
    if (!Number.isInteger(offset)||offset<0||!Number.isInteger(batchSize)||batchSize<1||batchSize>6) return json({error:"offset / batch_size が不正です"},400);

    const allRegs=new Set<string>();
    for (let start=0; start<10000; start+=1000) {
      const {data,error}=await supabase.from("racer_master").select("racer_registration_no").eq("user_id",auth.user.id).order("racer_registration_no").range(start,start+999);
      if (error) return json({error:"選手マスターの取得に失敗しました: "+error.message},500);
      for (const row of data??[]) { const reg=String(row.racer_registration_no??"").replace(/\\D/g,""); if (/^\\d{4}$/.test(reg)) allRegs.add(reg); }
      if (!data || data.length<1000) break;
    }
    const regs=[...allRegs].sort().slice(offset,offset+batchSize);
    if (!regs.length) return json({success:true,processed:0,total_racers:allRegs.size,next_offset:null,done:true,message:"全選手の履歴取得が完了しています。"});
    const rows:any[]=[]; const diagnostics:any[]=[]; let sourceRows=0;
    await Promise.all(regs.map(async (reg) => {
      let response:Response|null=null, lastError="取得失敗";
      for (let attempt=1;attempt<=3;attempt++) {
        try {
          response=await fetch("https://boatrace-db.jp/api/racer/"+reg+"/results/",{headers:{Accept:"text/csv"},signal:AbortSignal.timeout(25000)});
          if (response.ok) break;
          lastError="HTTP "+response.status;
          if (response.status<500 && response.status!==429) break;
        } catch(e) { lastError=e instanceof Error?e.message:"取得失敗"; }
        if (attempt<3) await new Promise(resolve=>setTimeout(resolve,1000*attempt));
      }
      if (!response?.ok) { diagnostics.push({registration_no:reg,status:"source_error",message:lastError}); return; }
      const matrix=parseCsv(await response.text());
      if (matrix.length<2) { diagnostics.push({registration_no:reg,status:"empty"}); return; }
      const headers=matrix[0].map(norm), parsed=matrix.slice(1).filter(r=>r.some(v=>v.trim()));
      sourceRows+=parsed.length;
      const has=(key:string)=>aliases[key].some(a=>headers.includes(norm(a)));
      if (!has("date")||!has("venue")||!has("race")||!has("lane")) {
        diagnostics.push({registration_no:reg,status:"schema_mismatch",headers:matrix[0]}); return;
      }
      let matched=0, fCount=0;
      for (const values of parsed) {
        const obj:Record<string,string>={}; headers.forEach((h,i)=>obj[h]=values[i]??"");
        const date=dateNorm(pick(obj,"date")); if (!validDate(date)||date<from||date>to) continue;
        const venueRaw=pick(obj,"venue"), venueCode=int(venueRaw,1,24)??venueNames[venueRaw]??null;
        const race=int(pick(obj,"race"),1,12), lane=int(pick(obj,"lane"),1,6);
        if (!venueCode||!race||!lane) continue;
        const stRaw=pick(obj,"st"), stNum=Number(stRaw);
        const isF=/^F/i.test(stRaw)||(stRaw!==""&&Number.isFinite(stNum)&&stNum<0);
        const st=stRaw!==""&&!isF&&Number.isFinite(stNum)?stNum:null;
        const rank=int(pick(obj,"rank"),1,6), course=int(pick(obj,"course"),1,6);
        const name=pick(obj,"name"), method=pick(obj,"method");
        rows.push({
          user_id:auth.user.id,race_date:date,venue_code:venueCode,
          venue_name:venueRaw&&!/^\d+$/.test(venueRaw)?venueRaw:Object.keys(venueNames).find(k=>venueNames[k]===venueCode)??String(venueCode),
          race_no:race,lane,racer_name:name||null,racer_registration_no:reg,
          actual_course:course,finish_rank:rank,actual_st:st,actual_st_raw:stRaw||null,actual_st_is_f:isF,
          decision_method:rank===1?(method||null):null,source_name:"boatrace-db.jp-api-backfill",
          source_data:{source:"艇愛ボートレースDB racer results API",backfill:true},
          imported_at:new Date().toISOString(),created_at:new Date().toISOString(),updated_at:new Date().toISOString()
        });
        matched++; if (isF) fCount++;
      }
      diagnostics.push({registration_no:reg,status:"ok",source_rows:parsed.length,matched_rows:matched,f_rows:fCount});
    }));
    let saved=0;
    for (let i=0;i<rows.length;i+=300) {
      const batch=rows.slice(i,i+300);
      const {error}=await supabase.from("historical_racer_entries").upsert(batch,{onConflict:"user_id,race_date,venue_code,race_no,lane"});
      if (error) return json({error:"履歴保存に失敗しました: "+error.message,saved_before_error:saved,diagnostics},500);
      saved+=batch.length;
    }
    const nextOffset=offset+regs.length;
    return json({success:true,offset,processed:regs.length,total_racers:allRegs.size,next_offset:nextOffset<allRegs.size?nextOffset:null,done:nextOffset>=allRegs.size,saved,source_rows:sourceRows,diagnostics,period:{from,to},message:"取得した履歴を保存しました。F事故はデータベース側で自動連携されます。"});
  } catch (e) { return json({error:e instanceof Error?e.message:"処理エラー"},500); }
});