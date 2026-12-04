const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../app.js','utf8');

function loadHelpers(){
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('function knownNames'),source.indexOf('async function generateTranscript')),c);
 c.S={episodes:{ep1:{title:'MURDERED: Kenia Monge',show:'sh1',notes:'<p>Hosted by Ashley Flowers with Brit Prawat. The story of Kenia Monge and Travis Forbes.</p>'}},
      shows:{sh1:{title:'Crime Junkie'}}};
 return c;
}

test('knownNames builds a spelling dictionary from the episode title and notes',()=>{
 const c=loadHelpers();
 const keys=JSON.parse(JSON.stringify(c.knownNames('ep1').map(d=>d.key)));
 assert.ok(keys.includes('kenia monge'),'title name included');
 assert.ok(keys.includes('ashley flowers'),'notes name included');
 assert.ok(keys.includes('travis forbes'),'notes name included');
 assert.ok(!keys.includes('crime junkie'),'show title excluded');
});

test('repairTranscriptText fixes garbled names and leaves correct or different names alone',()=>{
 const c=loadHelpers();
 const dict=[{name:'Kenia Monge',key:'kenia monge'},{name:'Bethany Decker',key:'bethany decker'}];
 assert.equal(c.repairTranscriptText('Kenya Monhe was nineteen years old.',dict),'Kenia Monge was nineteen years old.');
 assert.equal(c.repairTranscriptText('He saw Kenya Monhe.',dict),'He saw Kenia Monge.','trailing period preserved');
 assert.equal(c.repairTranscriptText('Bethany Dekker smiled at her friends.',dict),'Bethany Decker smiled at her friends.');
 assert.equal(c.repairTranscriptText('Kenia Monge spoke to reporters.',dict),'Kenia Monge spoke to reporters.','already correct: unchanged');
 assert.equal(c.repairTranscriptText('Kenya Moore attended the party.',dict),'Kenya Moore attended the party.','a different person: unchanged');
 assert.equal(c.repairTranscriptText('the weather in denver is nice today',dict),'the weather in denver is nice today','no capitalized names: unchanged');
});

test('transcription slices overlap by 3s and lines in the overlap tail are left to the next chunk',()=>{
 assert.ok(source.includes('const end=Math.min(duration,start+chunkSize+3);'),'chunk audio extends 3s past its boundary');
 assert.ok(source.includes('start+chunkSize>=duration||l.t<start+chunkSize'),'tail lines dropped except on the final chunk');
 assert.ok(source.includes('repairTranscriptText(l.text,nameDict)'),'generated lines are name-repaired before storing');
 assert.ok(source.includes('const dict=knownNames(id);if(dict.length)rec.lines=rec.lines.map'),'stored transcripts are name-repaired when read back');
});

test('speech engine and whisper-base model are bundled locally (no CDN, no tiny model)',()=>{
 const fs2=require('node:fs');
 const worker=fs2.readFileSync(__dirname+'/../transcribe-worker.js','utf8');
 assert.ok(worker.includes("import('./vendor/transformers.js')"),'worker imports the local engine');
 assert.ok(worker.includes("'whisper-base.en'"),'worker uses whisper-base.en');
 assert.ok(worker.includes('allowRemoteModels=false'),'remote models are off');
 assert.ok(!worker.includes('cdn.jsdelivr.net')&&!worker.includes('whisper-tiny'),'no CDN import and no tiny model remain');
 const adw=fs2.readFileSync(__dirname+'/../ad-worker.js','utf8');
 assert.ok(adw.includes("import('./vendor/transformers.js')"),'ad worker uses the local engine too');
 const prep=fs2.readFileSync(__dirname+'/../native/prepare.mjs','utf8');
 assert.ok(prep.includes("'vendor'")&&prep.includes("'models'"),'native prepare bundles vendor/ and models/');
 const big=(rel,min)=>{const st=fs2.statSync(__dirname+'/../'+rel);assert.ok(st.size>min,rel+' is present ('+st.size+' bytes)')};
 big('vendor/transformers.js',2_000_000);
 big('vendor/ort-wasm-simd-threaded.jsep.wasm',20_000_000);
 big('models/whisper-base.en/onnx/encoder_model_quantized.onnx',20_000_000);
 big('models/whisper-base.en/onnx/decoder_model_merged_quantized.onnx',50_000_000);
 big('models/whisper-base.en/tokenizer.json',2_000_000);
 assert.ok(source.includes('transcribe-worker.js?v=16'),'app busts the worker cache');
});

test('the ONNX glue is served under a .js name (Capacitor iOS has no .mjs MIME type)',()=>{
 const fs3=require('node:fs'),crypto=require('node:crypto');
 const hash=f=>crypto.createHash('sha256').update(fs3.readFileSync(__dirname+'/../'+f)).digest('hex');
 assert.equal(hash('vendor/ort-wasm-simd-threaded.jsep.js'),hash('vendor/ort-wasm-simd-threaded.jsep.mjs'),'the .js copy is byte-identical to the .mjs original');
 for(const w of ['transcribe-worker.js','ad-worker.js']){
  const src=fs3.readFileSync(__dirname+'/../'+w,'utf8');
  assert.ok(src.includes("mjs:vendorBase+'ort-wasm-simd-threaded.jsep.js'"),w+' points the glue import at the .js copy');
  assert.ok(src.includes("wasm:vendorBase+'ort-wasm-simd-threaded.jsep.wasm'"),w+' points at the local wasm');
  assert.ok(src.includes("new URL('./vendor/',self.location.href).href"),w+' anchors asset paths at the worker location (absolute URLs)');
 }
});

test('knownNames does not learn names across sentence boundaries',()=>{
 const c=loadHelpers();
 c.S={episodes:{ep1:{title:'MISSING: Bethany Decker',show:'sh1',notes:'<p>Bethany Decker. She was last seen near Ashburn. Her husband Emile Decker spoke to reporters.</p>'}},
      shows:{sh1:{title:'Crime Junkie'}}};
 const keys=JSON.parse(JSON.stringify(c.knownNames('ep1').map(d=>d.key)));
 assert.ok(keys.includes('bethany decker'),'the real name is learned');
 assert.ok(keys.includes('emile decker'),'a later name is learned');
 assert.ok(!keys.includes('decker she'),'no cross-sentence dictionary entry');
 assert.ok(!keys.some(k=>k.endsWith(' she')),'no entry glued to the next sentence');
});

test('automatic transcription defers to playback and resumes on pause',()=>{
 const gt=source.slice(source.indexOf('async function generateTranscript'),source.indexOf('let detailId'));
 assert.ok(gt.includes("if(automatic&&S.current===id&&audio.src&&!audio.paused){adScanPending=true;"),'automatic start defers while the episode plays');
 assert.ok(gt.indexOf('adScanPending=true')<gt.indexOf('const job={'),'the deferral happens before any job state or decoding');
 assert.ok(gt.includes("while(!job.cancelled&&S.current===id&&audio.src&&!audio.paused)"),'the chunk loop holds while the episode plays');
 assert.ok(gt.includes('setTimeout(r,2000)'),'the hold re-checks every 2 seconds');
 assert.ok(source.includes("audio.addEventListener('pause',resumeDeferredScan)"),'a pause resumes the deferred scan');
 assert.ok(source.includes("audio.addEventListener('ended',resumeDeferredScan)"),'episode end resumes the deferred scan');
 assert.ok(source.includes('function resumeDeferredScan()'),'the resume helper exists');
});

test('every automatic ad analysis stage defers to playback, not just transcription',()=>{
 assert.ok(source.includes('function playbackBusy(id)'),'a shared playback check exists');
 const scan=source.slice(source.indexOf('async function prepareAdScan'),source.indexOf('function toggleAdSkip'));
 assert.ok(scan.includes("if(rec?.complete){if(playbackBusy(id)){adScanPending=true;"),'completed-record analysis defers while the episode plays');
 const sem=source.slice(source.indexOf('async function analyzeSemantic'),source.indexOf('function corruptAdText'));
 assert.ok(sem.includes('while(!job.cancelled&&playbackBusy(id))'),'the AI classifier holds during playback');
 const uni=source.slice(source.indexOf('async function loadUniversalProfile'),source.indexOf('function rememberAudioAd'));
 assert.ok(uni.includes('while(playbackBusy(id)&&universalTask===task)'),'acoustic profiling holds during playback');
 const rep=source.slice(source.indexOf('async function repairTranscript'),source.indexOf('async function analyzeCompletedRecord'));
 assert.ok(rep.includes('while(!job.cancelled&&playbackBusy(id))'),'transcript repair holds during playback');
});

test('loudness computes a per-episode Voice Boost gain from the acoustic profile',()=>{
 const c=vm.createContext({});c.self=c;
 vm.runInContext(fs.readFileSync(__dirname+'/../universal-ads.js','utf8'),c);
 const U=c.PodFlowUniversal;
 assert.ok(typeof U.loudness==='function','loudness is exported');
 const prof=(db,peakDb)=>{const frames=Array.from({length:120},()=>[db,0,0,0]);const fine=Array.from({length:600},()=>{const a=Array(9).fill(0);a[0]=db;a[8]=Math.pow(10,(peakDb-db)/20);return a});return{frames,fine}};
 assert.equal(U.loudness(prof(-19,-3)).gainDb,0,'an on-target episode needs no gain');
 assert.equal(U.loudness(prof(-27,-20)).gainDb,8,'a quiet episode is boosted toward the target');
 assert.equal(U.loudness(prof(-27,-9)).gainDb,7,'the peak ceiling trims the boost');
 assert.equal(U.loudness(prof(-31,-25)).gainDb,12,'boost is capped at +12 dB');
 assert.equal(U.loudness(prof(-13,-1)).gainDb,-6,'a loud episode is turned down');
 assert.equal(U.loudness(null),null,'no profile, no measurement');
 assert.equal(U.loudness({frames:[]}),null,'empty profile, no measurement');
});

test('Voice Boost wiring: setting, deferred measurement, native tap control',()=>{
 assert.ok(source.includes("S.settings.voiceBoost!==false?'checked':''"),'the Settings toggle defaults on for existing users');
 assert.ok(source.includes("if(k==='voiceBoost')"),'changing the setting re-applies the boost');
 assert.ok(source.includes('async function prepareVoiceBoost(id)'),'the measurement entry point exists');
 assert.ok(source.includes('if(playbackBusy(id)){boostPending=true;return}'),'measurement defers while the episode plays');
 assert.ok(source.includes("putBlob('boost:'+id"),'the measured gain is stored per recording');
 assert.ok(source.includes('prepareVoiceBoost(id);if(S.settings.adSkip'),'playback applies or schedules the boost');
 assert.ok(source.includes('if(boostPending)prepareVoiceBoost(S.current)'),'a pause resumes the measurement');
 const facade=fs.readFileSync(__dirname+'/../native/native-audio.js','utf8');
 assert.ok(facade.includes('target.nativeBoost='),'the native facade exposes nativeBoost');
 assert.ok(facade.includes('plugin.setBoost({db:boostDb})'),'the facade re-applies the boost to each new episode');
 const swift=fs.readFileSync(__dirname+'/../native/PodFlowAudioPlugin.swift','utf8');
 assert.ok(swift.includes('"setBoost"'),'the plugin registers setBoost');
 assert.ok(swift.includes('MTAudioProcessingTapCreate'),'the plugin builds the audio tap');
 assert.ok(swift.includes('audioTapProcessor'),'the tap is attached through an audio mix');
 assert.ok(swift.includes('func setBoost'),'the plugin handles setBoost');
});

test('transcriptRepairChunks flags a ~90-second hole for repair (ceiling raised to 3 minutes)',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function corruptAdText'),source.indexOf('function validRepairRows')),c);
 const rec={duration:3600,lines:[
  {t:207,end:222,text:'Missing and Murdered I am all about the work that she is doing. So when I heard her podcast that highlights'},
  {t:300,end:312,text:'I was going to say the royal mounted police did not take it seriously at all.'},
  {t:318,end:330,text:'The family had been calling the detachment for days with no response from anyone.'},
 ],repairAttempts:[],repairSuccess:[]};
 const chunks=c.transcriptRepairChunks(rec);
 assert.ok(chunks.includes(225)&&chunks.includes(285),'the hole between 3:27 and 5:00 is flagged for re-transcription: '+chunks.join(','));
 assert.ok(!chunks.includes(315),'normal tight spacing between later lines is not flagged');
 const wide={duration:3600,lines:[
  {t:0,end:8,text:'Welcome back to the show everyone, we have a really great episode for you today.'},
  {t:212,end:220,text:'After that long musical interlude we are back with the story of what happened next.'},
 ],repairAttempts:[],repairSuccess:[]};
 assert.equal(c.transcriptRepairChunks(wide).length,0,'a gap beyond 3 minutes (a real interlude) is still left alone');
});
