(()=>{
 const root=document.getElementById('manShuCapturePanel');
 if(!root)return;
 const status=root.querySelector('[data-capture-status]'),body=root.querySelector('[data-capture-rows]');
 const live=root.querySelector('[data-capture-live]'),replay=root.querySelector('[data-capture-replay]');
 let request=0,busy=false,last=0,mode='live',owner=null,active=false;
 function allowed(){return typeof suijinAdminNavAllowed==='function'&&suijinAdminNavAllowed()&&!!cloudClient&&!document.hidden&&!document.getElementById('mainPrediction')?.classList.contains('hidden');}
 function clear(){request++;busy=false;last=0;mode='live';body.replaceChildren();status.textContent='管理者専用';root.hidden=true;}
 function add(parent,tag,t){const el=document.createElement(tag);el.textContent=t;parent.append(el);return el;}
 function paint(data){
 body.replaceChildren();
 const names={withdrawal:'欠場',prediction_missing:'予想未保存',conflicting_prediction:'予想重複',odds_missing:'オッズ待ち',odds_error:'オッズ取得失敗',timestamp:'時刻不整合',prediction_after_odds:'予想の時刻が後',incomplete_input:'6艇評価・全120オッズ不足',closed:'締切済み'};
 status.textContent=(data.mode==='replay'?'結果後の再構成比較':'締切前・独立再評価')+'｜'+new Date(data.serverAt).toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo'})+'｜対象 '+data.eligible+'R / '+data.scheduled+'R';
 if(data.summary){const s=data.summary;add(body,'p','比較点数 '+s.points+'点｜万舟 '+s.originalHigh+'本 → '+s.captureHigh+'本（事前・展示後の重複除外）｜回収率 '+(s.originalRoi==null?'—':s.originalRoi.toFixed(1)+'%')+' → '+(s.captureRoi==null?'—':s.captureRoi.toFixed(1)+'%'));}
 const skipped=Object.entries(data.skipped||{}).map(([k,v])=>(names[k]||k)+' '+v).join(' ／ ');if(skipped)add(body,'p',skipped);
 if(!data.rows.length){add(body,'p','現在、締切前情報の揃った対象レースはありません。');return;}
 for(const r of data.rows){
 if(data.mode==='live'&&Date.parse(r.deadline)<=Date.now())continue;
 const section=document.createElement('section');section.className='panel';if(data.mode==='live')section.dataset.deadline=r.deadline;section.style.borderColor='#a855f7';body.append(section);
 add(section,'h4',r.venue+' '+r.raceNo+'R｜'+(r.stage==='pre'?'事前評価':'展示後評価')+'｜'+r.bets.length+'点（'+r.added.length+'点置換）');
 add(section,'p','締切 '+new Date(r.deadline).toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'})+' ／ オッズ '+new Date(r.capturedAt).toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo'}));
 add(section,'p','独立候補：'+r.bets.join(' / '));
 add(section,'p','100倍以上：'+(r.high.map(x=>x.combo+' '+x.odds.toFixed(1)+'倍').join(' / ')||'なし'));
 if(r.result)add(section,'p','結果 '+r.result+' / '+r.payout+'円｜現行 '+(r.original.includes(r.result)?'的中':'不的中')+'／独立 '+(r.bets.includes(r.result)?'的中':'不的中'));
 }
 }
 async function load(next='live'){
 if(!allowed()||busy)return;busy=true;mode=next;const seq=++request,id=cloudUser.id;last=Date.now();status.textContent='共通DBを確認中…';body.replaceChildren();
 try{const {data,error}=await cloudClient.functions.invoke('suijin-manshu-capture-dev-v1',{body:{mode:next}});if(error||!data||data.version!=='man-shu-capture-v1')throw Error('read');
 if(seq!==request||!allowed()||cloudUser.id!==id)return;paint(data);
 }catch(e){if(seq===request&&allowed()){status.textContent='独立予想を取得できません。既存の本線には影響ありません。';body.replaceChildren();}}
 finally{if(seq===request)busy=false;}
 }
 live.onclick=()=>void load('live');replay.onclick=()=>void load('replay');
 function tick(){
 if(!allowed()){if(active)clear();active=false;owner=null;return;}
 if(owner!==cloudUser.id){clear();owner=cloudUser.id;}root.hidden=false;active=true;for(const item of body.querySelectorAll('[data-deadline]'))if(Date.parse(item.dataset.deadline)<=Date.now())item.remove();
 if(mode==='live'&&Date.now()-last>=60000&&!busy)void load();
 }
 setInterval(tick,1000);document.addEventListener('visibilitychange',tick);tick();
})();
