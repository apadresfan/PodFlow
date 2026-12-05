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

test('wide repair retries a damaged chunk as one 30s window and keeps overlapping lines',async()=>{
 const c=vm.createContext({setTimeout,clearTimeout});
 vm.runInContext(source.slice(source.indexOf('function corruptAdText'),source.indexOf('async function repairTranscript')),c);
 c.fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
 c.transcriptStatus=()=>{};c.knownNames=()=>[];c.repairTranscriptText=t=>t;
 c.S={current:'ep1'};c.playbackAudioKey='k1';
 const dur=400,rate=16000;
 const decoded={sampleRate:rate,duration:dur,length:dur*rate};
 const channels=[new Float32Array(dur*rate)];
 const seen=[];
 const job={cancelled:false,worker:{postMessage(msg){seen.push({offset:msg.offset,len:msg.samples.length});const off=msg.offset;const reply=off<210?[
   {t:off+5,end:off+16,text:'So when I heard her podcast that highlights these stories of indigenous people'},
   {t:off+17.5,end:off+24,text:'whose cases have been so poorly handled by the system'},
   {t:off+24.5,end:off+31,text:'I finally understood why this story got so little attention'},
 ]:[
   {t:off+5,end:off+11,text:'Amber flew from her hometown to the city of Edmonton that weekend'},
   {t:off+12,end:off+18,text:'with her fourteen month old son and a female friend of hers'},
   {t:off+19,end:off+26,text:'She told her mother she just wanted to get away for the weekend'},
 ];job.worker.onmessage({data:{lines:reply}})}}};
 const out=await c.transcribeRepairWide(job,'ep1','k1',decoded,channels,225,240,217.5);
 assert.equal(seen.length,1,'one worker call per damaged chunk');
 assert.equal(seen[0].offset,217.5,'the window starts 7.5s before a continuation chunk');
 assert.equal(seen[0].len,480000,'the window is a full 30 seconds of samples');
 assert.ok(out.length>=2,'recovered lines are returned');
 assert.ok(out.every(l=>l.t<240&&(l.end??l.t+5)>225),'every kept line overlaps the damaged chunk');
 const out2=await c.transcribeRepairWide(job,'ep1','k1',decoded,channels,210,225,195);
 assert.equal(seen[1].offset,195,'a run-start chunk window starts 15s before it');
 assert.ok(out2.some(l=>l.t===200),'a line starting before the chunk but ending inside it is kept whole');
});
test('wide repair leaves a genuinely empty gap empty',async()=>{
 const c=vm.createContext({setTimeout,clearTimeout});
 vm.runInContext(source.slice(source.indexOf('function corruptAdText'),source.indexOf('async function repairTranscript')),c);
 c.fmt=t=>String(t);c.transcriptStatus=()=>{};c.knownNames=()=>[];c.repairTranscriptText=t=>t;
 c.S={current:'ep1'};c.playbackAudioKey='k1';
 const dur=400,rate=16000,decoded={sampleRate:rate,duration:dur,length:dur*rate},channels=[new Float32Array(dur*rate)];
 const silent={cancelled:false,worker:{postMessage(){silent.worker.onmessage({data:{lines:[{t:217.5,text:''}]}})}}};
 assert.equal((await c.transcribeRepairWide(silent,'ep1','k1',decoded,channels,225,240,217.5)).length,0,'silence in, nothing out');
 const sparse={cancelled:false,worker:{postMessage(){sparse.worker.onmessage({data:{lines:[{t:230,end:233,text:'um uh yeah'}]}})}}};
 assert.equal((await c.transcribeRepairWide(sparse,'ep1','k1',decoded,channels,225,240,217.5)).length,0,'a few stray words stay below the 8-word bar');
});
test('mergeRepairLines replaces the seam line instead of duplicating it',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function corruptAdText'),source.indexOf('async function repairTranscript')),c);
 const old=[{t:201.48,end:207.16,text:'before'},{t:207.16,end:212.92,text:'old seam line'},{t:300,end:304.04,text:'after'}];
 const rep=[{t:207.16,end:213.5,text:'repaired seam line'},{t:213.5,end:220,text:'recovered words here'}];
 const merged=c.mergeRepairLines(old,rep,210,225);
 assert.equal(merged.filter(l=>l.t===207.16).length,1,'the seam line appears exactly once');
 assert.equal(merged.find(l=>l.t===207.16).text,'repaired seam line','the repaired version wins');
 assert.ok(merged.some(l=>l.text==='before')&&merged.some(l=>l.text==='after'),'neighbouring lines are untouched');
});

test('smartRewindSeconds scales the rewind with the pause length',()=>{
 const c=vm.createContext({audio:{addEventListener(){}}});
 vm.runInContext(source.slice(source.indexOf('function smartRewindSeconds'),source.indexOf('let detailMentions')),c);
 assert.equal(c.smartRewindSeconds(0),0);
 assert.equal(c.smartRewindSeconds(59),0,'under a minute: no rewind');
 assert.equal(c.smartRewindSeconds(60),5);
 assert.equal(c.smartRewindSeconds(599),5);
 assert.equal(c.smartRewindSeconds(600),10);
 assert.equal(c.smartRewindSeconds(3599),10);
 assert.equal(c.smartRewindSeconds(3600),15);
 assert.equal(c.smartRewindSeconds(21599),15);
 assert.equal(c.smartRewindSeconds(21600),30);
 assert.equal(c.smartRewindSeconds(86400*3),30,'the rewind caps at 30 seconds');
 assert.equal(c.smartRewindSeconds(NaN),0);
});
test('smart rewind wiring: positions carry a timestamp, cold resume rewinds, explicit jumps do not',()=>{
 assert.ok(source.includes('positionAt:{}'),'state stores position timestamps');
 assert.ok(source.includes('S.positionAt[S.current]=Date.now()'),'persistPosition stamps the save time');
 const peStart=source.indexOf('async function playEpisode');
 const pe=source.slice(peStart,source.indexOf('function togglePlay',peStart));
 assert.ok(pe.includes('at==null')&&pe.includes('smartRewindSeconds'),'playEpisode rewinds only implicit resumes');
 assert.ok(pe.includes('pauseStamp=null'),'a fresh load clears the pause stamp');
 assert.ok(source.includes("setSetting('smartRewind'"),'Settings has the Smart rewind toggle');
});

test('encodeWav writes a valid 16-bit PCM WAV for the clip samples',async()=>{
 const c=vm.createContext({Blob});
 vm.runInContext(source.slice(source.indexOf('function encodeWav'),source.indexOf('function followTranscript')),c);
 const blob=c.encodeWav(new Float32Array([0,0.5,-0.5,1,-1]),16000);
 assert.equal(blob.size,44+10,'header plus two bytes per sample');
 const buf=Buffer.from(await blob.arrayBuffer());
 assert.equal(buf.toString('ascii',0,4),'RIFF');
 assert.equal(buf.readUInt32LE(4),36+10,'RIFF chunk size covers header and data');
 assert.equal(buf.toString('ascii',8,12),'WAVE');
 assert.equal(buf.readUInt32LE(24),16000,'sample rate recorded');
 assert.equal(buf.readUInt16LE(34),16,'16-bit samples');
 assert.equal(buf.readInt16LE(44),0);
 assert.equal(buf.readInt16LE(46),16383,'+0.5 lands at half scale');
 assert.equal(buf.readInt16LE(48),-16384,'-0.5 lands at negative half scale');
 assert.equal(buf.readInt16LE(50),32767,'+1 clamps at full scale');
});
test('clipRange includes the last line whole and caps clips at five minutes',()=>{
 const c=vm.createContext({Blob,audio:{addEventListener(){}}});
 vm.runInContext(source.slice(source.indexOf('function encodeWav'),source.indexOf('function followTranscript')),c);
 const lines=[{t:100},{t:130},{t:165},{t:200}];
 const r=c.clipRange(lines,100,165);
 assert.equal(r.start,100);
 assert.equal(r.end,200,'the end is the next line start, so the tapped end line is included whole');
 assert.equal(c.lineEndTime(lines,200),210,'the final line gets a ten second tail');
 const big=c.clipRange([{t:0},{t:400},{t:800}],0,400);
 assert.equal(big.dur,300,'clips cap at five minutes');
 assert.equal(c.clipRange(lines,NaN,100),null,'bad input makes no clip');
});
test('clip UI wiring: transcript lines route taps and the tools offer clip mode',()=>{
 assert.ok(source.includes('id="txClipBar"'),'the transcript view has a clip bar');
 assert.ok(source.includes('onclick="transcriptLineTap('),'line taps route through the clip-aware dispatcher');
 assert.ok(source.includes('function shareClip('),'the clip share path exists');
});

test('learnShowSpeed remembers a speed chosen during playback for that show only',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function learnShowSpeed'),source.indexOf('function cyclePlaybackSpeed')),c);
 c.audio={src:'episode.mp3'};
 c.S={current:'ep1',episodes:{ep1:{show:'sh1'},epL:{show:'local'}},shows:{sh1:{title:'Crime Junkie',settings:{intro:20}}}};
 c.save=()=>{};
 assert.equal(c.learnShowSpeed(1.5),'Crime Junkie','it reports the show it learned for');
 assert.equal(c.S.shows.sh1.settings.speed,1.5,'the speed is stored on the show');
 assert.equal(c.S.shows.sh1.settings.intro,20,'other show settings are untouched');
 c.S.current='epL';
 assert.equal(c.learnShowSpeed(2),null,'local audio has no show to learn for');
 c.audio={src:''};
 c.S.current='ep1';
 assert.equal(c.learnShowSpeed(2),null,'nothing loaded: no learning (that path sets the global default)');
 assert.ok(source.includes('const lt=learnShowSpeed(v);if(lt)toast('),'both speed controls route through the learner');
});

test('the ad model is self-hosted: the ad worker loads locally and never remotely',()=>{
 const w=fs.readFileSync(__dirname+'/../ad-worker.js','utf8');
 assert.ok(w.includes('env.allowLocalModels=true'),'local models allowed');
 assert.ok(w.includes('env.allowRemoteModels=false'),'remote models forbidden — no Hugging Face fetch');
 assert.ok(w.includes("env.localModelPath='./models/'"),'models resolve from the bundled models folder');
 assert.ok(w.includes("'mobilebert-uncased-mnli'"),'the bundled model id is used');
 assert.ok(!w.includes('Xenova/'),'the remote hub id is gone');
 const t=fs.readFileSync(__dirname+'/../transcribe-worker.js','utf8');
 assert.ok(t.includes('env.allowRemoteModels=false'),'the speech worker is local-only too');
});

test('genChunkCovered: a 30s chunk needs both 15s halves, so old transcripts resume safely',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function genChunkCovered'),source.indexOf('async function generateTranscript')),c);
 const rec={completedChunks:[0,15,30,1500]};
 assert.equal(c.genChunkCovered(rec,0,30,1800),true,'both halves present: covered');
 assert.equal(c.genChunkCovered(rec,30,30,1800),false,'second half (45) missing: NOT covered — the hole is re-transcribed, never skipped');
 assert.equal(c.genChunkCovered(rec,60,30,1800),false,'nothing present: not covered');
 assert.equal(c.genChunkCovered({completedChunks:[0]},0,30,1800),false,'first half only: not covered');
 assert.equal(c.genChunkCovered({completedChunks:[1800]},1800,30,1810),true,'the final short window needs only its own marker');
 assert.ok(source.includes('const chunkSize=30;'),'generation now transcribes in 30-second chunks');
 assert.ok(source.includes('!genChunkCovered(job.record,t,chunkSize,duration)'),'the pending list is coverage-aware');
});

test('analyzeCompletedRecord classifies ads BEFORE repair, and defers repair while an engine is busy',async()=>{
 const slice=source.slice(source.indexOf('async function analyzeCompletedRecord'),source.indexOf('async function retryTranscriptRepair'));
 const order=[];
 const c=vm.createContext({S:{current:'ep',settings:{adSkip:true}},playbackAudioKey:'k',semanticJob:null,transcriptJob:null,adScanPending:false,audio:{addEventListener(){}}});
 c.loadUniversalProfile=async()=>{order.push('profile')};
 c.analyzeSemantic=()=>{order.push('semantic')};
 c.repairTranscript=()=>{order.push('repair')};
 vm.runInContext(slice,c);
 await c.analyzeCompletedRecord('ep',{audioKey:'k'});
 assert.deepEqual(order,['profile','semantic','repair'],'semantic analysis runs before repair — Skip Ads no longer waits behind the repair queue');
 order.length=0;c.adScanPending=false;
 c.analyzeSemantic=()=>{order.push('semantic');c.semanticJob={id:'ep'}};
 await c.analyzeCompletedRecord('ep',{audioKey:'k'});
 assert.deepEqual(order,['profile','semantic'],'repair does not start while the classifier is running');
 assert.equal(c.adScanPending,true,'the deferred-scan path is armed to retry the pipeline later');
});

test('prepCandidates: Up Next first, then newest downloads; played and undownloaded excluded',()=>{
 const c=vm.createContext({});
 const pcStart=source.indexOf('function prepCandidates');
 vm.runInContext(source.slice(pcStart,source.indexOf("audio.addEventListener('pause'",pcStart)),c);
 c.S={queue:['e2','e1'],episodes:{
   e1:{id:'e1',url:'https://x/1.mp3',date:100},e2:{id:'e2',url:'https://x/2.mp3',date:300},
   e3:{id:'e3',url:'https://x/3.mp3',date:200},e4:{id:'e4',url:'https://x/4.mp3',date:400},
   e5:{id:'e5',url:'',date:500}},
  downloads:{e1:{},e2:{},e3:{},e4:{}},played:{e4:1}};
 assert.equal(c.prepCandidates().join(','),'e2,e1,e3','queue order wins, then newest first; e4 is played, e5 is not downloaded');
});

test('prepQueue transcribes waiting downloads in order, only while paused, and stops after a failure',async()=>{
 const c=vm.createContext({audio:{src:'',paused:true,addEventListener(){}},transcriptJob:null});
 const pqStart=source.indexOf('let prepRunning');
 vm.runInContext(source.slice(pqStart,source.indexOf("audio.addEventListener('pause'",pqStart)),c);
 const store={};
 c.S={settings:{autoPrepare:true},queue:[],episodes:{a:{id:'a',url:'https://x/a',date:2},b:{id:'b',url:'https://x/b',date:1}},downloads:{a:{},b:{}},played:{}};
 c.storedTranscript=async id=>store[id]||null;
 const calls=[];
 c.generateTranscript=async id=>{calls.push(id);store[id]={complete:true,source:'AI-generated'}};
 await c.prepQueue();
 assert.deepEqual(calls,['a','b'],'both waiting episodes prepared, newest first');
 calls.length=0;
 await c.prepQueue();
 assert.deepEqual(calls,[],'completed transcripts are skipped on the next run');
 c.audio={src:'ep.mp3',paused:false,addEventListener(){}};
 delete store.a;delete store.b;
 await c.prepQueue();
 assert.deepEqual(calls,[],'nothing is prepared while an episode is playing');
 c.audio={src:'',paused:true,addEventListener(){}};
 c.generateTranscript=async id=>{calls.push(id);store[id]={complete:false,source:'AI-generated'}};
 await c.prepQueue();
 assert.deepEqual(calls,['a'],'a prep that does not complete stops the run instead of burning through the list');
 assert.ok(source.includes("autoPrepare:false"),'the setting exists and defaults off');
 assert.ok(source.includes("settingCheck('Auto-download & prepare new episodes','autoPrepare')"),'the Settings toggle is wired');
 assert.ok(source.includes('S.settings.autoPrepare&&newIds.length'),'refreshes auto-download new episodes when the setting is on');
});

test('nextPrepTarget mirrors Next episode: queue head first, then next in the show',()=>{
 const c=vm.createContext({});
 const ntStart=source.indexOf('function nextPrepTarget');
 vm.runInContext(source.slice(ntStart,source.indexOf("audio.addEventListener('pause'",ntStart)),c);
 c.S={current:'cur',queue:['q1','q2'],episodes:{
   cur:{id:'cur',show:'sh',date:100,url:'https://x/cur'},
   q1:{id:'q1',show:'other',date:50,url:'https://x/q1'},
   q2:{id:'q2',show:'other',date:60,url:'https://x/q2'},
   n1:{id:'n1',show:'sh',date:200,url:'https://x/n1'},
   n2:{id:'n2',show:'sh',date:300,url:'https://x/n2'}},
  downloads:{q2:{},n1:{},n2:{}},played:{n1:1}};
 assert.equal(c.nextPrepTarget(),'q2','the first downloaded, unplayed queue entry wins (q1 is not downloaded)');
 c.S.queue=[];
 assert.equal(c.nextPrepTarget(),'n2','with an empty queue: next in the show, skipping the played n1');
 c.S.played={n1:1,n2:1};
 assert.equal(c.nextPrepTarget(),null,'nothing eligible: no target');
});

test('prepNextDuringPlayback prepares the next episode only while something is playing',async()=>{
 const c=vm.createContext({audio:{src:'cur.mp3',paused:false,addEventListener(){}},transcriptJob:null,prepRunning:false,prepJobId:null,prepAnchorId:null});
 const ntStart=source.indexOf('function nextPrepTarget');
 vm.runInContext(source.slice(ntStart,source.indexOf("audio.addEventListener('pause'",ntStart)),c);
 c.S={settings:{autoPrepare:true},current:'cur',queue:['nxt'],episodes:{cur:{id:'cur',show:'sh',date:1,url:'https://x/c'},nxt:{id:'nxt',show:'sh',date:2,url:'https://x/n'}},downloads:{nxt:{}},played:{}};
 c.storedTranscript=async()=>null;
 const calls=[];
 c.generateTranscript=async id=>{calls.push(id)};
 await c.prepNextDuringPlayback();
 assert.deepEqual(calls,['nxt'],'the next episode is transcribed during playback');
 assert.equal(c.prepAnchorId,null,'the anchor is released when the job ends');
 c.audio={src:'cur.mp3',paused:true,addEventListener(){}};
 await c.prepNextDuringPlayback();
 assert.deepEqual(calls,['nxt'],'paused: the during-playback runner stays out (the idle queue owns that case)');
 c.audio={src:'cur.mp3',paused:false,addEventListener(){}};
 c.storedTranscript=async()=>({complete:true,source:'AI-generated'});
 await c.prepNextDuringPlayback();
 assert.deepEqual(calls,['nxt'],'an already-transcribed next episode is not redone');
 assert.ok(source.includes('S.current!==prepAnchorId'),'resuming the same episode does not cancel its next-episode prep');
});

test('transcribeWithApple uses the native engine when available and falls back cleanly',async()=>{
 const c=vm.createContext({transcriptStatus(){},fmt:s=>s+'s'});
 vm.runInContext(source.slice(source.indexOf('let appleSpeechDead'),source.indexOf('function genChunkCovered')),c);
 c.window={};
 assert.equal(await c.transcribeWithApple('ep',{size:10}),null,'no native bridge (web version): Whisper path');
 let removed=null;
 c.window={PodFlowNativeSpeech:{
  available:async()=>({available:true}),
  writeFile:async()=>'file:///tmp/ep.mp3',
  transcribe:async()=>({duration:1800,lines:[{t:0,end:4.5,text:' Hello there '},{t:5,end:9,text:'Second line'}]}),
  removeFile:async u=>{removed=u}
 }};
 const res=await c.transcribeWithApple('ep',{size:10});
 assert.equal(res.duration,1800,'duration comes from the native engine');
 assert.equal(res.lines.length,2,'timestamped lines are mapped into the transcript format');
 assert.equal(res.lines[0].end,4.5);
 assert.equal(removed,'file:///tmp/ep.mp3','the temp file is cleaned up');
 c.window.PodFlowNativeSpeech.transcribe=async()=>{throw Error('unsupported')};
 assert.equal(await c.transcribeWithApple('ep',{size:10}),null,'a native failure returns null so the caller falls back to Whisper');
 assert.equal(await c.transcribeWithApple('ep',{size:10}),null,'after a failure the engine is not retried endlessly this session');
});

test('Apple Speech wiring: generateTranscript tries it first, Swift and facade expose it',()=>{
 assert.ok(source.includes('const ar=await transcribeWithApple(id,blob)'),'generation attempts the Apple path');
 assert.ok(source.includes('if(!appleDone){'),'the Whisper loop is skipped when Apple Speech succeeded');
 assert.ok(source.includes('Transcribed with Apple Speech.'),'the transcript source is reported honestly');
 const swift=fs.readFileSync(__dirname+'/../native/PodFlowAudioPlugin.swift','utf8');
 assert.ok(swift.includes('SpeechTranscriber')&&swift.includes('attributeOptions:[.audioTimeRange]'),'the plugin uses SpeechAnalyzer with explicit options (the GM SDK has no offlineTranscription preset)');
 assert.ok(swift.includes('#available(iOS 26, *)'),'the native path is gated on iOS 26');
 assert.ok(swift.includes('"transcribeFile"')&&swift.includes('"speechAvailable"'),'the plugin methods are registered');
 const facade=fs.readFileSync(__dirname+'/../native/native-audio.js','utf8');
 assert.ok(facade.includes('window.PodFlowNativeSpeech'),'the JS bridge is exposed to app.js');
 const build=fs.readFileSync(__dirname+'/../native/build-ios.command','utf8');
 assert.ok(build.includes('NSSpeechRecognitionUsageDescription'),'the build adds the speech-recognition usage description');
});

test('repairTranscriptText folds a three-edit surname when the first name is exact',()=>{
 const c=loadHelpers();
 const dict=[{name:'Misty Copsey',key:'misty copsey'}];
 assert.equal(c.repairTranscriptText('Misty Kopsie was last seen at the fair.',dict),'Misty Copsey was last seen at the fair.');
 assert.equal(c.repairTranscriptText('Misty Smith was also at the fair.',dict),'Misty Smith was also at the fair.','a genuinely different surname stays');
 assert.equal(c.repairTranscriptText('Mosty Kopsie was last seen.',dict),'Mosty Kopsie was last seen.','when the first name is garbled too, the loose surname rule does not apply');
});
