import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST only"},405);
 const authHeader=req.headers.get("Authorization")??"";
 const token=authHeader.replace(/^Bearer\s+/i,"");
 if(!token||token===authHeader)return json({error:"ログインが必要です"},401);
 try{
  const supabase=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",{global:{headers:{Authorization:authHeader}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await supabase.auth.getUser(token);
  if(authError||!auth.user)return json({error:"認証を確認できません"},401);
  const body=await req.json();
  const fromDate=String(body?.from_date??"");
  const toDate=String(body?.to_date??"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)||!/^\d{4}-\d{2}-\d{2}$/.test(toDate))return json({error:"開始日と終了日をYYYY-MM-DDで指定してください"},400);
  const start=new Date(fromDate+"T00:00:00Z"),end=new Date(toDate+"T00:00:00Z");
  const days=Math.round((end.getTime()-start.getTime())/86400000);
  if(!Number.isFinite(days)||days<0||days>13)return json({error:"検証期間は1〜14日間で指定してください"},400);
  const {data,error}=await supabase.rpc("run_race_prediction_backtest",{p_from_date:fromDate,p_to_date:toDate});
  if(error)return json({error:"バックテスト計算に失敗しました",detail:error.message},500);
  return json({success:true,...data});
 }catch(error){
  return json({error:"バックテスト処理中にエラーが発生しました",detail:error instanceof Error?error.message:String(error)},500);
 }
});