const assert=require('node:assert/strict');const d=require('../fuel-dashboard-dev-v1.js'),f=require('../fuel-transition-dev-v2.js');let n=0;const eq=(a,b)=>{assert.deepEqual(a,b);n++;};
const racer=(reg,name)=>({number:reg,name:name||'選手'+reg,entry_number:1});
const race=(date,dayNo,regs=['4001'],title='開催A',no=1)=>({date,day_number:dayNo,title,closed_at:date+' 15:00:00',racers:Object.fromEntries(regs.map((r,i)=>[i+1,{...racer(r),entry_number:i+1}]))});
const payload=(date,day,venue=1)=>({programs:{stadiums:{[venue]:{races:{1:race(date,day),7:race(date,day)}}}}});
const history=(reg,date='2026-12-15',venue=1)=>({racer_registration_no:reg,race_date:date,venue_code:venue,race_no:3,lane:1,finish_rank:1,actual_course:1,actual_st:.15});
(async()=>{
 const p=payload('2026-12-21',1);p.programs.stadiums[2]={races:{1:race('2026-12-21',3)}};p.programs.stadiums[3]={races:{1:race('2026-12-21',1),2:race('2026-12-21',2)}};
 let eligible=d.eligibleVenues(p,'2026-12-21');eq(eligible.length,1);eq(eligible[0].players.length,1);eq(eligible[0].players[0].runs.length,2);
 eq(d.eligibleVenues(p,'2026-12-20').length,0);
 const withdrawn=payload('2026-12-21',1);withdrawn.programs.stadiums[1].races[1].result={racers:{1:{place_number_source:'欠'}}};eq(d.eligibleVenues(withdrawn,'2026-12-21')[0].players[0].runs.length,1);
 let calls=[];const client={rpc:async(name,args)=>{calls.push({name,args});return {data:args.p_regs.map(reg=>history(reg))};}};
 let out=await d.scan({payload:p,date:'2026-12-21',fuel:f,loadDay:async()=>{throw Error('unexpected')},client});eq(out.groups.length,1);eq(out.groups[0].players[0].label,'旧燃料 → 新燃料');eq(out.groups[0].players[0].runs.length,2);eq(calls.length,1);eq(calls[0].args.p_to,'2026-12-20');eq(calls[0].name,'suijin_dev_frame_history_v1');
 out=await d.scan({payload:payload('2026-12-21',1),date:'2026-12-21',fuel:f,loadDay:async()=>{},client:{rpc:async(_,a)=>({data:a.p_regs.map(r=>history(r,'2026-12-15',24))})}});eq(out.groups.length,0);eq(out.unknown,0);
 out=await d.scan({payload:payload('2026-12-21',1),date:'2026-12-21',fuel:f,loadDay:async()=>{},client:{rpc:async(_,a)=>({data:a.p_regs.map(r=>history(r,'2026-12-15',10))})}});eq(out.groups.length,0);eq(out.unknown,1);
 out=await d.scan({payload:payload('2026-12-21',1),date:'2026-12-21',fuel:f,loadDay:async()=>{},client:{rpc:async()=>({data:[],error:Error('expired')})}});eq(out.groups.length,0);eq(out.unknown,1);
 out=await d.scan({payload:payload('2026-11-22',1,12),date:'2026-11-22',fuel:f,loadDay:async()=>{},client:{rpc:async(_,a)=>({data:a.p_regs.map(r=>history(r,'2026-11-18',6))})}});eq(out.groups[0].players[0].label,'新燃料 → 旧燃料');
 out=await d.scan({payload:payload('2026-12-22',2),date:'2026-12-22',fuel:f,loadDay:async()=>payload('2026-12-21',1),client});eq(out.groups[0].dayNo,2);eq(out.groups[0].players[0].label,'旧燃料 → 新燃料');
 let fallback=0;const old=await d.batchHistory({rpc:async(_,a)=>{fallback++;return {data:fallback===1?[]:[history('4001','2026-11-01')]};}},['4001'],'2026-12-21',()=>true);eq(fallback,2);eq(old.get('4001')[0].race_date,'2026-11-01');
 eq(await d.batchHistory(client,['4001'],'2026-12-21',()=>false),null);
 const many=payload('2026-12-21',1);many.programs.stadiums[1].races={};for(let i=0;i<13;i++)many.programs.stadiums[1].races[(i%12)+1]=race('2026-12-21',1,[String(4100+i)]); // 12 unique racers, 2 bounded batches
 calls=[];out=await d.scan({payload:many,date:'2026-12-21',fuel:f,loadDay:async()=>{},client});eq(calls.length,2);assert(calls.every(x=>x.args.p_regs.length<=6));n++;
 const hostile={date:'2026-12-21',unknown:0,groups:[{venue:1,name:'桐生',dayNo:1,players:[{name:'<img src=x>',label:'旧燃料 → 新燃料',previous:history('4001'),runs:[{raceNo:1,lane:2,cutoff:'2026-12-21 15:00:00'}]}]}]};const html=d.renderHTML(hostile,Date.parse('2026-12-21T07:00:00Z'));assert(html.includes('&lt;img')&&!html.includes('<img'));n++;assert(html.includes('締切済み')&&html.includes('data-fuel-dash-open="1|1"'));n++;
 console.log('PASS '+n+' assertions: day 1/2 only, deduplication, confirmed changes in both directions, continuation/unknown excluded, withdrawal exclusion, batching, lookback, errors, cancellation and escaped navigation.');
})().catch(e=>{console.error(e);process.exitCode=1});
