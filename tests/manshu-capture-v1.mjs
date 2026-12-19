import assert from 'node:assert/strict';
import {capture,compare,COMBOS} from '../supabase/functions/suijin-manshu-capture-dev-v1/capture.mjs';
const odds={};for(const k of COMBOS){const [a,b,c]=k.split('-');((odds[a]??={})[b]??={})[c]=100+Number(a)*10;}
const original=COMBOS.slice(0,6);for(const k of original.slice(1)){const [a,b,c]=k.split('-');odds[a][b][c]=40;}
const scores=[1,2,3,4,5,6].map(lane=>({lane,score:lane*10}));
const out=capture(original,scores,odds);assert.equal(out.bets.length,6);assert.equal(out.added.length,4);assert(out.bets.includes(original[0]));assert.equal(new Set(out.bets).size,6);
for(const h of [1,2,3,4,5,6])assert(out.added.filter(x=>x[0]===String(h)).length<=2);
assert.equal(capture(original,scores.slice(0,5),odds),null);assert.equal(capture(original,scores,{}),null);assert.equal(capture(original,[...scores.slice(0,5),{lane:6,score:null}],odds),null);
assert.deepEqual(capture(original,scores,odds),out);assert.deepEqual(original,COMBOS.slice(0,6));
const result=out.added[0];const summary=compare([{...out,raceKey:'1:1',result,payout:12000},{...out,raceKey:'1:1',result,payout:12000}]);assert.equal(summary.captureHigh,1);assert.equal(summary.captureHit,2);assert.equal(summary.points,12);console.log('capture tests PASS');
