import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_USER_ID = "bb5f9c11-7dda-4419-bb32-ef6d92e20d10";
const names: Record<string,string> = {
  "1":"桐生","2":"戸田","3":"江戸川","4":"平和島","5":"多摩川","6":"浜名湖",
  "7":"蒲郡","8":"常滑","9":"津","10":"三国","11":"びわこ","12":"住之江",
  "13":"尼崎","14":"鳴門","15":"丸亀","16":"児島","17":"宮島","18":"徳山",
  "19":"下関","20":"若松","21":"芦屋","22":"福岡","23":"唐津","24":"大村"
};
const cors = {
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"apikey, x-cron-token, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS"
};
const reply = (body: unknown, status=200) => new Response(JSON.stringify(body), {
  status, headers:{...cors,"Content-Type":"application/json"}
});

function todayJST() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone:"Asia/Tokyo", year:"numeric", month:"2-digit", day:"2-digit"
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return reply({success:false,error:"POST only"},405);
  try {
    const projectUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
    const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const serviceKey = secretKeysRaw ? (JSON.parse(secretKeysRaw).default ?? "") : legacyServiceKey;
    if (!projectUrl || !serviceKey) return reply({success:false,error:"サーバー接続設定がありません"},500);

    const admin = createClient(projectUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const cronToken = req.headers.get("x-cron-token") ?? "";
    const {data:authorized,error:authError} = await admin.rpc("verify_suijin_cron_token",{p_token:cronToken});
    if (authError || authorized !== true) return reply({success:false,error:"cron認証に失敗しました"},401);

    const body = await req.json().catch(()=>({}));
    const date = typeof body?.date === "string" ? body.date : todayJST();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply({success:false,error:"日付形式が不正です"},400);
    const [year,month,day] = date.split("-").map(Number);
    const valid = new Date(Date.UTC(year,month-1,day));
    if (valid.getUTCFullYear()!==year || valid.getUTCMonth()!==month-1 || valid.getUTCDate()!==day)
      return reply({success:false,error:"存在しない日付です"},400);

    const compact = date.replaceAll("-","");
    const upstream = await fetch(`https://boatraceopenapi.github.io/api/v1/${year}/${compact}.json`,{
      headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)
    });
    if (upstream.status===404) return reply({success:true,date,discovered:0,inserted:0,message:"開催データはまだ公開されていません"});
    if (!upstream.ok) return reply({success:false,error:`開催情報取得失敗 HTTP ${upstream.status}`},502);
    const payload = await upstream.json();
    const stadiums = payload?.programs?.stadiums ?? {};
    const jobs:any[] = [];
    for (let venue=1; venue<=24; venue++) {
      const races = stadiums[String(venue)]?.races ?? {};
      for (const [raceNo,race] of Object.entries(races)) {
        const n = Number(raceNo);
        if (!Number.isInteger(n) || n<1 || n>12) continue;
        const racers = (race as any)?.racers ?? {};
        if ([1,2,3,4,5,6].some(lane=>!racers[String(lane)])) continue;
        jobs.push({user_id:PROJECT_USER_ID,race_date:date,venue_code:venue,venue_name:names[String(venue)],race_no:n,status:"queued"});
      }
    }
    if (!jobs.length) return reply({success:true,date,discovered:0,inserted:0,message:"対象レースがありません"});
    const {data,error} = await admin.from("auto_prediction_jobs")
      .upsert(jobs,{onConflict:"user_id,race_date,venue_code,race_no",ignoreDuplicates:true})
      .select("id");
    if (error) return reply({success:false,error:"予想キュー登録失敗",detail:error.message},500);
    const {count,countError} = await admin.from("auto_prediction_jobs")
      .select("id",{count:"exact",head:true}).eq("user_id",PROJECT_USER_ID).eq("race_date",date);
    if (countError) return reply({success:false,error:"登録件数の確認失敗",detail:countError.message},500);
    return reply({success:true,date,discovered:jobs.length,inserted:data?.length??0,total_for_date:count??null,
      note:"これは予想キュー登録までです。予想計算・穴検証・パターン検証は別ワーカー接続後に実行します。"});
  } catch (e) {
    console.error("suijin daily enqueue failed",e);
    return reply({success:false,error:e instanceof Error?e.message:"処理エラー"},500);
  }
});