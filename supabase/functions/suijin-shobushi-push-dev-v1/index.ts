import webpush from "npm:web-push@3.6.7";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const app="https://suijin-boatlab.github.io/boat-motor-lab/development/?room=shobushi";
Deno.serve(async req=>{
 if(req.method!=="POST")return new Response("method",{status:405});
 const token=req.headers.get("x-push-token");
 if(!token||!(/^[a-f0-9]{64}$/.test(token)))return new Response("denied",{status:403});
 try {
 const kp=webpush.generateVAPIDKeys();
 const {data,error}=await db.rpc("suijin_push_dev_worker_v1",{p_token:token,p_public:kp.publicKey,p_private:kp.privateKey});
 if(error||!data)return new Response("denied",{status:403});
 let accepted=0,failed=0;
 for(const j of data.jobs||[]){
  let status=0;
  try{
   const u=new URL(j.endpoint);
   if(u.protocol!=="https:"||!(/(^|\.)push\.apple\.com$/.test(u.hostname))||u.username||u.password||u.port||u.hash)throw Error("invalid endpoint");
   const ttl=Math.min(120,Math.floor((Date.parse(j.expires_at)-Date.now())/1000));
   if(ttl<=0)throw Error("expired");
   const msg=JSON.stringify({title:j.title,body:j.body,tag:j.tag,url:app,expires_at:j.expires_at});
   const res=await webpush.sendNotification({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth}},msg,{TTL:ttl,urgency:"high",timeout:5000,vapidDetails:{subject:"https://suijin-boatlab.github.io/boat-motor-lab/",publicKey:data.public_key,privateKey:data.private_key}});
   status=res.statusCode;
  }catch(e){status=Number((e as {statusCode?:number}).statusCode)||0;}
  if(status>=200&&status<300)accepted++;else failed++;
  await db.rpc("suijin_push_dev_worker_v1",{p_token:token,p_id:j.id,p_status:status});
 }
 return Response.json({accepted,failed});
 }catch{return new Response("worker error",{status:500});}
});