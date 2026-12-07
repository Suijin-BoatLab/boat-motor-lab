import postgres from "npm:postgres@3.4.5";
type Obj=Record<string,any>;
const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
function jwtSub(auth:string|null):string|null{if(!auth?.startsWith("Bearer "))return null;try{const part=auth.slice(7).split(".")[1],normalized=part.replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length/4)*4,"="))).sub??null;}catch{return null;}}
function addDays(date:string,days:number){const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
function validDate(s:string){return /^2026-\d{2}-\d{2}$/.test(s)&&Number(s.slice(5,7))>=1&&Number(s.slice(5,7))<=12&&Number(s.slice(8,10))>=1&&Number(s.slice(8,10))<=31;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});if(req.method!=="POST")return reply({error:"POST only"},405);
 const userId=jwtSub(req.headers.get("authorization"));if(!userId)return reply({error:"ログイン情報を確認できません"},401);
 const db=Deno.env.get("SUPABASE_DB_URL")??"";if(!db)return reply({error:"DB接続設定がありません"},500);
 const sql=postgres(db,{max:1,connect_timeout:10});
 try{
  const body=await req.json(),from=String(body.date_from??""),to=String(body.date_to??"");
  if(!validDate(from)||!validDate(to)||from>to||to>"2026-11-28")return reply({error:"日付範囲が不正です"},400);
  const span=(Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000+1;
  if(span>30)return reply({error:"一度に最大30日分です"},400);
  const dates=Array.from({length:span},(_,i)=>addDays(from,i));
  const results:Obj[]=new Array(span);let next=0;
  const worker=async()=>{while(true){const index=next++;if(index>=dates.length)return;const date=dates[index],compact=date.replaceAll("-",""),url=`https://boatraceopenapi.github.io/api/v1/2026/${compact}.json`;let lastError="";
   for(let attempt=1;attempt<=3;attempt++){try{const res=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});if(res.status===404){results[index]={date,status:"no_data",rows:[]};lastError="";break;}if(!res.ok)throw new Error("API HTTP "+res.status);const payload=await res.json(),rows:Obj[]=[];let missing=0;
    for(const [venueKey,stadium] of Object.entries(payload?.programs?.stadiums??{})){const venue=Number(venueKey);if(venue<1||venue>24)continue;for(const [raceKey,race] of Object.entries((stadium as Obj)?.races??{})){const raceNo=Number(raceKey),raw=(race as Obj)?.grade_number,grade=Number(raw);if(raceNo<1||raceNo>12)continue;if(raw==null||!Number.isInteger(grade)||grade<1||grade>6){missing++;continue;}rows.push({race_date:date,venue_code:venue,race_no:raceNo,grade_number:grade,race_title:(race as Obj)?.title??null,race_subtitle:(race as Obj)?.subtitle??null});}}
    results[index]={date,status:"ok",rows,missing};lastError="";break;
   }catch(e){lastError=e instanceof Error?e.message:"API取得失敗";if(attempt<3)await new Promise(r=>setTimeout(r,250*attempt));}}
   if(lastError)results[index]={date,status:"failed",error:lastError,rows:[]};
  }};
  await Promise.all(Array.from({length:Math.min(6,span)},()=>worker()));
  const failed=results.filter(x=>x.status==="failed").map(x=>({date:x.date,error:x.error}));
  const gradeRows=results.flatMap(x=>x.rows??[]);const missingDays=results.filter(x=>x.status==="no_data").length,missingGrade=results.reduce((n,x)=>n+(x.missing??0),0);
  let updatedRows=0;
  if(gradeRows.length){const result=await sql`
   update public.historical_racer_entries h
   set grade_number=x.grade_number,race_title=x.race_title,race_subtitle=x.race_subtitle,updated_at=now()
   from jsonb_to_recordset(${sql.json(gradeRows)}) as x(race_date date,venue_code integer,race_no integer,grade_number smallint,race_title text,race_subtitle text)
   where h.user_id=${userId}::uuid and h.race_date=x.race_date and h.venue_code=x.venue_code and h.race_no=x.race_no
  `;updatedRows=Number(result.count??0);}
  console.log("grade history batch",JSON.stringify({from,to,dates:span,races:gradeRows.length,updatedRows,failed}));
  return reply({success:failed.length===0,range:{from,to},races_found:gradeRows.length,rows_updated:updatedRows,missing_days:missingDays,missing_grade:missingGrade,failed_days:failed,details:results.map(x=>({date:x.date,status:x.status,races:x.rows?.length??0,error:x.error}))});
 }catch(error){const message=error instanceof Error?error.message:"grade backfill failed";console.error("grade backfill fatal",message);return reply({error:message},500);}
 finally{await sql.end({timeout:5});}
});