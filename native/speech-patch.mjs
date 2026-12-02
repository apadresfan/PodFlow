// Patches the bundled app.js so the iPhone build transcribes with Apple's on-device speech
// recognizer (native/native-speech.js) and keeps Whisper as the fallback. The website's app.js
// is never changed. Every patch must match exactly once, so a drifting app.js fails the build loudly.
function patch(source,marker,replacement,label){
 const hits=source.split(marker).length-1;
 if(hits!==1)throw Error('Native speech patch "'+label+'" matched '+hits+' times; review native/speech-patch.mjs.');
 return source.replace(marker,()=>replacement);
}

const glue=`
// ---- Apple on-device speech (added by native/speech-patch.mjs) ----
async function nativeTranscribeJob(job,id,duration){
 const speech=window.PodFlowNativeSpeech,rec=job.record;
 if(rec.engine!==speech.engine){rec.lines=[];rec.completedChunks=[];delete rec.repairAttempts;delete rec.repairSuccess;delete rec.repairRetryCounts;delete rec.boundaryRepairAttempted;delete rec.semantic}
 rec.engine=speech.engine;rec.coverage??=[];
 transcriptStatus(id,'Preparing audio for Apple speech recognition…');
 let blob=await getBlob(id);
 if(!blob){const res=await fetch(S.episodes[id].url,{credentials:'omit'});if(!res.ok)throw Error('Audio unavailable');blob=await res.blob()}
 if(job.cancelled)throw Error('Cancelled');
 const apply=w=>{
  rec.lines=rec.lines.filter(l=>l.t<w.keepStart||l.t>=w.keepEnd).concat((w.lines||[]).filter(l=>l.text)).sort((a,b)=>a.t-b.t);
  rec.coverage=speech.mergeRanges([...rec.coverage,[w.keepStart,w.keepEnd]]);
  rec.completedChunks=speech.coveredChunks(rec.coverage,duration,15);
  putBlob(transcriptKey(id),rec).catch(()=>{});
  if(S.settings.adSkip&&S.current===id)setAdRecord(id,rec);
  drawTranscript(id,rec);
  transcriptStatus(id,'Transcribing with Apple speech · section '+w.done+' of '+w.total+'…');
 };
 job.native=true;
 let result;
 try{result=await speech.transcribe({blob,url:S.episodes[id].url,startAt:S.current===id?audio.currentTime:0,coverage:rec.coverage,isCancelled:()=>job.cancelled,onWindow:apply})}
 finally{job.native=false}
 if(job.cancelled||result.cancelled)throw Error('Cancelled');
 if(result.failed)rec.nativeGaps=result.failed;
 rec.completedChunks=speech.coveredChunks(rec.coverage,duration,15);
 return rec.completedChunks.length<Math.ceil(duration/15);
}
`;

export function patchSpeech(js){
 // 1. Try Apple speech before starting the Whisper worker.
 js=patch(js,"job.worker=new Worker('./transcribe-worker.js?v=13',{type:'module'});\nconst checkedClosings=new Set();",
  "const nativeSpeech=window.PodFlowNativeSpeech;let useWhisper=true;\n"+
  "if(nativeSpeech&&!job.record.nativeFailed){try{useWhisper=await nativeTranscribeJob(job,id,duration);if(useWhisper)job.record.nativeFailed=true}catch(error){if(job.cancelled||error?.message==='Cancelled')throw error;job.record.nativeFailed=true;job.record.engine='Whisper tiny.en (Apple speech failed: '+(error?.message||error)+')';job.record.completedChunks=nativeSpeech.coveredChunks(job.record.coverage||[],duration,15);transcriptStatus(id,'Apple speech unavailable, using the built-in model…')}}\n"+
  "if(useWhisper)job.worker=new Worker('./transcribe-worker.js?v=13',{type:'module'});\nconst checkedClosings=new Set();",'start native transcription');
 js=patch(js,'job.record.lines.push(...lines.filter(l=>l.text));',"if(job.record.nativeFailed)job.record.lines=job.record.lines.filter(l=>l.t<start||l.t>=end);job.record.lines.push(...lines.filter(l=>l.text));",'replace overlapping partial windows');
 // 2. Cancelling must also stop the native recognizer.
 js=patch(js,"j.cancelled=true;j.worker?.terminate();","j.cancelled=true;j.worker?.terminate();if(j.native)window.PodFlowNativeSpeech?.cancel();",'cancel');
 // 3. The Whisper-specific repair pass does not apply to Apple transcripts.
 js=patch(js,"async function repairTranscript(id,record,force=false){","async function repairTranscript(id,record,force=false){\n if(window.PodFlowNativeSpeech&&record?.engine===window.PodFlowNativeSpeech.engine)return false;",'skip whisper repair');
 // 4. Re-transcribe saved Whisper transcripts with Apple speech the next time ads are analyzed.
 js=patch(js,"if(rec?.source!=='AI-generated'||rec.audioKey!==playbackAudioKey)rec=null;","if(rec?.source!=='AI-generated'||rec.audioKey!==playbackAudioKey)rec=null;if(rec?.nativeGaps&&rec.complete&&!rec.nativeFailed&&window.PodFlowNativeSpeech){rec.completedChunks=window.PodFlowNativeSpeech.coveredChunks(rec.coverage||[],rec.duration,15);rec.complete=rec.completedChunks.length===Math.ceil(rec.duration/15)}if(rec&&window.PodFlowNativeSpeech&&!rec.nativeFailed&&rec.engine!==window.PodFlowNativeSpeech.engine)rec=null;",'upgrade old transcripts');
 return js+"\n"+glue;
}
