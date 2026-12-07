import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const norm=(v:string)=>v.normalize("NFKC").toLowerCase().replace(/[\s　_\-・]/g,"");
function flatten(value:any,prefix="",out:Record<string,any>={}) {
  if(!value||typeof value!=="object") return out;
  for(const [k,v] of Object.entries(value)) {
    const key=norm(k);
    if(v!==null && typeof v==="object" && !Array.isArray(v)) flatten(v,prefix?prefix+"."+key:key,out);
    else { out[key]=v; out[prefix?prefix+"."+key:key]=v; }
  }
  return out;
}
function pick(flat:Record<string,any>,keys:string[]) {
  for(const key of keys) {
    const v=flat[norm(key)];
    if(v!==undefined&&v!==null&&String(v).trim()!=="") return v;
  }
  return null;
}
function text(v:any){return v===null?null:String(v).trim()||null}
function numeric(v:any,min:number,max:number){if(v===null)return null;const n=Number(String(v).replace(/[^0-9.\-]/g,""));return Number.isFinite(n)&&n>=min&&n<=max?n:null}
function dateValue(v:any){
 if(v===null)return null;const s=String(v).trim().replace(/[/.]/g,"-");
 let m=s.match(/^(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?$/);
 if(!m&&/^\d{8}$/.test(s))m=[s,s.slice(0,4),s.slice(4,6),s.slice(6,8)] as any;
 if(!m)return null;const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]);
 const iso=y+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0");
 const dt=new Date(iso+"T00:00:00Z");return Number.isNaN(dt.getTime())||dt.toISOString().slice(0,10)!==iso?null:iso;
}
Deno.serve(async(req:Request)=>{
 const json=(v:any,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  if(req.method!=="POST")return json({error:"POST only"},405);
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token||token===authHeader)return json({error:"ログインが必要です"},401);
  const url=Deno.env.get("SUPABASE_URL")??"";
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"";
  const authClient=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await authClient.auth.getUser(token);
  if(authError||!auth.user)return json({error:"認証を確認できません"},401);
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!serviceKey)return json({error:"サーバー設定エラー：データベース接続キーがありません"},500);
  // Server-side only. All table operations remain scoped to the verified user ID.
  const supabase=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json().catch(()=>({}));
  const offset=Number(body?.offset??0),batchSize=Number(body?.batch_size??6);
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(batchSize)||batchSize<1||batchSize>6)return json({error:"offset / batch_size が不正です（batch_sizeは1〜6）"},400);
  const skipChecked=body?.skip_checked===true;
  const [{data:all,error:masterError},{count:total,error:countError},{count:checked,error:checkedError}]=await Promise.all([
   supabase.from("racer_master").select("racer_registration_no,profile_checked_at").eq("user_id",auth.user.id).order("racer_registration_no").range(offset,offset+batchSize-1),
   supabase.from("racer_master").select("*",{count:"exact",head:true}).eq("user_id",auth.user.id),
   supabase.from("racer_master").select("*",{count:"exact",head:true}).eq("user_id",auth.user.id).not("profile_checked_at","is",null)
  ]);
  if(masterError||countError||checkedError)return json({error:"選手一覧・進捗を取得できません: "+(masterError?.message||countError?.message||checkedError?.message)},500);
  const racers=all??[],results:any[]=[];
  for(const row of racers){
   const reg=String(row.racer_registration_no??"").replace(/\D/g,"");
   if(skipChecked&&row.profile_checked_at){results.push({registration_no:reg,status:"already_checked"});continue;}
   if(!/^\d{4}$/.test(reg)){results.push({registration_no:reg,status:"invalid_registration"});continue;}
   try{
    const response=await fetch("https://boatrace-db.jp/api/racer/"+reg+"/",{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
    if(!response.ok){results.push({registration_no:reg,status:"source_error",http_status:response.status});continue;}
    const raw=await response.json();
    if(!raw||typeof raw!=="object"||Array.isArray(raw)){results.push({registration_no:reg,status:"unexpected_format"});continue;}
    const flat=flatten(raw);
    const name=text(pick(flat,["racer.name","name","選手名"]));
    const grade=text(pick(flat,["racer.cls","racer_class","class","grade","級別"]));
    const branch=text(pick(flat,["racer.branch","branch","branch_name","支部","所属支部"]));
    const term=numeric(pick(flat,["racer.training_term","racer.trainingterm","registration_term","term","期","養成期","登録期"]),1,200);
    const hometown=text(pick(flat,["racer.birthplace","hometown","birthplace","birth_place","出身地"]));
    const birth=dateValue(pick(flat,["racer.birth","birth_date","birthday","date_of_birth","生年月日"]));
    const sexValue=pick(flat,["racer.sex","gender","sex","性別"]);
    const gender=sexValue===1||sexValue==="1"?"男":sexValue===2||sexValue==="2"?"女":text(sexValue);
    const height=numeric(pick(flat,["racer.height","height_cm","height","身長"]),100,250);
    const weight=numeric(pick(flat,["racer.weight","weight_kg","weight","体重"]),30,150);
    const blood=text(pick(flat,["racer.blood","blood_type","blood","血液型"]));
    const update:any={profile_data:raw,profile_source:"艇愛ボートレースDB racer JSON API",profile_checked_at:new Date().toISOString(),updated_at:new Date().toISOString()};
    if(name)update.racer_name=name;if(grade)update.racer_class=grade;if(branch)update.branch=branch;
    if(term!==null)update.registration_term=term;if(hometown)update.hometown=hometown;if(birth)update.birth_date=birth;
    if(gender)update.gender=gender;if(height!==null)update.height_cm=height;if(weight!==null)update.weight_kg=weight;if(blood)update.blood_type=blood;
    const {error:saveError}=await supabase.from("racer_master").update(update).eq("user_id",auth.user.id).eq("racer_registration_no",reg);
    if(saveError){results.push({registration_no:reg,status:"save_error",message:saveError.message});continue;}
    results.push({registration_no:reg,status:"saved",fields:{name:!!name,class:!!grade,branch:!!branch,registration_term:term!==null,hometown:!!hometown,birth_date:!!birth,gender:!!gender,height_cm:height!==null,weight_kg:weight!==null,blood_type:!!blood},source_keys:Object.keys(flat)});
   }catch(e){results.push({registration_no:reg,status:"fetch_error",message:e instanceof Error?e.message:"取得失敗"});}
  }
  return json({success:true,offset,total:total??0,checked:checked??0,processed:racers.length,next_offset:racers.length===batchSize?offset+racers.length:null,done:racers.length<batchSize,results});
 }catch(e){return json({error:e instanceof Error?e.message:"処理エラー"},500)}
});