import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const names:Record<string,string>={"1":"桐生","2":"戸田","3":"江戸川","4":"平和島","5":"多摩川","6":"浜名湖","7":"蒲郡","8":"常滑","9":"津","10":"三国","11":"びわこ","12":"住之江","13":"尼崎","14":"鳴門","15":"丸亀","16":"児島","17":"宮島","18":"徳山","19":"下関","20":"若松","21":"芦屋","22":"福岡","23":"唐津","24":"大村"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Connection":"keep-alive"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({success:false,error:"POST only"},405);
 try{
  const authHeader=req.headers.get("Authorization")??"";
  const token=authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if(!token)return reply({success:false,error:"ログインが必要です"},401);
  const urlEnv=Deno.env.get("SUPABASE_URL")??"";
  const key=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"";
  if(!urlEnv||!key)return reply({success:false,error:"Supabase接続設定がありません"},500);
  const supabase=createClient(urlEnv,key,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await supabase.auth.getUser(token);
  if(authError||!auth.user)return reply({success:false,error:"認証を確認できません",detail:authError?.message??null},401);
  const body=await req.json().catch(()=>null);
  const date=String(body?.date??"");
  const digits=date.split("");
  const validDate=date.length===10&&date[4]==="-"&&date[7]==="-"&&digits.every((c,i)=>i===4||i===7||(c>="0"&&c<="9"));
  if(!validDate)return reply({success:false,error:"日付をYYYY-MM-DDで指定してください"},400);
  const [year,month,day]=date.split("-").map(Number);
  const check=new Date(Date.UTC(year,month-1,day));
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return reply({success:false,error:"存在しない日付です"},400);
  const compact=date.replaceAll("-","");
  const upstream=await fetch(`https://boatraceopenapi.github.io/api/v1/${year}/${compact}.json`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)});
  if(upstream.status===404)return reply({success:false,error:"指定日の開催データはまだ公開されていません"},404);
  if(!upstream.ok)return reply({success:false,error:"開催情報取得失敗 HTTP "+upstream.status},502);
  const payload=await upstream.json();
  const stadiums=payload?.programs?.stadiums??{};
  const jobs:any[]=[];
  for(let venue=1;venue<=24;venue++){
   const races=stadiums[String(venue)]?.races??{};
   for(const [raceNo,race] of Object.entries(races)){
    const n=Number(raceNo);
    if(!Number.isInteger(n)||n<1||n>12)continue;
    const racers=(race as any)?.racers??{};
    if([1,2,3,4,5,6].some(lane=>!racers[String(lane)]))continue;
    jobs.push({user_id:auth.user.id,race_date:date,venue_code:venue,venue_name:names[String(venue)],race_no:n,status:"queued"});
   }
  }
  if(!jobs.length)return reply({success:true,date,discovered:0,inserted:0,total_queued:0,message:"開催中の出走表が見つかりませんでした。"});
  const {data,error}=await supabase.from("auto_prediction_jobs").upsert(jobs,{onConflict:"user_id,race_date,venue_code,race_no",ignoreDuplicates:true}).select("id");
  if(error){console.error("auto_prediction_jobs upsert failed",error);return reply({success:false,error:"自動予想キューへの登録に失敗しました",detail:error.message,code:error.code},500);}
  const {count:total,error:countError}=await supabase.from("auto_prediction_jobs").select("id",{count:"exact",head:true}).eq("user_id",auth.user.id).eq("race_date",date);
  if(countError){console.error("auto_prediction_jobs count failed",countError);return reply({success:false,error:"登録状況の確認に失敗しました",detail:countError.message,code:countError.code},500);}
  return reply({success:true,date,discovered:jobs.length,inserted:data?.length??0,total_queued:total??jobs.length,message:"対象レースを自動予想キューに登録しました。"});
 }catch(error){
  console.error("enqueue-auto-predictions unhandled error",error);
  return reply({success:false,error:error instanceof Error?error.message:"処理エラー"},500);
 }
});