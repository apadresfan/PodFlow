const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
require('../universal-ads.js');

// Reconstructed from the reported times; keep alternate URL and tagline spellings.
const timed=[
 [1830,'Only seeing what the police have released.'],[1834,'Exactly.'],
 [1836,'Winter is the time when your wardrobe works harder.'],[1839,'We want to stay warm.'],
 [1842,'Quince is the place for colder months.'],[1845,'High quality essentials at reasonable prices.'],
 [1848.36,'Quince uses premium materials.'],[1852.12,'Organic cotton and cashmere sweaters.'],
 [1856.92,'Prices start at $50.'],[1860,'An easy way to elevate a look.'],
 [1862.6,'Everything at Quince is priced lower than similar brands.'],
 [1866.16,'The sweaters from Quince are my winter staple.'],[1869.88,'I added new gloves.'],
 [1874.32,'My commute'],[1875,'got more luxurious.'],[1876.84,'Stock up on quality for winter.'],
 [1879.36,'Download the Quinns app or go to Quinns.com.'],[1883.16,'Get free shipping and returns.'],
 [1886.04,'Now available in Canada too.'],[1888.24,'And when Quinns asks you where you heard about them,'],
 [1890,'Let them know it was Crime Junkie.'],[1894.56,'The holiday season is here and hosting gets chaotic.'],
 [1898.8,'Wayfair has been my go-to.'],[1903.36,'I changed my kitchen.'],[1905,'I added an air fryer.'],
 [1908.32,'It was practical.'],[1910.6,'Wayfair made it easy to compare products.'],
 [1912.64,'I read reviews.'],[1915.28,'From thoughtful gifts'],[1917.44,'Wayfair delivers quality products.'],
 [1920,'For the holidays.'],[1922.1,'Shop on Wayfair with confidence.'],[1924.92,'Thanks to Wayfair verified.'],
 [1926.32,'Products are inspected.'],[1928.22,'Ten inspection points.'],[1930.06,'Your order will hold up.'],
 [1932.88,'There are customer reviews.'],[1935,'See the details.'],[1936.64,'Make shopping rewarding.'],
 [1938.92,'With Wayfair rewards.'],[1940.04,'For just $29 per year,'],[1941.52,'get rewards on every purchase.'],
 [1944.48,'Head to Wayfair.com to shop all things home'],[1946.88,'for the holidays.'],
 [1947.72,"That’s W-A-Y-S-A-I-R."],[1950,'dot com terms apply'],[1952,'way fair every style every home'],
 [1956.12,"so this guy they haven't"],[1957.5,'video. They have his picture and his voice.'],
 [1964.5,'him.'],[1965,'The police received thousands of tips.']
];
const lines=timed.map(([t,text],i)=>({t,text,end:t===1890?1892.96:(timed[i+1]?.[0]??1975)}));
const record={lines,complete:true,audioKey:'recording',duration:3278,source:'AI-generated',
 semantic:{scores:{'1860:1886.04':.91859,'1910.6:1934.96':.96798,'1935:1964.5':.77968}}};
const source=fs.readFileSync(require.resolve('../app.js'),'utf8');
function runDetector(rec){
 const ctx=vm.createContext({window:{PodFlowUniversal},fmt:String,S:{current:'episode',settings:{adSensitivity:'balanced'},episodes:{}},
  playbackAudioKey:'recording',universalMatches:[],universalProfile:null,
  adStatus(){},drawSmartTimeline(){},syncNativeCommercials(){}});
 for(const name of ['setAdRecord','detectCommercials','nonprofitAds','contextualAds','promotionalAds','manualRanges',
  'semanticWindows','corruptAdText','continuityAdRanges','extendAdDisclosures','joinCommercialBreaks','solutionPromotions',
  'semanticRanges','metadataRanges','serviceAdBlocks','offerNarratives','robustAdNarratives','brandAwarenessAds','inferredAdBridges',
  'repeatAdBlocks','joinSponsorIntroductions','adjacentBrandBreaks','mergeAdRanges','feedbackFor']){
  const start=source.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  const rest=source.slice(start);
  const end=rest.search(/^}\s*$/m)+1;
  const first=rest.split('\n')[0];
  vm.runInContext(first.endsWith('}')?first:rest.slice(0,end),ctx);
 }
 ctx.setAdRecord('episode',rec);
 return ctx.adRanges;
}
test('normal player pipeline skips both retail spots and preserves the resumed interview',()=>{
 const ranges=runDetector(record);
 assert.ok(ranges.some(r=>r.start===1836&&r.end===1956.12),JSON.stringify(ranges));
});
test('no automatic playback ranges for a different recording',()=>{
 assert.equal(runDetector({...record,audioKey:'other'}).length,0);
});
test('editorial discussion without a shopping destination does not create a retail break',()=>{
 const editorial=lines.filter(l=>!/(?:download the|head to)/i.test(l.text));
 assert.equal(PodFlowUniversal.reconcileRetail([],{...record,lines:editorial}).length,0);
});
test('a short spoken return between spots stays playable',()=>{
 const withReturn=[...lines,{t:1893,end:1894.55,text:'Welcome back.'}];
 const ranges=runDetector({...record,lines:withReturn});
 assert.equal(ranges.length,2);
 assert.ok(!ranges.some(r=>r.start<=1893&&r.end>1893));
});

test('partial offline transcript triggers a playback skip up to the damaged closing',()=>{
 const damaged=lines.filter(l=>l.t<1950||l.t>=1965).map(l=>l.t===1947.72?{...l,end:1949.96}:l).concat({t:1950,end:1965,text:'dot com terms of life.'}).sort((a,b)=>a.t-b.t);
 const partial={...record,complete:false,completedChunks:Array.from({length:30},(_,i)=>1725+15*i),semantic:undefined,lines:damaged};
 const ranges=runDetector(partial);
 const spot=ranges.find(r=>r.start===1836);
 assert.equal(spot?.end,1949.96,JSON.stringify(ranges));
 const audio=new EventTarget();
 Object.assign(audio,{src:'local',currentTime:1836.12,duration:3278});
 const ctx=vm.createContext({audio,adRanges:ranges,adEpisode:'episode',S:{current:'episode',settings:{adSkip:true}},
  playbackAudioKey:'recording',adBypass:null,save(){},statSkip(){},persistPosition(){},adStatus(){},toast(){},fmt:String});
 vm.runInContext(source.slice(source.indexOf('function logCommercialSeek'),source.indexOf('function undoCommercial')),ctx);
 ctx.maybeSkipCommercial();
 assert.equal(audio.currentTime,1949.96);
 audio.dispatchEvent(new Event('seeked'));
 assert.equal(ctx.S.commercialSeekHistory.at(-1).status,'landed');
 assert.equal(runDetector({...partial,lines}).find(r=>r.start===1836)?.end,1956.12);
 const gap={...partial,completedChunks:partial.completedChunks.filter(t=>t!==1860)};
 assert.ok(!PodFlowUniversal.reconcileRetail([],gap).some(r=>r.start<1860&&r.end>1875));
});
