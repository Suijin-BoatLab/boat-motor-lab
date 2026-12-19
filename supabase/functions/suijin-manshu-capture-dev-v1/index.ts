import {createClient} from "npm:@supabase/supabase-js@2.49.8";
import {capture,compare,VERSION} from "./capture.mjs";
const origin="https://suijin-boatlab.github.io";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const jst=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const dateMs=(v)=>typeof v==="string"?Date.parse(v):NaN;
const key=(x)=>x.venue_code+":"+x.race_no;
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return response(405,{error:"method"});
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return response(401,{error:"authentication required"});
 try{
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:identity,error:authError}=await admin.auth.getUser(token);
 if(authError||!identity.user)return response(401,{error:"authentication required"});
 const {data:member,error:memberError}=await admin.from("suijin_admins").select("user_id").eq("user_id",identity.user.id).maybeSingle();
 if(memberError||!member)return response(403,{error:"admin required"});
 const {data:owner,error:ownerError}=await admin.from("suijin_admins").select("user_id").order("created_at").order("user_id").limit(1).single();
 if(ownerError||!owner)throw Error("owner");
 const body=await req.json().catch(()=>({})),date=jst(), now=Date.now(), mode=body.mode==="replay"?"replay":"live";
 // Only today's observations. No result-based model selection, no writes and no outside odds requests.
 const {data:schedules,error:scheduleError}=await admin.from("shared_odds_race_schedule").select("venue_code,race_no,deadline_at,observed_at").eq("race_date",date).limit(350);
 if(scheduleError)throw Error("schedule");
 const {data:predictions,error:predError}=await admin.from("race_prediction_trials").select("venue_code,venue_name,race_no,engine_version,created_at,updated_at,boat_rankings,bet_combinations,actual_payout_combination,actual_payout_yen,result_status").eq("user_id",owner.user_id).eq("race_date",date).in("engine_version",["standard_v1","standard_pre_exhibition_v1","standard_post_exhibition_v1"]).limit(1000);
 if(predError)throw Error("predictions");
 const {data:withdrawals,error:withdrawError}=await admin.from("suijin_post_exhibition_withdrawals_v1").select("venue_code,race_no,lane").eq("race_date",date).limit(2000);
 if(withdrawError)throw Error("withdrawals");
 const withdrawn=new Set((withdrawals||[]).map(key));
 const grouped=new Map();
 for(const p of predictions||[]){const k=key(p);grouped.set(k,[...(grouped.get(k)||[]),p]);}
 const eligible=(schedules||[]).filter(s=>{const d=dateMs(s.deadline_at),o=dateMs(s.observed_at);return Number.isFinite(d)&&Number.isFinite(o)&&o<d&&o<=now&&(mode==="live"?d>now&&d-now<=15*60000:d<=now);});
 const rows=[],skipped={};
 const skip=(k)=>{skipped[k]=(skipped[k]||0)+1;};
 // Bounded four-way parallelism; only stored snapshots in the research window.
 for(let i=0;i<eligible.length;i+=4)await Promise.all(eligible.slice(i,i+4).map(async s=>{
 const raceKey=key(s),deadline=dateMs(s.deadline_at);
 if(withdrawn.has(raceKey)){skip("withdrawal");return;}
 const p=grouped.get(raceKey)||[];if(!p.length){skip("prediction_missing");return;}
 const {data:history,error}=await admin.from("shared_odds_history").select("id,captured_at,payload").eq("race_date",date).eq("venue_code",s.venue_code).eq("race_no",s.race_no).gte("captured_at",new Date(deadline-15*60000).toISOString()).lte("captured_at",new Date(Math.min(now,deadline-5*60000)).toISOString()).order("captured_at",{ascending:false}).order("id",{ascending:true}).limit(1);
 if(error){skip("odds_error");return;}const snap=history?.[0];if(!snap){skip("odds_missing");return;}
 const at=dateMs(snap.captured_at);if(!Number.isFinite(at)||at>=deadline){skip("timestamp");return;}
 for(const stage of ["pre","post"]){
 const matches=p.filter(r=>(r.engine_version==="standard_post_exhibition_v1"?"post":"pre")===stage);
 if(matches.length!==1){skip(matches.length?"conflicting_prediction":"prediction_missing");continue;}
 const r=matches[0],created=dateMs(r.created_at);
 if(!Number.isFinite(created)||created>at){skip("prediction_after_odds");continue;}
 // Results are used only after the independent selection; replay is not a frozen prospective record.
 const selected=capture(r.bet_combinations,r.boat_rankings,snap.payload?.odds?.trifecta);
 if(!selected){skip("incomplete_input");continue;}
 if(mode==="live"&&(Date.now()>=deadline||r.result_status==="checked"||r.actual_payout_combination)){skip("closed");continue;}
 const result=mode==="replay"&&r.result_status==="checked"?r.actual_payout_combination:null;
 const payout=result?Number(r.actual_payout_yen):null;
 rows.push({raceKey,date,venue:r.venue_name,venueCode:s.venue_code,raceNo:s.race_no,stage,deadline:s.deadline_at,capturedAt:snap.captured_at,createdAt:r.created_at,...selected,result,payout});
 }
 }));
 rows.sort((a,b)=>dateMs(a.deadline)-dateMs(b.deadline)||a.venueCode-b.venueCode||a.raceNo-b.raceNo||a.stage.localeCompare(b.stage));
 return response(200,{version:VERSION,date,mode,serverAt:new Date().toISOString(),scheduled:schedules?.length||0,eligible:eligible.length,skipped,rows,summary:mode==="replay"?compare(rows):null});
 }catch(err){console.error("capture read error",err instanceof Error?err.message:"unknown");return response(500,{error:"capture data unavailable"});}
});
