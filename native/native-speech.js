/* PodFlow native speech adapter: Apple on-device recognition for the iPhone build.
   Installed before app.js. The two range helpers are pure so tests can run them in Node. */
(function(root){
 const ENGINE='Apple on-device speech';
 // Merge [start,end] pairs (seconds) that overlap or touch.
 function mergeRanges(ranges){
  const sorted=(ranges||[]).filter(r=>Array.isArray(r)&&Number.isFinite(r[0])&&Number.isFinite(r[1])&&r[1]>r[0]).map(r=>[r[0],r[1]]).sort((a,b)=>a[0]-b[0]),out=[];
  for(const r of sorted){const last=out[out.length-1];if(last&&r[0]<=last[1]+.001)last[1]=Math.max(last[1],r[1]);else out.push(r)}
  return out;
 }
 // Start times of the 15-second chunks that are fully inside the transcribed ranges.
 function coveredChunks(ranges,duration,step=15){
  const merged=mergeRanges(ranges),out=[];
  for(let t=0;t<duration;t+=step){const end=Math.min(duration,t+step);if(merged.some(r=>r[0]<=t+.001&&r[1]>=end-.001))out.push(t)}
  return out;
 }
 root.PodFlowSpeechMath={mergeRanges,coveredChunks};

 const plugin=root.Capacitor?.Plugins?.PodFlowSpeech;
 if(!root.Capacitor?.isNativePlatform?.()||!plugin)return;

 // Identify the container from the first bytes; fall back to the blob type, then the URL, then mp3.
 function audioExtension(bytes,type,url){
  const ascii=(a,b)=>String.fromCharCode(...bytes.subarray(a,b));
  if(bytes.length>=12){
   if(ascii(0,3)==='ID3')return 'mp3';
   if(ascii(4,8)==='ftyp')return 'm4a';
   if(ascii(0,4)==='RIFF')return 'wav';
   if(ascii(0,4)==='OggS')return 'ogg';
   if(bytes[0]===0xFF&&(bytes[1]&0xF6)===0xF0)return 'aac';
   if(bytes[0]===0xFF&&(bytes[1]&0xE0)===0xE0)return 'mp3';
  }
  const t=String(type||'').toLowerCase();
  if(t.includes('wav'))return 'wav';
  if(t.includes('mp4')||t.includes('m4a'))return 'm4a';
  if(t.includes('aac'))return 'aac';
  if(t.includes('ogg'))return 'ogg';
  const fromUrl=(String(url||'').split('?')[0].match(/\.(mp3|m4a|aac|wav|mp4|ogg)$/i)||[])[1];
  return fromUrl?fromUrl.toLowerCase():'mp3';
 }
 async function sendFile(blob,url,isCancelled){
  const head=new Uint8Array(await blob.slice(0,12).arrayBuffer());
  await plugin.beginAudio({ext:audioExtension(head,blob.type,url)});
  for(let i=0;i<blob.size;i+=262144){
   if(isCancelled())throw Error('Cancelled');
   const bytes=new Uint8Array(await blob.slice(i,i+262144).arrayBuffer());let s='';
   for(let k=0;k<bytes.length;k+=8192)s+=String.fromCharCode(...bytes.subarray(k,k+8192));
   await plugin.appendAudio({data:btoa(s)});
  }
  await plugin.finishAudio();
 }
 // Transcribe a whole episode. onWindow({keepStart,keepEnd,lines,done,total}) runs as sections finish,
 // starting near startAt. coverage is a list of [start,end] seconds that are already transcribed.
 async function transcribe({blob,url='',startAt=0,coverage=[],onWindow,isCancelled=()=>false}){
  const access=await plugin.requestAccess({locale:'en-US'});
  if(!access.authorized)throw Error('Speech recognition permission was not granted (iOS Settings > PodFlow > Speech Recognition)');
  if(!access.available)throw Error('Apple speech recognition is unavailable right now');
  if(!access.onDevice)throw Error('On-device English speech recognition is not available on this iPhone');
  try{
   await sendFile(blob,url,isCancelled);
   if(isCancelled())throw Error('Cancelled');
   const handle=await plugin.addListener('speechWindow',w=>{try{onWindow?.(w)}catch(e){console.error('Speech window:',e)}});
   try{
    return await plugin.transcribe({locale:'en-US',startAt,coverage:mergeRanges(coverage).map(r=>({start:r[0],end:r[1]}))});
   }finally{
    try{await handle.remove()}catch{}
   }
  }finally{
   plugin.releaseAudio().catch(()=>{});
  }
 }
 function cancel(){plugin.cancel().catch(()=>{})}
 root.PodFlowNativeSpeech={engine:ENGINE,transcribe,cancel,mergeRanges,coveredChunks};
})(typeof self!=='undefined'?self:globalThis);
