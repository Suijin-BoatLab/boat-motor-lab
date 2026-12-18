Deno.serve(async(req: Request)=>{
 const out=(x:unknown,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
 if(req.method!=='POST')return out({error:'method'},405);
 const token=req.headers.get('x-common-read-token');
 if(!token||!(/^[a-f0-9]{64}$/.test(token)))return out({error:'unauthorized'},401);
 let b;try{b=await req.json()}catch{return out({error:'input'},400)}
 if(!b||Object.keys(b).join(',')!=='category'||b.category!=='shobushi_push')return out({error:'input'},400);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(url!=='https://czvszhezzeksfftlorbz.supabase.co'||!key)return out({error:'configuration'},503);
 try{
 const r=await fetch(url+'/rest/v1/rpc/suijin_shobushi_push_provider_v1',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_token:token}),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)return out({error:'upstream'},r.status===401||r.status===403?403:502);
 const rows=await r.json();
 if(!rows||!Array.isArray(rows.races)||typeof rows.server_at!=='string')return out({error:'upstream'},502);
 return out({rows});
 }catch{return out({error:'upstream'},502)}
});