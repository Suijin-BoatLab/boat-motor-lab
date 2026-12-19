const PROD='https://lampwxgrkrxjszmeodls.supabase.co';
const PROD_KEY="sb_publishable_pecHHkePLOHtu8jdf1XHFw_9G45JYZ4";
const ORIGIN='https://suijin-boatlab.github.io';
Deno.serve(async(req:Request)=>{
 const cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
 const out=(x:unknown,status=200)=>Response.json(x,{status,headers:cors});
 if(req.headers.get('origin')&&req.headers.get('origin')!==ORIGIN)return out({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return out({error:'method'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth)||auth.length>8192)return out({error:'unauthorized'},401);
 let b;try{b=await req.json()}catch{return out({error:'input'},400)}
 const v=b?.p_min_odds;
 if(!b||Object.keys(b).length!==1||typeof v!=='number'||!Number.isFinite(v)||v<1||v>99999.9||Math.abs(v*10-Math.round(v*10))>1e-7)return out({error:'input'},400);
 try{
  // Production PostgREST verifies the caller's JWT and checks the real admin table.
  const check=await fetch(PROD+'/rest/v1/rpc/suijin_shobushi_prod_admin_check_v1',{method:'POST',headers:{apikey:PROD_KEY,Authorization:auth,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!check.ok)return out({error:'unauthorized'},check.status===401?401:403);
  if(await check.json()!==true)return out({error:'forbidden'},403);
  const payload=auth.slice(7).split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  const admin=JSON.parse(atob(payload+'='.repeat((4-payload.length%4)%4))).sub;
  if(typeof admin!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(admin))return out({error:'unauthorized'},401);
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(url!=='https://czvszhezzeksfftlorbz.supabase.co'||!key)return out({error:'configuration'},503);
  const r=await fetch(url+'/rest/v1/rpc/suijin_shobushi_virtual_prod_set_v1',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_min_odds:v,p_admin:admin}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)return out({error:'save failed'},502);
  const result=await r.json();
  if(Number(result?.minimum_odds)!==v||!result?.comparison_summary)return out({error:'invalid response'},502);
  return out(result);
 }catch{return out({error:'upstream'},502)}
});