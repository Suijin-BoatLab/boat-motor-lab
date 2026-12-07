import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const venueNames:Record<number,string>={1:"桐生",2:"戸田",3:"江戸川",4:"平和島",5:"多摩川",6:"浜名湖",7:"蒲郡",8:"常滑",9:"津",10:"三国",11:"びわこ",12:"住之江",13:"尼崎",14:"鳴門",15:"丸亀",16:"児島",17:"宮島",18:"徳山",19:"下関",20:"若松",21:"芦屋",22:"福岡",23:"唐津",24:"大村"};
const norm=(s:string)=>s.replace(/^\uFEFF/,"").trim().toLowerCase().replace(/[\s　_-]/g,"");
function parseCsv(input:string):string[][]{const out:string[][]=[];let row:string[]=[],cell="",quoted=false;for(let i=0;i<input.length;i++){const c=input[i];if(quoted){if(c==='"'&&input[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===","){row.push(cell);cell="";}else if(c==="\n"){row.push(cell);out.push(row);row=[];cell="";}else if(c!=="\r")cell+=c;}row.push(cell);if(row.some(x=>x.trim()))out.push(row);return out;}
function objects(csv:string):Record<string,string>[] {const matrix=parseCsv(csv);if(matrix.length<2)return[];const headers=matrix[0].map(norm);return matrix.slice(1).filter(r=>r.some(x=>x.trim())).map(r=>{const o:Record<string,string>={};headers.forEach((h,i)=>o[h]=(r[i]??"").trim());return o;});}
function get(o:Record<string,string>,key:string){return o[norm(key)]??"";}
function validDate(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;}
function plusDay(s:string,n:number){const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function numeric(s:string){if(!s||s==="-"||s==="—")return null;const n=Number(s);return Number.isFinite(n)?n:null;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 try{
  if(req.method!=="POST")return json({error:"POST only"},405);
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token||token===authHeader)return json({error:"ログインが必要です"},401);
  const supabase=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",{global:{headers:{Authorization:authHeader}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await supabase.auth.getUser(token);
  if(authError||!auth.user)return json({error:"認証を確認できません"},401);
  const body=await req.json(),from=String(body?.from_date??""),to=String(body?.to_date??"");
  if(!validDate(from)||!validDate(to)||from>to)return json({error:"開始日・終了日を正しく指定してください"},400);
  const span=Math.round((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000)+1;
  if(span>7)return json({error:"一度に取り込める期間は最大7日です"},400);
  const rows:any[]=[];let daysFound=0,daysChecked=0,racesParsed=0,missingCards=0,missingResults=0;
  for(let day=from;day<=to;day=plusDay(day,1)){
   daysChecked++;
   const [y,m,d]=day.split("-");
   const base="https://boatracecsv.github.io/";
   const [cardsRes,resultsRes]=await Promise.all([
    fetch(base+"data/programs/race_cards/"+y+"/"+m+"/"+d+".csv"),
    fetch(base+"data/results/realtime/"+y+"/"+m+"/"+d+".csv")
   ]);
   if(cardsRes.status===404||resultsRes.status===404){if(cardsRes.status===404)missingCards++;if(resultsRes.status===404)missingResults++;continue;}
   if(!cardsRes.ok||!resultsRes.ok)return json({error:"公開CSVの取得に失敗しました",date:day,cards_status:cardsRes.status,results_status:resultsRes.status},502);
   const [cardsText,resultsText]=await Promise.all([cardsRes.text(),resultsRes.text()]);
   const cards=objects(cardsText),results=objects(resultsText);
   const cardByCode=new Map<string,Record<string,string>>();
   for(const c of cards){const key=get(c,"レースコード");if(key)cardByCode.set(key,c);}
   if(results.length)daysFound++;
   for(const result of results){
    const raceCode=get(result,"レースコード");
    if(!/^\d{12}$/.test(raceCode))continue;
    const card=cardByCode.get(raceCode);
    if(!card)continue;
    const raceDate=get(result,"レース日")||raceCode.slice(0,4)+"-"+raceCode.slice(4,6)+"-"+raceCode.slice(6,8);
    const venueCode=Number(raceCode.slice(8,10)),raceNo=Number(raceCode.slice(10,12));
    if(!validDate(raceDate)||venueCode<1||venueCode>24||raceNo<1||raceNo>12)continue;
    const laneToCourse=new Map<number,{course:number,stRaw:string,f:boolean}>();
    for(let course=1;course<=6;course++){
     const lane=Number(get(result,course+"コース_艇番"));
     if(lane>=1&&lane<=6){
      const stRaw=get(result,course+"コース_スタートタイミング");
      const stNum=numeric(stRaw),f=get(result,course+"コース_F").toUpperCase()==="F"||(stNum!==null&&stNum<0);
      laneToCourse.set(lane,{course,stRaw,f});
     }
    }
    const finishByLane=new Map<number,number>();
    for(let rank=1;rank<=6;rank++){
     const lane=Number(get(result,rank+"着_艇番"));
     if(lane>=1&&lane<=6)finishByLane.set(lane,rank);
    }
    const method=get(result,"決まり手")||null;
    for(let lane=1;lane<=6;lane++){
     const reg=get(card,"艇"+lane+"_登録番号").replace(/\D/g,"");
     if(!reg)continue;
     const name=get(card,"艇"+lane+"_選手名")||null;
     const finish=finishByLane.get(lane)??null;
     const actual=laneToCourse.get(lane);
     const stNum=actual?numeric(actual.stRaw):null;
     const isF=!!actual?.f;
     rows.push({
      user_id:auth.user.id,race_date:raceDate,venue_code:venueCode,venue_name:venueNames[venueCode],
      race_no:raceNo,lane,racer_name:name,racer_registration_no:reg,
      actual_course:actual?.course??null,finish_rank:finish,actual_st:!isF&&stNum!==null&&stNum>=0&&stNum<=0.99?stNum:null,
      actual_st_raw:actual?.stRaw||null,actual_st_is_f:isF,decision_method:finish===1?method:null,
      source_name:"boatracecsv-public",
      source_data:{race_code:raceCode,decision_method:method,finish_by_lane:Object.fromEntries(finishByLane),course_by_lane:Object.fromEntries(laneToCourse)},
      imported_at:new Date().toISOString(),updated_at:new Date().toISOString()
     });
    }
    racesParsed++;
   }
  }
  if(!rows.length)return json({saved:0,days_checked:daysChecked,days_with_data:daysFound,races_parsed:racesParsed,missing_cards_days:missingCards,missing_results_days:missingResults,message:"指定期間に取り込める確定結果がありませんでした"});
  let saved=0;
  for(let i=0;i<rows.length;i+=300){
   const batch=rows.slice(i,i+300);
   const {error}=await supabase.from("historical_racer_entries").upsert(batch,{onConflict:"user_id,race_date,venue_code,race_no,lane"});
   if(error)return json({error:"履歴保存に失敗しました："+error.message,saved_before_error:saved},500);
   saved+=batch.length;
  }
  return json({saved,days_checked:daysChecked,days_with_data:daysFound,races_parsed:racesParsed,missing_cards_days:missingCards,missing_results_days:missingResults,source:"BoatraceCSV public CSV",message:"公開CSVから選手別の結果・決まり手・本番STを保存しました"});
 }catch(e){return json({error:e instanceof Error?e.message:"処理エラー"},500);}
});