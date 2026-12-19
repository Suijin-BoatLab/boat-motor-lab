import webpush from "npm:web-push@3.6.7";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
if(Deno.env.get('SUPABASE_URL')!=='https://lampwxgrkrxjszmeodls.supabase.co')throw Error('production only');
const app="https://suijin-boatlab.github.io/boat-motor-lab/?room=raceSearch";
Deno.serve(async req=>{
 if(req.method!=="POST")return new Response("method",{status:405});
 const token=req.headers.get("x-push-token");
 if(!token||!(/^[a-f0-9]{64}$/.test(token)))return new Response("denied",{status:403});
 try {
 const {data,error}=await db.rpc("suijin_rsearch_worker_v1",{p_token:token});
 if(error||!data)return new Response("denied",{status:403});
 let accepted=0,failed=0;
 for(const j of data.jobs||[]){
  const {data:permit,error:permitError}=await db.rpc("suijin_rsearch_worker_v1",{p_token:token,p_id:j.id});
  if(permitError||!permit?.allowed)continue;
  const expiresAt=permit.expires_at;
  let status=0;
  try{
   const u=new URL(j.endpoint);
   const apple=/(^|\.)push\.apple\.com$/.test(u.hostname);
   const fcm=u.hostname==="fcm.googleapis.com"&&/^\/fcm\/send\/[A-Za-z0-9_:-]+$/.test(u.pathname)&&!u.search&&/^https:\/\/fcm\.googleapis\.com\/fcm\/send\/[A-Za-z0-9_:-]+$/.test(j.endpoint);
   if(u.protocol!=="https:"||!(apple||fcm)||u.username||u.password||u.port||u.hash)throw Error("invalid endpoint");
   const ttl=Math.min(120,Math.floor((Date.parse(expiresAt)-Date.now())/1000));
   if(ttl<=0)throw Error("expired");
   const msg=JSON.stringify({title:j.title,body:j.body,tag:j.tag,url:app,expires_at:expiresAt});
   const res=await webpush.sendNotification({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth}},msg,{TTL:ttl,urgency:"high",timeout:5000,vapidDetails:{subject:"https://suijin-boatlab.github.io/boat-motor-lab/",publicKey:data.public_key,privateKey:data.private_key}});
   status=res.statusCode;
  }catch(e){status=Number((e as {statusCode?:number}).statusCode)||0;}
  if(status>=200&&status<300)accepted++;else failed++;
  await db.rpc("suijin_rsearch_worker_v1",{p_token:token,p_id:j.id,p_status:status});
 }
 return Response.json({accepted,failed});
 }catch{return new Response("worker error",{status:500});}
});