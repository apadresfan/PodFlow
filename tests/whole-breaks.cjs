const test=require('node:test');
const assert=require('node:assert/strict');
require('../universal-ads.js');
const {wholeBreaks}=globalThis.PodFlowUniversal;
const words=[
 'She opened the letter.',
 'Ever wish your groceries arrived on Friday?',
 'You can get your groceries delivered.',
 'Our sponsor offers groceries delivered to your door.',
 'Use code FRIDAY for your first order.',
 'Restrictions apply.',
 'Before the break we were reading the letter.'
];
const rows=words.map((text,i)=>({text,t:i*4,end:i*4+4}));
const seed={start:12,end:20,confidence:'Medium'};
function detect(lines=rows,options={},ranges=[seed]){
 return wholeBreaks(ranges,{complete:true,lines,...options},null,'balanced').map(r=>[r.start,r.end]);
}
test('host read includes the opening question and closing terms',()=>{
 assert.deepEqual(detect(),[[4,24]]);
});
test('a narration line or unresolved audio repair blocks expansion',()=>{
 assert.deepEqual(detect(rows.map((l,i)=>i===2?{...l,text:'She put the letter away.'}:l)),[[12,24]]);
 assert.deepEqual(detect(rows,{repairAttempts:[0]}),[[12,24]]);
});
test('coarse candidate ends at the explicit return to the story',()=>{
 assert.deepEqual(detect(rows,{},[{...seed,end:28}]),[[4,24]]);
});
test('manual ranges keep their exact boundaries',()=>{
 assert.deepEqual(detect(rows,{},[{...seed,confidence:'Manual'}]),[[12,20]]);
});
test('a single broad candidate preserves the story between sponsors',()=>{
 const lines=[...rows,{t:28,end:32,text:'She read it aloud.'},
  {t:32,end:36,text:'Our sponsor makes this program possible.'},
  {t:36,end:40,text:'Sign up today.'}];
 assert.deepEqual(detect(lines,{},[{...seed,end:40}]),[[4,24],[32,40]]);
});
