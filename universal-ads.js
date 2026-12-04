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
 // Review both edges of a candidate against contiguous speech and the topic of the pitch.
 function wholeBreaks(ranges,record,profile,mode){
  if(!record?.complete||!ranges.length)return ranges;
  const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
  const failed=(record.repairAttempts||[]).filter(t=>!(record.repairSuccess||[]).includes(t));
  const changes=transitions(profile);
  const pitch=/\b(?:your first|free trial|promo code|use code|sign up|try it|order today|our sponsor|today.s sponsor|sponsored by|brought to you by|subscription|free shipping|terms apply|member fdic|restrictions apply|results may vary|prescription required|offer ends|safety information)\b/i;
  const hook=/^(?:ever (?:wish|wonder)|are you|do you|is your|imagine|tired of|looking for|one of the|what if)\b/i;
  const story=/\b(?:welcome back|back to (?:our|the) (?:episode|interview|story|case)|before the break|to this day|the detectives|the investigation)\b/i;
  const stopWords=new Set(['people','first','about','today','money','thing','things','would','could','really','every','there','where','something','never','other']);
  function tokens(text){return [...words(text)].filter(w=>!stopWords.has(w))}
  function usable(row){
   return row&&Number.isFinite(row.end)&&row.end>row.t&&row.end-row.t<=16&&
    !failed.some(t=>t<row.end&&t+15>row.t)&&!/(.{1,12})\1{12,}/i.test(row.text);
  }
  function pauseEdge(left,right,fallback){
   if(!usable(left)||!right||right.t<=left.end||right.t-left.end>1.5)return fallback;
   return changes.filter(c=>c.t>=left.end&&c.t<=right.t).sort((a,b)=>b.strength-a.strength)[0]?.t??fallback;
  }
  const result=[];
  const candidates=[];
  for(const range of ranges){
   if(range.confidence==='Manual'||range.reason==='Marked by you'||range.inferredGap){candidates.push(range);continue}
   let start=range.start,active=true,hasPitch=false;
   for(const row of rows){
    if(row.t<range.start-.25||row.t>=range.end-.25)continue;
    if(active&&hasPitch&&story.test(row.text)){
     candidates.push({...range,start,end:row.t});
     active=false;hasPitch=false;
    }else if(!active&&/\b(?:our sponsor|today.s sponsor|sponsored by|brought to you by)\b/i.test(row.text)){
     start=row.t;active=true;
    }
    if(active&&pitch.test(row.text))hasPitch=true;
   }
   if(active)candidates.push({...range,start});
  }
  for(const seed of candidates){
   const r={...seed};
   if(r.confidence==='Manual'||r.reason==='Marked by you'||r.inferredGap){result.push(r);continue}
   const inside=rows.filter(l=>l.t>=r.start-.25&&l.t<r.end-.25);
   const anchor=inside.findIndex(l=>pitch.test(l.text));
   if(anchor<0){result.push(r);continue}
   const topic=new Set(inside.slice(anchor,anchor+7).flatMap(l=>tokens(l.text)));
   const related=l=>tokens(l.text).some(w=>topic.has(w));
   let first=rows.findIndex(l=>l.t>=r.start-.25);
   let j=first-1,edge=r.start;
   while(j>=0&&usable(rows[j])&&edge-rows[j].end<=1.5&&rows[j].end<=edge+.5&&r.start-rows[j].t<=28){
    const l=rows[j];
    if(story.test(l.text)||!(pitch.test(l.text)||related(l)))break;
    if(hook.test(l.text)||pitch.test(l.text)){
     r.start=pauseEdge(rows[j-1],l,l.t);
     break;
    }
    edge=l.t;j--;
   }
   let next=rows.findIndex(l=>l.t>=r.end-.25);
   const originalEnd=r.end;
   while(next>=0&&next<rows.length){
    const l=rows[next];
    if(!usable(l)||l.t-r.end>1.5||l.end<=r.end||l.end-originalEnd>30||story.test(l.text)||!pitch.test(l.text))break;
    r.end=l.end;next++;
   }
   if(next>0&&rows[next]&&Math.abs(rows[next-1].end-r.end)<=.5)r.end=pauseEdge(rows[next-1],rows[next],r.end);
   const prev=result.at(-1);
   if(prev&&prev.confidence!=='Manual'&&prev.reason!=='Marked by you'&&r.start<=prev.end+.05&&
      !failed.some(t=>t<r.start+1&&t+15>prev.end-1)){
    prev.end=Math.max(prev.end,r.end);
    prev.reason='Consecutive commercial pitches in continuous transcript';
   }else result.push(r);
  }
  return result;
 }
 // Recognize host-read retail spots from a shop destination, repeated brand mentions,
 // and independent product/price evidence, even when ASR misspells the URL.
 function retailBreaks(record){
  if(!record?.lines?.length)return [];
  const done=new Set(record.completedChunks||[]);
  const covered=(start,end)=>{
   if(record.complete)return true;
   for(let t=Math.floor(start/15)*15;t<end;t+=15)if(!done.has(t))return false;
   return true;
  };
  const rows=(record.lines||[]).filter(r=>Number.isFinite(r.t)&&r.text).sort((a,b)=>a.t-b.t);
  const failed=(record.repairAttempts||[]).filter(t=>!(record.repairSuccess||[]).includes(t));
  const destination=/\b(?:download|shop|visit|go to|head to|order at)\b.*(?:\bapp\b|(?:\.| dot )(?:com|net|co|shop)\b)/i;
  const product=/\b(?:essentials|premium materials|priced|similar brands|quality|compare products|verified|rewards|every purchase|reviews|free shipping|returns|sweaters|collection|order|discount)\b|\$\s*\d/i;
  const opener=/^(?:(?:this |the )?(?:winter|summer|spring|fall|holiday|back.to.school)\b|(?:if you.re|are you|looking for|ever wish|when it comes to|imagine)\b)/i;
  const story=/\b(?:the police|detectives|the victim|the suspect|this guy|the investigation|welcome back|back to (?:our|the) (?:story|show|case))\b/i;
  const tail=/^(?:get free shipping|now available|(?:and )?when .*asks? you where|let them know|(?:and )?terms apply|dot com|for the holidays|that.s (?:[a-z]-){2}|offer ends|restrictions apply|use code)\b/i;
  const endOf=i=>Math.min(Number.isFinite(rows[i].end)?rows[i].end:(rows[i+1]?.t??rows[i].t),rows[i+1]?.t??Infinity);
  const clean=i=>{
   const row=rows[i],end=endOf(i),duration=end-row.t;
   const sparse=duration>=10&&row.text.trim().split(/\s+/).length/duration<1.15;
   return duration>0&&duration<=16&&!sparse&&covered(row.t,end)&&!failed.some(t=>t<end&&t+15>row.t);
  };
  const adjacent=(i,j)=>rows[j].t-endOf(i)<=2.5&&clean(i)&&clean(j);
  const ignored=/^(?:the|when|then|they|with|there|these|everything|plus|from|what|this|that|your|we|our|and|for|you|but|get|stock|download|head|shop|every|winter|summer|holiday|products|make|now|cashmere|premium|quality)$/i;
  const out=[];
  for(let i=0;i<rows.length;i++){
   if(!destination.test(rows[i].text)||!clean(i))continue;
   let first=i;
   while(first>0&&rows[i].t-rows[first-1].t<=95&&adjacent(first-1,first)&&!destination.test(rows[first-1].text)&&!story.test(rows[first-1].text))first--;
   const mentions=new Map();
   for(let j=first;j<i;j++){
    for(const word of new Set(rows[j].text.match(/\b[A-Z][A-Za-z]{2,}\b/g)||[])){
     if(ignored.test(word))continue;
     const list=mentions.get(word)||[];list.push(j);mentions.set(word,list);
    }
   }
   const brand=[...mentions.entries()].filter(([,hits])=>hits.length>=3).sort((a,b)=>b[1].length-a[1].length)[0];
   if(!brand)continue;
   let start=brand[1][0];
   if(rows.slice(start,i+1).filter(r=>product.test(r.text)).length<3)continue;
   for(let j=start;j>=first&&rows[start].t-rows[j].t<=10;j--){
    if(opener.test(rows[j].text)){start=j;break}
   }
   let last=i;
   const brandLetters=brand[0].toLowerCase();
   for(let j=i+1;j<rows.length&&rows[j].t-rows[i].t<=20&&adjacent(j-1,j);j++){
    const line=rows[j].text;
    const tagline=line.toLowerCase().replace(/[^a-z]/g,'').startsWith(brandLetters)&&line.split(/\s+/).length<=7;
    if(story.test(line)||!(tail.test(line)||tagline))break;
    last=j;
   }
   if(endOf(last)-rows[start].t<20||!covered(rows[start].t,endOf(last)))continue;
   const r={start:rows[start].t,end:endOf(last),reason:'Host-read product endorsement with shopping destination',confidence:'High'};
   const prev=out.at(-1);
   if(prev&&Math.abs(r.start-prev.end)<=2.5&&!rows.some(l=>l.t>=prev.end&&l.t<r.start))prev.end=r.end;
   else out.push(r);
  }
  return out;
 }
 function reconcileRetail(ranges,record){
  const result=ranges.map(r=>({...r}));
  const spots=retailBreaks(record);
  for(const [index,spot] of spots.entries()){
   let start=spot.start,end=spot.end;
   for(let i=result.length-1;i>=0;i--){
    const r=result[i];
    if(r.confidence==='Manual'||r.reason==='Marked by you'||r.end<=start||r.start>=end)continue;
    start=Math.min(start,r.start);
    // A coarse classifier window can straddle the first sentence back in the story.
    const after=(record.lines||[]).filter(l=>l.t>=spot.end&&l.t<r.end).sort((a,b)=>a.t-b.t);
    const narrative=after.length&&after[0].t-spot.end<=2.5&&/\b(?:this guy|the police|detectives|the suspect|the victim|welcome back|back to (?:the|our) (?:story|case|show))\b/i.test(after[0].text);
    const following=spots[index+1];
    const spansReturn=following&&following.start>spot.end&&r.end>=following.start&&
     after.some(l=>l.t<following.start);
    if(!spansReturn&&(!narrative||r.end-spot.end>15))end=Math.max(end,r.end);
    result.splice(i,1);
   }
   result.push({...spot,start,end});
  }
  return result.sort((a,b)=>a.start-b.start);
 }

 // Creator metadata: chapters and show notes often name a break outright. Trust explicit labels only,
 // never a bare brand mention, and require a bounded, plausible break length.
 const AD_MARKER=/\b(?:sponsors?|sponsored|advert(?:isement|ising)?|commercials?|ad break|paid (?:promotion|partnership)|promo(?:tion)?|brought to you by)\b/i;
 function validBreak(out,start,end,limit,reason){
  if(!Number.isFinite(start)||!Number.isFinite(end))return;
  const stop=Math.min(end,limit);
  if(stop-start<8||stop-start>360)return;
  if(out.some(r=>start<r.end&&stop>r.start))return;
  out.push({start:Math.round(start*100)/100,end:Math.round(stop*100)/100,confidence:'High',reason});
 }
 function chapterAds(chapters,duration){
  const list=(Array.isArray(chapters)?chapters:[]).map(c=>({start:Number(c?.startTime??c?.start),end:Number(c?.endTime??c?.end),title:String(c?.title||'')})).filter(c=>Number.isFinite(c.start)).sort((a,b)=>a.start-b.start);
  const limit=Number.isFinite(duration)&&duration>0?duration:Infinity,out=[];
  for(let i=0;i<list.length;i++){
   if(!AD_MARKER.test(list[i].title))continue;
   const end=Number.isFinite(list[i].end)&&list[i].end>list[i].start?list[i].end:(list[i+1]?.start??Math.min(limit,list[i].start+300));
   validBreak(out,list[i].start,end,limit,'Creator chapter marked as advertising');
  }
  return out;
 }
 function notesText(notes){
  return String(notes||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(?:p|li|div|h\d|tr|section)>/gi,'\n').replace(/<[^>]*>/g,' ')
   .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#0?39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>');
 }
 function stamp(text){const parts=String(text).split(':').map(Number);return parts.some(x=>!Number.isFinite(x))?NaN:parts.reduce((a,v)=>a*60+v,0)}
 function notesAds(notes,duration){
  const limit=Number.isFinite(duration)&&duration>0?duration:Infinity,text=notesText(notes),out=[];
  // Explicit ranges first: "12:30-14:45 Sponsor" or "Sponsor break 12:30 to 14:45".
  const range=/(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:-|–|—|\bto\b)\s*(\d{1,2}:\d{2}(?::\d{2})?)/g;let hit;
  while((hit=range.exec(text))){
   const near=text.slice(Math.max(0,hit.index-80),hit.index+hit[0].length+80);
   if(AD_MARKER.test(near))validBreak(out,stamp(hit[1]),stamp(hit[2]),limit,'Show notes timestamped advertising range');
  }
  // Timestamped segment lists: the label after a timestamp runs until the next timestamp.
  const marks=[];const at=/\d{1,2}:\d{2}(?::\d{2})?/g;
  while((hit=at.exec(text)))marks.push({t:stamp(hit[0]),from:hit.index,to:hit.index+hit[0].length});
  const timed=marks.filter((m,i)=>Number.isFinite(m.t)&&(i===0||m.t>marks[i-1].t)&&(limit===Infinity||m.t<=limit));
  for(let i=0;i<timed.length;i++){
   const label=text.slice(timed[i].to,timed[i+1]?.from??text.length).trim().slice(0,140);
   if(!AD_MARKER.test(label))continue;
   validBreak(out,timed[i].t,timed[i+1]?.t??limit,limit,'Show notes timestamped sponsor segment');
  }
  return out.sort((a,b)=>a.start-b.start);
 }
 function applyFeedback(ranges,corrections,rejections){let out=ranges.filter(r=>!(rejections||[]).some(x=>Math.min(x.end,r.end)-Math.max(x.start,r.start)>Math.min(r.end-r.start,x.end-x.start)*.35));for(const c of corrections||[]){out=out.filter(r=>Math.min(r.end,c.end)<=Math.max(r.start,c.start));out.push({...c,confidence:'Manual'})}return out.sort((a,b)=>a.start-b.start)}
 // Voice Boost measurement: a per-episode gain from the acoustic profile.
 // Speech level is the median loudness of non-silent 0.5s frames; the peak
 // comes from the fine frames' crest factor. Aim speech at -19 dBFS, cap the
 // change at +/-12 dB, and never boost peaks past -2 dBFS.
 function loudness(profile){
  const frames=profile?.frames;if(!frames?.length)return null;
  const active=frames.map(f=>f[0]).filter(db=>Number.isFinite(db)&&db>-50).sort((a,b)=>a-b);
  if(active.length<10)return null;
  const speechDb=active[Math.floor(active.length/2)];
  let peakDb=-Infinity;
  for(const f of profile?.fine||[]){const p=f[0]+20*Math.log10(Math.max(1,f[8]||1));if(p>peakDb)peakDb=p}
  if(!Number.isFinite(peakDb))peakDb=speechDb+12;
  let gainDb=Math.max(-12,Math.min(12,-19-speechDb));
  gainDb=Math.max(-12,Math.min(gainDb,-2-peakDb));
  if(Math.abs(gainDb)<0.75)gainDb=0;
  const r=x=>Math.round(x*10)/10;
  return {speechDb:r(speechDb),peakDb:r(peakDb),gainDb:r(gainDb)};
 }
 root.PodFlowUniversal={acousticProfile,loudness,fineBoundary,refineStarts,signature,fingerprints,transitions,fuse,refine,wholeBreaks,reconcileRetail,applyFeedback,chapterAds,notesAds};
})(typeof self!=='undefined'?self:globalThis);
