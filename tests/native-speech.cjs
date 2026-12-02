const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
require('../native/native-speech.js');
const {mergeRanges,coveredChunks}=globalThis.PodFlowSpeechMath;
const root=path.join(__dirname,'..');
// Values built inside a vm context have a different Array prototype; compare plain copies.
const plain=x=>JSON.parse(JSON.stringify(x));

test('windows that touch are merged and gaps are kept',()=>{
 assert.deepEqual(mergeRanges([[43.5,85.5],[0,43.5],[130,172]]),[[0,85.5],[130,172]]);
 assert.deepEqual(mergeRanges([[5,5],[NaN,3],null,[2,1]]),[]);
});
test('a 15-second chunk counts only when fully transcribed',()=>{
 const windows=[[0,43.5],[43.5,85.5]];
 assert.deepEqual(coveredChunks(windows,100),[0,15,30,45,60]);
 // A chunk that straddles an untranscribed gap is not done yet.
 assert.deepEqual(coveredChunks([[0,43.5],[130,172]],200),[0,15,135,150]);
});
test('the final short chunk is covered by the final window',()=>{
 assert.deepEqual(coveredChunks([[0,95]],92),[0,15,30,45,60,75,90]);
});
test('a plugin that is not installed leaves Whisper in charge',()=>{
 assert.equal(globalThis.PodFlowNativeSpeech,undefined);
});

test('the app.js patch applies once and still parses',async()=>{
 const {patchSpeech}=await import('../native/speech-patch.mjs');
 const original=fs.readFileSync(path.join(root,'app.js'),'utf8');
 const patched=patchSpeech(original);
 assert.ok(patched.includes('nativeTranscribeJob(job,id,duration)'));
 assert.ok(patched.includes('window.PodFlowNativeSpeech?.cancel()'));
 assert.equal(patched.split('async function nativeTranscribeJob').length,2);
 new vm.Script(patched,{filename:'app.patched.js'});
});
test('a drifting app.js fails the patch instead of silently skipping it',async()=>{
 const {patchSpeech}=await import('../native/speech-patch.mjs');
 const original=fs.readFileSync(path.join(root,'app.js'),'utf8');
 assert.throws(()=>patchSpeech(original.replace('async function repairTranscript(','async function repairTranscriptRenamed(')),/skip whisper repair/);
});

test('a native pass fills the record, resumes cleanly and leaves nothing for Whisper',async()=>{
 const {patchSpeech}=await import('../native/speech-patch.mjs');
 const patched=patchSpeech(fs.readFileSync(path.join(root,'app.js'),'utf8'));
 const source=patched.slice(patched.indexOf('async function nativeTranscribeJob'));
 const calls=[];
 const speech={engine:'Apple on-device speech',mergeRanges,coveredChunks,
  async transcribe(o){
   calls.push({startAt:o.startAt,coverage:o.coverage.map(r=>r.slice())});
   o.onWindow({keepStart:0,keepEnd:43.5,lines:[{t:1,end:4,text:'Welcome to the show.'},{t:40,end:43,text:'Our sponsor is Acme.'}],done:1,total:2});
   o.onWindow({keepStart:43.5,keepEnd:120,lines:[{t:50,end:54,text:'Use code SHOW.'}],done:2,total:2});
   return {cancelled:false,failed:1};
  }};
 const saved=[];
 const context={window:{PodFlowNativeSpeech:speech},S:{current:'ep',episodes:{ep:{url:'https://x/a.mp3'}},settings:{adSkip:true}},audio:{currentTime:61},
  getBlob:async()=>({size:3}),putBlob:async(k,v)=>{saved.push(k)},transcriptKey:id=>'tx:'+id,setAdRecord:(id,r)=>saved.push('ads'),drawTranscript(){},transcriptStatus(){}};
 vm.createContext(context);
 vm.runInContext(source+';globalThis.run=nativeTranscribeJob',context);
 // Old Whisper lines are dropped; the engine change resets the record.
 const job={cancelled:false,record:{source:'AI-generated',lines:[{t:5,text:'old whisper line'}],completedChunks:[0,15]}};
 await context.run(job,'ep',100);
 assert.deepEqual(plain(job.record.lines.map(l=>l.text)),['Welcome to the show.','Our sponsor is Acme.','Use code SHOW.']);
 assert.equal(job.record.engine,'Apple on-device speech');
 assert.deepEqual(plain(job.record.completedChunks),[0,15,30,45,60,75,90]);
 assert.equal(job.record.nativeGaps,1);
 assert.equal(calls[0].startAt,61);
 assert.ok(saved.includes('ads')&&saved.includes('tx:ep'));
 // Resuming sends the transcribed ranges so native skips them.
 await context.run(job,'ep',100);
 assert.deepEqual(plain(calls[1].coverage),[[0,120]]);
 // A lost opening must be left pending for the Whisper worker.
 job.record.coverage=[[45,100]];
 speech.transcribe=async()=>({cancelled:false,failed:1});
 assert.equal(await context.run(job,'ep',100),true);
 assert.deepEqual(plain(job.record.completedChunks),[45,60,75,90]);
 // Cancelling stops without marking the episode finished.
 const stopped={cancelled:false,record:{source:'AI-generated',lines:[],completedChunks:[]}};
 speech.transcribe=async()=>{stopped.cancelled=true;return {cancelled:true}};
 await assert.rejects(context.run(stopped,'ep',100),/Cancelled/);
});

test('the native download patch applies once, parses, and reports the real read error',async()=>{
 const {patchDownload}=await import('../native/download-patch.mjs');
 const original=fs.readFileSync(path.join(root,'app.js'),'utf8');
 const patched=patchDownload(original);
 new vm.Script(patched,{filename:'app.download.js'});
 assert.ok(patched.includes("fs.readFile({path,directory:'CACHE'})"));
 assert.throws(()=>patchDownload(original.replace("Native recording could not be read","Native recording unreadable")),/Native download patch matched 0 times/);
});

test('when the web view cannot fetch the cached file, the Filesystem fallback rebuilds the exact bytes',async()=>{
 const {patchDownload}=await import('../native/download-patch.mjs');
 const patched=patchDownload(fs.readFileSync(path.join(root,'app.js'),'utf8'));
 const source=patched.slice(patched.indexOf('async function nativeEpisodeBlob'),patched.indexOf('\nasync function performDownload'));
 // Larger than one 262144-character slice, with every byte value present.
 const bytes=Uint8Array.from({length:400001},(_,i)=>(i*7+i%251)&255);
 const base64=Buffer.from(bytes).toString('base64');
 const fetched=[];
 const make=(readFile)=>{
  const Plugins={
   Filesystem:{getUri:async()=>({uri:'file:///cache/x.mp3'}),stat:async()=>({size:bytes.length}),readFile,deleteFile:async()=>{}},
   FileTransfer:{addListener:async()=>({remove:async()=>{}}),downloadFile:async()=>{}}};
  const context={window:{Capacitor:{Plugins,convertFileSrc:u=>'capacitor://localhost/_capacitor_file_'+u}},
   downloadProgress:{},S:{current:null},adStatus(){},TextDecoder,Blob,Uint8Array,atob,Date,Math,
   fetch:async u=>{fetched.push(u);return {ok:false,status:0}}};
  vm.createContext(context);vm.runInContext(source+';globalThis.run=nativeEpisodeBlob',context);return context;
 };
 const ok=await make(async()=>({data:base64})).run('https://x/a.mp3','ep');
 assert.deepEqual(Buffer.from(await ok.arrayBuffer()),Buffer.from(bytes));
 assert.equal(fetched.length,1);
 // A prefixed data URL is tolerated.
 const prefixed=await make(async()=>({data:'data:audio/mpeg;base64,'+base64})).run('https://x/a.mp3','ep');
 assert.equal(prefixed.size,bytes.length);
 // Both failures show up in the message.
 await assert.rejects(make(async()=>{throw Error('Plugin broke')}).run('https://x/a.mp3','ep'),/HTTP 0; fallback: Plugin broke/);
});
