(function(root){
'use strict';
const NAMES='桐生,戸田,江戸川,平和島,多摩川,浜名湖,蒲郡,常滑,津,三国,びわこ,住之江,尼崎,鳴門,丸亀,児島,宮島,徳山,下関,若松,芦屋,福岡,唐津,大村'.split(',');
const CHECKED='2026-12-24';
const COMMON='https://boatrace-pr.jp/sp/site/release/2026/03/10976/';
// Verified notices only. Planned dates and the supplied chat image are not fuel facts.
// A switch establishes old/new only within the researched 2026 period.
const RULES={
 1:{switch:'2026-12-21',url:'https://www.kiryu-kyotei.com/modules/info/?storyid=2503'},
 2:{knownNew:'2026-11-12',url:'https://www.boatrace-toda.jp/raceguide/tenbou.html?hd=20261112',note:'使用開始日は未確認。11月公式展望で新燃料を確認'},
 3:{switch:'2026-05-11',url:'https://sports.yahoo.co.jp/official/detail/2026051100133-spnaviow'},
 4:{switch:'2026-06-18',url:'https://www.heiwajima.gr.jp/00news/00news.htm'},
 5:{switch:'2026-04-18',url:'https://www.boatrace-tamagawa.com/sp/index.php?news_id=005870&page=news-information'},
 6:{switch:'2026-04-09',url:'https://www.boatrace-hamanako.jp/sp/index.php?info=all&news_id=002681&page=news-info_detail&page_id=info'},
 7:{knownNew:'2026-08-11',url:'https://www1.trw.co.jp/asp/gamagori/contents/info/info.php?year=2026',note:'公式案内の日付と曜日に不整合。切り替え前の燃料は判定しない'},
 8:{switch:'2026-10-06',url:'https://www.boatrace.jp/owpc/pc/extra/race/08_20261124/monthly/monthly_pc.pdf'},
 9:{switch:'2026-12-10',url:'https://www.boatrace-tsu.com/uploads/cdn/pdf/syussou/09_20261212_1.pdf',note:'前検日の12/9ではなくレース初日の12/10を使用'},
 11:{knownNew:'2026-03-30',url:COMMON,note:'2025年の試験期間は連続使用を確認できないため判定しない'},
 12:{oldFrom:'2026-11-21',oldTo:'2026-11-26',url:'https://www.boatrace-suminoe.jp/asp/htmlmade/Race/Tenbo/12/PC/t204.htm',note:'11/21〜26節の公式展望で従来燃料。以降は未確認'},
 13:{switch:'2026-04-17',url:'https://www.boatrace-amagasaki.jp/uploads/cdn/pdf/syussou/13_20260422_1.pdf'},
 15:{switch:'2026-09-17',url:'https://www.marugameboat.jp/asp/marugame/00info/info.php'},
 16:{switch:'2026-12-10',url:'https://www.kojimaboat.jp/00info/2026.htm'},
 17:{switch:'2026-10-20',url:'https://www.boatrace-miyajima.com/news_detail.html?id=763'},
 18:{switch:'2026-04-20',url:'https://www.boatrace-tokuyama.jp/sp/index.php?page=news-information&storyid=1800'},
 20:{switch:'2026-11-25',url:'https://www.wmb.jp/sp/index.php?info=all&news_id=006371&page=news-info_detail&page_id=info'},
 23:{switch:'2026-09-16',url:'https://www.boatrace-karatsu.jp/uploads/monthly/monthly_202611.pdf'},
 24:{knownNew:'2026-03-30',url:COMMON,note:'2025年の試験期間は連続使用を確認できないため判定しない'}
};
const regOf=p=>String(p?.number??p?.registration_number??p?.racer_registration_no??'').replace(/\D/g,'');
const validDate=d=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(String(d)))return false;const t=new Date(d+'T00:00:00Z');return Number.isFinite(t.getTime())&&t.toISOString().slice(0,10)===d;};
const shift=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const titleOf=r=>String(r?.title||'').replace(/[\s　]+/g,' ').trim();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fuelAt(venue,date){
 const rule=RULES[Number(venue)],unknown={kind:'unknown',label:'燃料未確認',url:rule?.url||'',note:rule?.note||'場固有の使用開始・使用実績が未確認',checked:CHECKED};
 // Confirmed introductions persist; planned future introductions never establish a fuel.
 if(!validDate(date)||date<'2026-01-01'||!rule)return unknown;
 let kind='unknown';
 if(rule.switch)kind=date>=rule.switch?'new':'old';
 else if(rule.knownNew&&date>=rule.knownNew)kind='new';
 else if(rule.oldFrom&&date>=rule.oldFrom&&date<=rule.oldTo)kind='old';
 return {...unknown,kind,label:kind==='new'?'新燃料':kind==='old'?'旧燃料':'燃料未確認',note:kind==='unknown'?unknown.note:(rule.note||'')};
}
function transition(previous,current){
 if(previous.kind==='unknown'||current.kind==='unknown')return {label:previous.kind==='unknown'&&current.kind!=='unknown'?'前節未確認 → '+current.label:previous.kind!=='unknown'&&current.kind==='unknown'?previous.label+' → 今回未確認':'燃料未確認',changed:false};
 return {label:previous.kind===current.kind?current.label+'継続':previous.label+' → '+current.label,changed:previous.kind!==current.kind};
}
// Return true only for an actual start, false for withdrawal, null for incomplete data.
function started(row,history=false){
 if(!row)return null;
 const place=history?row.finish_rank:row.place_number;
 const raw=String(history?(row.actual_st_raw||''):(row.place_number_source||''));
 if(/欠|中止|不成立/.test(raw))return false;
 if(place!==null&&place!==undefined&&place!==''&&Number(place)>=1&&Number(place)<=6)return true;
 const course=history?row.actual_course:row.course_number;
 const st=history?row.actual_st:row.start_timing;
 if(Number(course)>=1&&Number(course)<=6&&(st!==null&&st!==undefined&&st!==''&&Number.isFinite(Number(st))))return true;
 if(Number(place)===16&&(course===null||course===undefined||course===''))return false;
 return null;
}
function previousRun(rows,before){
 const list=rows.filter(x=>validDate(x.race_date)&&x.race_date<before&&Number(x.venue_code)>=1&&Number(x.venue_code)<=24)
  .sort((a,b)=>b.race_date.localeCompare(a.race_date)||Number(b.race_no)-Number(a.race_no));
 const visited=new Set();
 for(const row of list){
  const key=[row.race_date,row.venue_code,row.race_no,row.lane].join('|');
  if(visited.has(key))continue;visited.add(key);
  const state=started(row,true);
  if(state===false)continue;
  if(state===null)return null;
  if(new Set(list.filter(x=>x.race_date===row.race_date&&started(x,true)!==false).map(x=>Number(x.venue_code))).size!==1)return null;
  return row;
 }
 return null;
}
async function resolveSeries({date,venue,races,loadDay}){
 const first=Object.values(races||{}).find(r=>Number(r.day_number)>=1),dayNo=Number(first?.day_number),title=titleOf(first);
 if(!validDate(date)||!Number.isInteger(dayNo)||dayNo<1||dayNo>12||!title)return null;
 const days=[{date,dayNo,races}],found=new Set([dayNo]);let expected=dayNo-1;
 for(let back=1;back<=21&&expected>=1;back++){
  const d=shift(date,-back);let prior;
  try{prior=(await loadDay(d))?.programs?.stadiums?.[String(venue)]?.races;}catch(_){return null;}
  if(!prior)continue;
  const candidate=Object.values(prior).find(r=>titleOf(r)===title&&Number(r.day_number)===expected);
  // Same title is insufficient: a day number must decrease through this meeting to day 1.
  if(!candidate)return null;
  days.push({date:d,dayNo:expected,races:prior});found.add(expected);expected--;
 }
 if(expected>=1||found.size!==dayNo)return null;
 return {date,venue,title,start:days.find(d=>d.dayNo===1).date,days:days.sort((a,b)=>a.date.localeCompare(b.date))};
}
function ordinal(series,reg,targetRace){
 if(!series)return null;
 const target=series.days.find(d=>d.date===series.date)?.races?.[String(targetRace)];
 const targetEntry=Object.entries(target?.racers||{}).find(([,p])=>regOf(p)===reg);
 if(!targetEntry)return null;
 const targetResult=target?.result?.racers?.[targetEntry[0]];
 if(targetResult&&regOf(targetResult)&&regOf(targetResult)!==reg)return null;
 if(started(targetResult)===false)return {withdrawn:true};
 let count=0;
 for(const day of series.days){
  for(const [rn,r] of Object.entries(day.races||{})){
   if(day.date===series.date&&Number(rn)>=Number(targetRace))continue;
   if(titleOf(r)!==series.title||Number(r.day_number)!==day.dayNo)continue;
   const entry=Object.entries(r.racers||{}).find(([,p])=>regOf(p)===reg);
   if(!entry)continue;
   if(/中止|不成立/.test(String(r.status||'')+' '+String(r.status_detail||'')))continue;
   const result=r.result?.racers?.[entry[0]];
   if(result&&regOf(result)&&regOf(result)!==reg)return null;
   const state=started(result);
   if(state===null)return null;
   if(state)count++;
  }
 }
 return {number:count+1};
}
function view({date,venue,reg,raceNo,series,history}){
 const current=fuelAt(venue,date),previous=series&&history?previousRun(history,series.start):null;
 const prior=previous?fuelAt(previous.venue_code,previous.race_date):{kind:'unknown',label:'燃料未確認',url:'',note:'前節の出走履歴を確認できません'};
 return {current,prior,previous,...transition(prior,current),ordinal:ordinal(series,reg,raceNo)};
}
function markup(result){
 const {current,prior,previous,ordinal:order}=result;
 const orderLabel=order?.withdrawn?'欠場':order?.number?'今節'+order.number+'走目':'今節走数未確認';
 const link=(x,label)=>x.url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(x.url)+'">'+esc(label)+'</a>':'';
 return '<span class="fuel-transition-label'+(result.changed?' fuel-transition-changed':'')+'">'+esc(result.label)+'</span>'+
  '<span class="fuel-transition-order">'+orderLabel+'</span><details class="fuel-transition-detail"><summary>確認情報</summary><div>'+
  '今回：'+esc(current.label)+'<br>'+link(current,'今回の燃料出典')+'<br>'+
  (previous?'前節（保存履歴）：'+esc(NAMES[Number(previous.venue_code)-1]||'不明')+' '+esc(previous.race_date)+' '+Number(previous.race_no)+'R<br>燃料：'+esc(prior.label)+'<br>'+link(prior,'前節の燃料出典'):'前節（保存履歴）：未確認')+
  '<br>燃料情報確認日：'+CHECKED+'<br>保存済み履歴の直近出走を使用。履歴欠損時は実際の前節と異なる場合があります。'+
  (current.note?'<br>'+esc(current.note):'')+'</div></details>';
}
const dayCache=new Map();
async function loadDay(date){
 if(dayCache.has(date))return dayCache.get(date);
 const promise=(async()=>{const response=await fetch('https://boatraceopenapi.github.io/api/v1/'+date.slice(0,4)+'/'+date.replaceAll('-','')+'.json',{cache:'no-store'});if(!response.ok)throw Error('開催情報未取得');return response.json();})();
 if(dayCache.size>=24)dayCache.delete(dayCache.keys().next().value);
 dayCache.set(date,promise);try{return await promise;}catch(e){dayCache.delete(date);throw e;}
}
const mounts=new WeakMap();
function mount({container,date,venue,races,session}){
 if(!container)return;
 mounts.get(container)?.dispose();
 let active=true,seriesPromise=null;const tasks=new Map(),historyCache=new Map();
 const initial=()=>container.querySelectorAll('[data-fuel-reg]').forEach(slot=>{slot.innerHTML='<span class="fuel-transition-label">前節燃料未確認</span><span class="fuel-transition-order">今回：'+esc(fuelAt(venue,date).label)+'</span>';});
 initial();
 const current=actor=>active&&container.isConnected&&session().user===actor;
 const series=()=>seriesPromise||(seriesPromise=resolveSeries({date,venue,races,loadDay}).then(x=>{if(!x)seriesPromise=null;return x;}).catch(()=>{seriesPromise=null;return null;}));
 async function history(reg,before,actor){
  if(!actor)return null;
  const cacheKey=actor+'|'+reg;
  if(historyCache.has(cacheKey))return historyCache.get(cacheKey);
  const work=(async()=>{const all=[];for(let offset=0;offset<=10000;offset+=1000){
   if(!current(actor))return null;
   const client=session().client;if(!client)return null;
   const {data,error}=await client.rpc('suijin_dev_racer_detail_v1',{p_reg:reg,p_offset:offset});
   if(error)throw error;if(!current(actor))return null;
   if(!Array.isArray(data))throw Error('履歴形式未確認');all.push(...data);
   if(data.some(x=>x.race_date<before)||data.length<1000)break;
  }return all;})();
  historyCache.set(cacheKey,work);try{return await work;}catch(e){historyCache.delete(cacheKey);throw e;}
 }
 async function loadRace(raceNo){
  if(tasks.has(raceNo))return tasks.get(raceNo);
  const task=(async()=>{
   const section=container.querySelector('#raceEntrySection-'+raceNo);if(!section)return;
   const slots=[...section.querySelectorAll('[data-fuel-reg]')];
   slots.forEach(slot=>slot.innerHTML='<span class="fuel-transition-label">燃料を確認中…</span>');
   try{await session().ready;}catch(_){}
   const actor=session().user;
   const context=await series();
   // Bound concurrency to three player lookups, and update only this rendering's slots.
   let index=0;const workers=Array.from({length:Math.min(3,slots.length)},async()=>{while(index<slots.length){
    const slot=slots[index++],reg=slot.dataset.fuelReg;let rows=null;
    if(context&&/^\d{4}$/.test(reg)){try{rows=await history(reg,context.start,actor);}catch(_){}}
    if(!slot.isConnected)return;
    if(!current(actor)){if(active)slot.textContent='燃料未確認（再度開いて確認）';return;}
    const result=view({date,venue,reg,raceNo,series:context,history:rows});
    slot.innerHTML=markup(result);
   }});await Promise.all(workers);
  })();tasks.set(raceNo,task);
  try{await task;}finally{tasks.delete(raceNo);}
 }
 const listener=event=>{const button=event.target.closest?.('[data-race-menu="entry"]');if(!button||!container.contains(button))return;queueMicrotask(()=>{const no=Number(button.dataset.raceNo),section=container.querySelector('#raceEntrySection-'+no);if(active&&section&&!section.classList.contains('hidden'))void loadRace(no);});};
 container.addEventListener('click',listener);
 mounts.set(container,{dispose:()=>{active=false;container.removeEventListener('click',listener);historyCache.clear();tasks.clear();}});
 container.querySelectorAll('[id^="raceEntrySection-"]:not(.hidden)').forEach(section=>void loadRace(Number(section.id.split('-').pop())));
}
const api={fuelAt,transition,started,previousRun,resolveSeries,ordinal,view,markup,mount};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.SuijinFuelTransition=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
