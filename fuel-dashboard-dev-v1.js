(function(root){
'use strict';
const NAMES='桐生,戸田,江戸川,平和島,多摩川,浜名湖,蒲郡,常滑,津,三国,びわこ,住之江,尼崎,鳴門,丸亀,児島,宮島,徳山,下関,若松,芦屋,福岡,唐津,大村'.split(',');
const regOf=p=>String(p?.number??p?.registration_number??p?.racer_registration_no??'').replace(/\D/g,'');
const shift=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function eligibleVenues(payload,date){
 const venues=[];
 for(const [code,stadium] of Object.entries(payload?.programs?.stadiums||{})){
  const venue=Number(code),races=stadium?.races||{},all=Object.values(races);
  if(!Number.isInteger(venue)||venue<1||venue>24||!all.length)continue;
  const days=new Set(all.map(r=>Number(r?.day_number)));
  if(days.size!==1||![1,2].includes([...days][0]))continue;
  if(all.some(r=>r?.date&&r.date!==date))continue;
  const dayNo=[...days][0],players=new Map();
  for(const [rn,race] of Object.entries(races)){
   const raceNo=Number(rn);if(!Number.isInteger(raceNo)||raceNo<1||raceNo>12)continue;
   for(const [key,p] of Object.entries(race?.racers||{})){
    const reg=regOf(p),lane=Number(p?.entry_number||key);
    if(!/^\d{4}$/.test(reg)||!Number.isInteger(lane)||lane<1||lane>6)continue;
    const result=race.result?.racers?.[key];
    // A known withdrawal is not an opportunity to watch this player's fuel change.
    if(/欠|中止|不成立/.test(String(result?.place_number_source||'')+' '+String(race.status||'')+' '+String(race.status_detail||'')))continue;
    if(!players.has(reg))players.set(reg,{reg,name:String(p?.name||reg),runs:[]});
    const player=players.get(reg);
    if(!player.runs.some(x=>x.raceNo===raceNo))player.runs.push({raceNo,lane,cutoff:String(race.closed_at||'')});
   }
  }
  for(const p of players.values())p.runs.sort((a,b)=>a.raceNo-b.raceNo);
  if(players.size)venues.push({venue,name:NAMES[venue-1],dayNo,races,players:[...players.values()]});
 }
 return venues.sort((a,b)=>a.venue-b.venue);
}
async function batchHistory(client,regs,before,alive){
 const result=new Map(regs.map(reg=>[reg,[]]));let pending=[...regs];
 // Most racers are found in 30 days. Search older dates only for missing racers.
 for(const [from,to] of [[shift(before,-30),shift(before,-1)],[shift(before,-366),shift(before,-31)]]){
  if(!pending.length)break;const batch=[...pending];
  for(let offset=0;offset<=20000;offset+=1000){
   if(!alive())return null;
   const {data,error}=await client.rpc('suijin_dev_frame_history_v1',{p_regs:batch,p_from:from,p_to:to,p_races:null,p_offset:offset});
   if(error)throw error;if(!alive())return null;
   if(!Array.isArray(data))throw Error('invalid history');
   for(const row of data){const reg=String(row.racer_registration_no||'');if(result.has(reg)&&row.race_date>=from&&row.race_date<=to)result.get(reg).push(row);}
   pending=batch.filter(reg=>!result.get(reg).length);
   if(data.length<1000||!pending.length)break;
  }
 }
 return result;
}
async function scan({payload,date,fuel,loadDay,client,alive=()=>true,onProgress=()=>{}}){
 const venues=eligibleVenues(payload,date),contexts=[],historyJobs=[];let unknown=0,checked=0;
 for(const venue of venues){
  if(!alive())return null;
  if(fuel.fuelAt(venue.venue,date).kind==='unknown'){unknown+=venue.players.length;continue;}
  const series=await fuel.resolveSeries({date,venue:venue.venue,races:venue.races,loadDay});
  if(!series){unknown+=venue.players.length;continue;}
  const context={...venue,series,histories:new Map()};contexts.push(context);
  for(let i=0;i<venue.players.length;i+=6)historyJobs.push({context,regs:venue.players.slice(i,i+6).map(p=>p.reg)});
 }
 let position=0;
 const workers=Array.from({length:Math.min(3,historyJobs.length)},async()=>{while(position<historyJobs.length){
  if(!alive())return;const job=historyJobs[position++];
  try{const histories=await batchHistory(client,job.regs,job.context.series.start,alive);if(!histories)return;for(const [reg,rows] of histories)job.context.histories.set(reg,rows);}
  catch(_){for(const reg of job.regs)job.context.histories.set(reg,null);}
  checked+=job.regs.length;if(alive())onProgress(checked);
 }});await Promise.all(workers);if(!alive())return null;
 const groups=[];
 for(const context of contexts){
  const players=[];
  for(const p of context.players){
   const history=context.histories.get(p.reg),previous=history?fuel.previousRun(history,context.series.start):null;
   if(!previous){unknown++;continue;}
   const prior=fuel.fuelAt(previous.venue_code,previous.race_date),current=fuel.fuelAt(context.venue,date),change=fuel.transition(prior,current);
   if(prior.kind==='unknown'||current.kind==='unknown'){unknown++;continue;}
   if(change.changed)players.push({...p,previous,prior,current,label:change.label});
  }
  players.sort((a,b)=>a.runs[0].raceNo-b.runs[0].raceNo||a.runs[0].lane-b.runs[0].lane);
  if(players.length)groups.push({venue:context.venue,name:context.name,dayNo:context.dayNo,players});
 }
 return {date,groups,unknown,eligible:venues.length,scanned:venues.reduce((n,v)=>n+v.players.length,0)};
}
function renderHTML(data,now=Date.now()){
 const count=data.groups.reduce((n,g)=>n+g.players.length,0);
 const groups=data.groups.map(g=>'<details class="fuel-dash-group" open><summary>'+esc(g.name)+' '+(g.dayNo===1?'初日':'2日目')+' <span>'+g.players.length+'名</span></summary><div>'+g.players.map(p=>{
  return '<article class="fuel-dash-player"><div class="fuel-dash-player-head"><strong>'+esc(p.name)+'</strong><span class="fuel-dash-change">'+esc(p.label)+'</span></div>'+
   '<p class="small muted">前走地：'+esc(NAMES[Number(p.previous.venue_code)-1]||'未確認')+' '+esc(p.previous.race_date)+'（保存履歴）</p>'+
   '<div class="fuel-dash-runs">'+p.runs.map(r=>{
    const cutoff=r.cutoff&&/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(r.cutoff)?Date.parse(r.cutoff.replace(' ','T')+(/(?:Z|[+-]\d{2}:\d{2})$/.test(r.cutoff)?'':'+09:00')):NaN;
    const closed=Number.isFinite(cutoff)&&cutoff<=now,time=r.cutoff.match(/[ T](\d{2}:\d{2})/)?.[1];
    return '<button type="button" class="fuel-dash-run'+(closed?' fuel-dash-closed':'')+'" data-fuel-dash-open="'+g.venue+'|'+r.raceNo+'"><b>'+r.raceNo+'R・'+r.lane+'号艇</b><span>'+(closed?'締切済み':time?esc(time)+'締切':'締切未確認')+' ›</span></button>';
   }).join('')+'</div></article>';
 }).join('')+'</div></details>').join('');
 return '<p class="small muted">'+esc(data.date)+'｜初日・2日目のみ｜燃料変更 '+count+'名</p>'+groups+
  (!count?'<p class="small muted">確認できた燃料変更選手はいません。</p>':'')+
  '<p class="small muted fuel-dash-note">保存済みの前節履歴と燃料情報で照合。'+(data.unknown?'判定未確認 '+data.unknown+'名。':'')+'履歴欠損時は実際の前節と異なる場合があります。</p>';
}
let serial=0,lastKey='',inflight=null,cache=null;
async function refresh(options){
 const {container,panel,date,session,openRace}=options;if(!container||!panel)return;
 try{await session().ready;}catch(_){}
 const actor=session().user,key=actor+'|'+date;
 if(key!==lastKey){serial++;lastKey=key;cache=null;inflight=null;container.replaceChildren();}
 if(!actor||!session().client){panel.hidden=false;container.innerHTML='<p class="small muted">ログインすると、初日・2日目の燃料変更選手を確認できます。</p>';return;}
 if(inflight)return inflight;
 const bind=(data,payload)=>{
  panel.hidden=!data.groups.length&&!data.unknown;
  container.innerHTML=renderHTML(data);
  container.querySelectorAll('[data-fuel-dash-open]').forEach(button=>button.onclick=async()=>{
   if(session().user!==actor)return;const [venue,raceNo]=button.dataset.fuelDashOpen.split('|').map(Number);button.disabled=true;
   try{await openRace({date,venue,raceNo,payload});}catch(_){const status=container.querySelector('[data-fuel-dash-error]')||document.createElement('p');status.dataset.fuelDashError='';status.textContent='出走表を開けませんでした。時間をおいて再度お試しください。';if(!status.isConnected)container.append(status);}finally{button.disabled=false;}
  });
 };
 if(cache&&Date.now()-cache.at<300000){bind(cache.data,cache.payload);return;}
 const revision=++serial,alive=()=>serial===revision&&session().user===actor&&lastKey===key;
 panel.hidden=false;container.innerHTML='<p class="small muted" role="status">初日・2日目の燃料変更選手を確認しています…</p>';
 const work=(async()=>{
  try{
   const promises=new Map(),loadDay=d=>{if(!promises.has(d))promises.set(d,(async()=>{const response=await fetch('https://boatraceopenapi.github.io/api/v1/'+d.slice(0,4)+'/'+d.replaceAll('-','')+'.json',{cache:'no-store'});if(!response.ok)throw Error('schedule unavailable');const p=await response.json();if(!p?.programs?.stadiums)throw Error('invalid schedule');return p;})());return promises.get(d);};
   const payload=await loadDay(date);if(!alive())return;
   const fuel=options.fuel||root.SuijinFuelTransition;if(!fuel)throw Error('fuel module unavailable');
   const data=await scan({payload,date,fuel,loadDay,client:session().client,alive,onProgress:n=>{if(alive())container.innerHTML='<p class="small muted" role="status">燃料変更選手を確認しています… '+n+'名照合</p>';}});
   if(!alive()||!data)return;cache={at:Date.now(),data,payload};bind(data,payload);
  }catch(_){if(alive()){panel.hidden=false;container.innerHTML='<p class="small muted">燃料変更の一覧を取得できませんでした。時間をおいて再確認してください。</p>';}}
  finally{if(alive())inflight=null;}
 })();inflight=work;return work;
}
const api={eligibleVenues,batchHistory,scan,renderHTML,refresh};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else{root.SuijinFuelDashboard=Object.freeze(api);document.addEventListener('DOMContentLoaded',()=>root.suijinFuelDashboardRefresh?.());}
})(typeof window!=='undefined'?window:globalThis);
