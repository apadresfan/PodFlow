const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8');
function simulate(record){
 let release;
 const ctx=vm.createContext({S:{current:'a',settings:{adSkip:true}},adRecord:record,adEpisode:'a',
  playbackAudioKey:'file',audio:{paused:true,play(){this.paused=false}},toast(){},semanticJob:null,transcriptJob:null,
  autoPrepareAds:()=>new Promise(resolve=>release=resolve)});
 vm.runInContext(source.slice(source.indexOf('let preparedPlayback='),source.indexOf('async function playEpisode(')),ctx);
 const done=ctx.playAfterAnalysis('a');
 return {ctx,done,release};
}
test('first play waits for matching analyzed audio, including episodes with zero ads',async()=>{
 const {ctx,done,release}=simulate({complete:true,audioKey:'file'});
 assert.equal(ctx.audio.paused,true);release();await done;assert.equal(ctx.audio.paused,false);
});
test('failed, mismatched, and abandoned analysis cannot start playback',async()=>{
 for(const record of [null,{complete:false,audioKey:'file'},{complete:true,audioKey:'other'},{complete:true,audioKey:'file'}]){
  const {ctx,done,release}=simulate(record);
  if(record?.complete&&record.audioKey==='file')ctx.S.current='b';
  release();await done;assert.equal(ctx.audio.paused,true);
 }
});
test('covered opening releases playback while the rest of the scan is pending',async()=>{
 const record={audioKey:'file',complete:false,duration:3600,completedChunks:[15]};
 const {ctx,done,release}=simulate(record);
 ctx.adRanges=[];
 vm.runInContext('preparedPlayback.check(adRecord)',ctx);
 assert.equal(ctx.audio.paused,true);
 record.completedChunks.push(0);
 vm.runInContext('preparedPlayback.check(adRecord)',ctx);
 await done;assert.equal(ctx.audio.paused,false);release();
});
