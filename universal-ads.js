/* PodFlow universal ad evidence, pure functions for browser and regression tests. */
(function(root){
 const STEP=.5;
 function acousticProfile(decoded){
  const rate=decoded.sampleRate,n=decoded.length,channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),frames=[];
  const hop=Math.max(1,Math.round(rate*STEP)),stride=Math.max(1,Math.floor(rate/4000));
  for(let p=0;p<n;p+=hop){let energy=0,diff=0,cross=0,count=0,last=0,low=0,lowEnergy=0;
   for(let k=p;k<Math.min(n,p+hop);k+=stride){let x=0;for(const ch of channels)x+=ch[k];x/=channels.length;low+=.12*(x-low);energy+=x*x;lowEnergy+=low*low;if(count){diff+=(x-last)**2;if((x>=0)!==(last>=0))cross++}last=x;count++}
   const rms=Math.sqrt(energy/Math.max(1,count));frames.push([Math.round(20*Math.log10(Math.max(1e-6,rms))*10)/10,Math.round(Math.min(4,diff/Math.max(1e-9,energy))*100)/100,Math.round(cross/Math.max(1,count)*1000)/1000,Math.round(lowEnergy/Math.max(1e-9,energy)*100)/100]);
  }return {version:2,step:STEP,frames,fineStep:FINE,fine:fineProfile(decoded)};
 }
 
 // Fine frames preserve the original coarse fingerprints and add local spectral/voice texture.
 const FINE=.1;
 function fineProfile(decoded){
  const rate=decoded.sampleRate,n=decoded.length,channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),hop=Math.round(rate*FINE),stride=Math.max(1,Math.floor(rate/8000)),sr=rate/stride,out=[];
  const alpha=f=>1-Math.exp(-2*Math.PI*f/sr),a1=alpha(180),a2=alpha(700),a3=alpha(2200);
  let lo=0,mid=0,hi=0;
  for(let p=0;p<n;p+=hop){
   let energy=0,b0=0,b1=0,b2=0,b3=0,side=0,peak=0,count=0;const samples=[];
   for(let k=p;k<Math.min(n,p+hop);k+=stride){let x=0;for(const ch of channels)x+=ch[k];x/=channels.length;
    lo+=a1*(x-lo);mid+=a2*(x-mid);hi+=a3*(x-hi);
    energy+=x*x;b0+=lo*lo;b1+=(mid-lo)**2;b2+=(hi-mid)**2;b3+=(x-hi)**2;
    if(channels.length>1)side+=((channels[0][k]-channels[1][k])*.5)**2;peak=Math.max(peak,Math.abs(x));samples.push(x);count++;
   }
   const e=Math.max(1e-10,energy),sum=Math.max(1e-10,b0+b1+b2+b3);
   // Short autocorrelation: periodicity/pitch proxy, not speaker identification or music separation.
   let corr=0,pitch=0;
   if(energy/count>1e-7){for(let lag=Math.max(1,Math.round(sr/350));lag<=Math.round(sr/75);lag+=2){let xy=0,xx=0,yy=0;for(let j=lag;j<samples.length;j+=4){const x=samples[j],y=samples[j-lag];xy+=x*y;xx+=x*x;yy+=y*y}const c=xy/Math.sqrt(Math.max(1e-12,xx*yy));if(c>corr){corr=c;pitch=sr/lag}}}
   const q=x=>Math.round(x*1000)/1000;
   out.push([q(10*Math.log10(e/Math.max(1,count))),q(b0/sum),q(b1/sum),q(b2/sum),q(b3/sum),q(corr),q(corr>.45?Math.log2(pitch/150):0),q(Math.min(2,side/e)),q(Math.min(10,peak/Math.sqrt(e/Math.max(1,count))))]);
  }return out;
 }
 function fineBoundary(profile,start,mode='balanced'){
  const f=profile?.fine;if(!f?.length||!Number.isFinite(start))return null;
  const mean=(a,b)=>{const x=f.slice(Math.max(0,a),Math.min(f.length,b));if(x.length<b-a)return null;return x[0].map((_,k)=>x.reduce((s,v)=>s+v[k],0)/x.length)};
  const groups=(a,b)=>[Math.abs(a[0]-b[0])/8,(Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])+Math.abs(a[3]-b[3])+Math.abs(a[4]-b[4]))/.28,Math.abs(a[5]-b[5])/.25+Math.abs(a[6]-b[6])/.8,Math.abs(a[7]-b[7])/.12+Math.abs(a[8]-b[8])/3];
  const dist=(a,b)=>groups(a,b).reduce((s,x)=>s+Math.min(3,x),0);
  const center=Math.round(start/FINE),reference=mean(center+3,center+23);if(!reference)return null;
  const candidates=[];
  for(let i=Math.max(15,center-40);i<=center-3;i++){
   const left=mean(i-10,i-2),right=mean(i+2,i+10),later=mean(i+10,i+20);if(!left||!right||!later||left[0]<-65||right[0]<-65)continue;
   const g=groups(left,right),strength=g.reduce((s,x)=>s+Math.min(3,x),0),agreement=dist(left,reference)-dist(right,reference),stable=dist(left,later)-dist(right,later);
   if(g.filter(x=>x>=.65).length<2||strength<(mode==='conservative'?4:3.2)||agreement<.8||stable<.65)continue;
   candidates.push({t:Math.round(i*FINE*100)/100,strength:Math.round(strength*100)/100,agreement:Math.round(agreement*100)/100,score:strength+agreement+stable,signals:g.map(x=>Math.round(x*100)/100)});
  }
  candidates.sort((a,b)=>b.score-a.score);const best=candidates[0];if(!best)return null;
  const rival=candidates.find(x=>Math.abs(x.t-best.t)>.6);
  if(rival&&rival.score>best.score*.88)return null;
  return best;
 }
 function refineStarts(ranges,record,profile,mode='balanced'){
  if(!record?.complete||!profile?.fine||mode==='conservative')return ranges;
  const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
  return ranges.map((r,i)=>{
   if(!['High','Medium'].includes(r.confidence)||r.inferredGap||r.reason==='Marked by you'||r.end-r.start<20)return r;
   const prior=rows.filter(l=>l.t<r.start).at(-1);
   if(!prior||!Number.isFinite(prior.end)||prior.end<r.start-1.5||prior.end>r.start+.3)return r;
   const duration=prior.end-prior.t,words=prior.text.trim().split(/\s+/).length;
   // Only reconsider a coarse/suspect terminal transcript row, never cross its start.
   if(duration<3.5||duration>16||words/duration>2.6)return r;
   const b=fineBoundary(profile,r.start,mode);if(!b)return r;
   const earliest=Math.max(prior.t+.5,r.start-4,ranges[i-1]?.end??0);
   if(b.t<earliest||b.t>=r.start-.25)return r;
   // Slight late bias protects the tail of the editorial sentence.
   const start=Math.min(r.start,Math.round((b.t+.2)*100)/100);
   return {...r,start,boundary:'Fine acoustic transition; inferred',acousticBoundary:{original:r.start,transition:b.t,shift:Math.round((r.start-start)*100)/100,strength:b.strength,agreement:b.agreement,signals:b.signals}};
  });
 }

 function signature(profile,start,end){if(!profile?.frames)return [];return profile.frames.slice(Math.ceil(start/STEP),Math.floor(end/STEP)).map(f=>f.slice())}
 function fingerprints(profile,library){
  if(!profile?.frames?.length)return [];const out=[],f=profile.frames;
  for(const item of library||[]){const p=item.frames;if(!Array.isArray(p)||p.length<24||p.length>360)continue;
   for(let i=0;i+p.length<=f.length;i++){
    let err=0,level=0;for(let k=0;k<p.length;k++)level+=f[i+k][0]-p[k][0];level/=p.length;
    if(Math.abs(level)>12)continue;
    for(let k=0;k<p.length;k++){const x=f[i+k],y=p[k];err+=Math.min(4,Math.abs(x[0]-y[0]-level)/4)+Math.abs(x[1]-y[1])*3+Math.abs(x[2]-y[2])*12+Math.abs(x[3]-y[3])*4;if(err>p.length*.34)break}
    if(err/p.length<.34){out.push({start:i*STEP,end:(i+p.length)*STEP,confidence:'High',reason:'Confirmed recurring audio fingerprint'});i+=p.length-1}
   }
  }return out;
 }
 function words(s){return new Set((String(s).toLowerCase().match(/[a-z]{4,}/g)||[]).filter(w=>!['that','this','with','have','from','they','their','about','there','would','could','were','when','what','your','just','like','some','then','more','been','will','really','which'].includes(w)))}
 function similarity(a,b){let n=0;for(const x of a)if(b.has(x))n++;return n/Math.max(1,Math.min(a.size,b.size))}
 function distance(a,b){return Math.abs(a[0]-b[0])/12+Math.abs(a[1]-b[1])*.5+Math.abs(a[2]-b[2])*3+Math.abs(a[3]-b[3])}
 function transitions(profile){if(!profile?.frames)return [];const f=profile.frames,out=[];for(let i=4;i<f.length-4;i++){const mean=(start,end)=>[0,1,2,3].map(k=>f.slice(start,end).reduce((s,x)=>s+x[k],0)/(end-start));const d=distance(mean(i-4,i),mean(i,i+4));if(d>1.25)out.push({t:i*STEP,strength:d})}return out}
 function fuse(record,windows,profile,mode='balanced'){
  const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text),scores=record?.semantic?.scores||{},changes=transitions(profile),out=[];
  const promo=/\b(?:sponsor|promo code|discount|percent off|free shipping|free trial|sign up|shop|subscribe|download|enroll|apply today|get started|join at|visit|go to|head to|learn more|customers|products|services|offer|premier|stream it|available on|your goals|save money|personalized|plans|pricing|cancel anytime)\b/i;
  const url=/\b[a-z0-9-]+(?:\s*\.\s*|\s+dot\s+)(?:com|org|edu|net|co|io)\b/i;
  const returnCue=/\b(?:welcome back|back to (?:the|our) (?:case|story|episode|show|interview)|now,? (?:if you |let's )?fast forward|before the break)\b/i;
  let run=[];
  function flush(){if(!run.length)return;const strong=run.filter(x=>x.strong),start=run[0].w.start,end=run[run.length-1].w.end;if(strong.length&&run.length>=2&&end-start>=18&&end-start<=210){out.push({start,end,confidence:'Medium',reason:'Combined semantic, topic and promotional evidence'})}run=[]}
  for(let i=0;i<windows.length;i++){const w=windows[i],s=scores[w.start+':'+w.end],text=w.text||'',p=(text.match(new RegExp(promo.source,'gi'))||[]).length,link=url.test(text),prior=windows[i-1],topic=prior?similarity(words(prior.text),words(text))<.10:false,acoustic=changes.some(c=>Math.abs(c.t-w.start)<=3||Math.abs(c.t-w.end)<=3),strong=Number.isFinite(s)&&s>=(mode==='conservative'?.86:mode==='aggressive'?.65:.74)&&(p>=2||link),weak=Number.isFinite(s)&&s>=(mode==='conservative'?.75:mode==='aggressive'?.49:.60)&&(p>=2||link||(topic&&acoustic));if(returnCue.test(text)||(!strong&&!weak)){flush();continue}if(run.length&&w.start-run[run.length-1].w.end>6)flush();run.push({w,strong});}flush();return out;
 }
 function refine(ranges,record,profile){const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text),changes=transitions(profile),out=[];for(const r of ranges){let start=r.start,end=r.end;const before=rows.filter(l=>Number.isFinite(l.end)&&l.end<=start&&start-l.end<=1.5).at(-1),after=rows.find(l=>l.t>=end&&l.t-end<=1.5);const near=(t)=>changes.filter(c=>Math.abs(c.t-t)<=.65).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0];const s=near(start),e=near(end);if(s&&s.t>=start&&s.t-start<=.65)start=s.t;if(e&&e.t<=end&&end-e.t<=.65)end=e.t;if(before)start=Math.max(start,before.end);if(after)end=Math.min(end,after.t);out.push({...r,start,end,boundary:'Acoustic cross-check; approximate'});}return out.filter(r=>r.end>r.start)}
 function applyFeedback(ranges,corrections,rejections){let out=ranges.filter(r=>!(rejections||[]).some(x=>Math.min(x.end,r.end)-Math.max(x.start,r.start)>Math.min(r.end-r.start,x.end-x.start)*.35));for(const c of corrections||[]){out=out.filter(r=>Math.min(r.end,c.end)<=Math.max(r.start,c.start));out.push({...c,confidence:'Manual'})}return out.sort((a,b)=>a.start-b.start)}
 root.PodFlowUniversal={acousticProfile,fineBoundary,refineStarts,signature,fingerprints,transitions,fuse,refine,applyFeedback};
})(typeof self!=='undefined'?self:globalThis);
