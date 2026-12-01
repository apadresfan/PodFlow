const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
test('web playback records the issued skip and the observed landing separately',()=>{
 const audio=new EventTarget();
 Object.assign(audio,{src:'episode-a',currentTime:1694,duration:2299});
 const S={current:'a',settings:{adSkip:true}};
 const ctx=vm.createContext({audio,S,adEpisode:'a',adRanges:[{start:1625.1,end:1756}],
  playbackAudioKey:'recording-a',adBypass:null,fmt:String,save(){},statSkip(){},persistPosition(){},adStatus(){},toast(){}});
 const src=fs.readFileSync(require.resolve('../app.js'),'utf8');
 vm.runInContext(src.slice(src.indexOf('function logCommercialSeek'),src.indexOf('function undoCommercial')),ctx);
 ctx.maybeSkipCommercial();
 assert.equal(audio.currentTime,1756);
 assert.equal(S.commercialSeekHistory[0].status,'requested');
 assert.equal(S.commercialSeekHistory[0].landed,null);
 audio.currentTime=1752;
 audio.dispatchEvent(new Event('seeked'));
 assert.equal(S.commercialSeekHistory[1].status,'different landing');
 assert.equal(S.commercialSeekHistory[1].landed,1752);
});
