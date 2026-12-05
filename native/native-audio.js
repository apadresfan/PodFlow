/* Native AVPlayer adapter; installed before app.js. */
(function(){
 const plugin=window.Capacitor?.Plugins?.PodFlowAudio;
 if(!window.Capacitor?.isNativePlatform?.()||!plugin)return;
 const target=new EventTarget();let src='',position=0,duration=NaN,paused=true,seeking=false,rate=1,generation=0,ready=false,chain=Promise.resolve(),metadata=null,pendingSeek=null;
 const send=(fn)=>{const next=chain.catch(()=>{}).then(fn);chain=next;next.catch(e=>{console.error('Native audio:',e);fire('error')});return next};
 function fire(name){target.dispatchEvent(new Event(name));if(name==='loadedmetadata'&&typeof target.onloadedmetadata==='function')target.onloadedmetadata()}
 async function localURL(url,g){const blob=await (await fetch(url)).blob();const type=blob.type.toLowerCase();const ext=type.includes('wav')?'wav':type.includes('mp4')||type.includes('m4a')?'m4a':type.includes('aac')?'aac':type.includes('ogg')?'ogg':'mp3';await plugin.beginFile({ext});for(let i=0;i<blob.size;i+=262144){if(g!==generation)throw Error('Audio selection changed');const bytes=new Uint8Array(await blob.slice(i,i+262144).arrayBuffer());let s='';for(let k=0;k<bytes.length;k+=8192)s+=String.fromCharCode(...bytes.subarray(k,k+8192));await plugin.appendFile({data:btoa(s)})}return (await plugin.finishFile()).url}
 let boostDb=0,boostKey='';
 let lastCommercialSequence=0;
 function readCommercialHistory(state){
  for(const e of state.commercialHistory||[]){
   if(e.sequence<=lastCommercialSequence)continue;
   logCommercialSeek('native',e.status,e.start,e.end,e.from,e.landed??null);
   lastCommercialSequence=e.sequence;
  }
 }
 const listener=plugin.addListener('audioState',s=>{if(s.generation!==generation||!src)return;readCommercialHistory(s);const was=paused;duration=s.duration>0?s.duration:NaN;if(pendingSeek===null&&!s.seeking)position=s.position;seeking=s.seeking;paused=s.paused;if(s.ready&&!ready){ready=true;fire('loadedmetadata')}for(const e of s.skipEvents||[]){try{if(e.kind==='ad'){adUndo={id:S.current,start:e.start,end:e.end};statSkip('ad',e.seconds)}else statSkip('silence',e.seconds);adStatus()}catch{}}if(s.event==='ended'){paused=true;fire('ended')}else if(s.event==='error'){paused=true;fire('error')}else if(was!==paused)fire(paused?'pause':'play');fire('timeupdate')});
 Object.defineProperties(target,{src:{get:()=>src,set:url=>{src=url;const g=++generation;ready=false;position=0;duration=NaN;paused=true;pendingSeek=null;send(async()=>{if(g!==generation)return;const u=url.startsWith('blob:')?await localURL(url,g):url;if(g!==generation)return;await plugin.loadAudio({url:u,generation:g});await plugin.setRate({rate});await plugin.setBoost({db:boostDb}).catch(()=>{});if(metadata)await plugin.setMetadata(metadata)})}},currentTime:{get:()=>position,set:t=>{if(!Number.isFinite(t))return;position=t;pendingSeek=t;const g=generation;fire('seeking');send(async()=>{if(g!==generation)return;await plugin.seekAudio({position:t});if(pendingSeek===t){pendingSeek=null;const state=await plugin.state();if(state.generation===generation&&!state.seeking){position=state.position;seeking=false;fire('timeupdate')}}})}},duration:{get:()=>duration},paused:{get:()=>paused},seeking:{get:()=>seeking||pendingSeek!==null},playbackRate:{get:()=>rate,set:v=>{rate=v;send(()=>plugin.setRate({rate:v}))}}});
 target.play=()=>{const g=generation;return send(async()=>{if(g!==generation)return;await listener;await plugin.playAudio();paused=false;fire('play')})};
 target.pause=()=>{paused=true;send(()=>plugin.pauseAudio());fire('pause')};
 target.removeAttribute=k=>{if(k==='src'){src='';generation++;ready=false;position=0;duration=NaN;pendingSeek=null;target.pause();fire('emptied')}};
 target.load=()=>{};
 target.nativeMetadata=m=>{metadata=m;send(()=>plugin.setMetadata(m))};
 let skipKey='';target.nativeSkips=ranges=>{const key=JSON.stringify([generation,ranges]);if(key===skipKey)return;skipKey=key;send(()=>plugin.setSkips({ranges}))};
 target.nativeBoost=db=>{db=Number.isFinite(db)?Math.max(-12,Math.min(12,db)):0;boostDb=db;const key=generation+':'+db;if(key===boostKey)return;boostKey=key;send(()=>plugin.setBoost({db}).catch(()=>{}))};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)send(async()=>{const s=await plugin.state();if(s.generation!==generation)return;readCommercialHistory(s);position=s.position;paused=s.paused;duration=s.duration||NaN;fire('timeupdate')})});
 window.PodFlowNativeAudio=target;
})();

/* Apple Speech bridge (iOS 26+): exposes the plugin's SpeechAnalyzer
   transcription to app.js as window.PodFlowNativeSpeech. */
(function(){
 const plugin=window.Capacitor?.Plugins?.PodFlowAudio;
 if(!window.Capacitor?.isNativePlatform?.()||!plugin)return;
 let progressCb=null;
 plugin.addListener('speechProgress',s=>{if(progressCb)progressCb(Number(s.seconds)||0)});
 window.PodFlowNativeSpeech={
  available:async()=>{try{return await plugin.speechAvailable()}catch{return{available:false}}},
  writeFile:async blob=>{
   const type=(blob.type||'').toLowerCase();const ext=type.includes('wav')?'wav':type.includes('mp4')||type.includes('m4a')?'m4a':type.includes('aac')?'aac':type.includes('ogg')?'ogg':'mp3';
   await plugin.beginSpeechFile({ext});
   for(let i=0;i<blob.size;i+=262144){const bytes=new Uint8Array(await blob.slice(i,i+262144).arrayBuffer());let s='';for(let k=0;k<bytes.length;k+=8192)s+=String.fromCharCode(...bytes.subarray(k,k+8192));await plugin.appendSpeechFile({data:btoa(s)})}
   return (await plugin.finishSpeechFile()).url;
  },
  transcribe:async(url,onProgress)=>{progressCb=onProgress||null;try{return await plugin.transcribeFile({url})}finally{progressCb=null}},
  removeFile:async url=>{try{await plugin.deleteSpeechFile({url})}catch{}}
 };
})();
