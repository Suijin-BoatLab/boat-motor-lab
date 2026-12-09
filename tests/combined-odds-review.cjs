const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 // Isolate the browser UI from live prediction or account mutations.
 await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort());
 await page.goto('file://'+require('path').resolve('index.html'));
 await page.evaluate(async()=>{
  cloudUser={id:'fixture'};
  const base={race_date:'2026-12-04',engine_version:'standard_v1',points:6,stage:'historical'};
  cloudClient={rpc:async()=>({data:{coverage:[{...base,total:3,captured:2,settled:2}],stats:[{...base,bucket:2,races:2,hits:1,investment:1200,returned:900}]}})};
  document.querySelectorAll('main section').forEach(s=>s.classList.toggle('hidden',s.id!=='shadowCompare'));
  await loadCombinedOddsReview();
 });
 assert.match(await page.locator('#oddsReviewStatus').innerText(),/対象 3件/);
 assert.match(await page.locator('#oddsReviewTable').innerText(),/75.0%/);
 await page.selectOption('#oddsReviewDate','2026-12-04');
 assert.match(await page.locator('#oddsReviewTable').innerText(),/2.0〜2.5未満/);
 await page.selectOption('#oddsReviewStage','ten_minutes_before');
 assert.equal(await page.locator('#oddsReviewDate').inputValue(),'');
 assert.match(await page.locator('#oddsReviewTable').innerText(),/ありません/);
 await page.selectOption('#oddsReviewStage','historical');
 await page.selectOption('#oddsReviewEngine','standard_post_exhibition_v1');
 assert.match(await page.locator('#oddsReviewTable').innerText(),/ありません/);
 await page.selectOption('#oddsReviewPoints','10');
 assert.match(await page.locator('#oddsReviewTable').innerText(),/ありません/);
 await page.evaluate(async()=>{cloudUser=null;await loadCombinedOddsReview()});
 assert.match(await page.locator('#oddsReviewStatus').innerText(),/ログイン後/);
 assert.equal(await page.locator('#oddsReviewTable').innerText(),'');
 console.log('PASS: Chromium mobile UI, filters, totals, missing data, signed-out state');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
