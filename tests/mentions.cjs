const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8');
const ctx=vm.createContext({});
vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),ctx);
const extractMentions=lines=>JSON.parse(JSON.stringify(ctx.extractMentions(lines)));

const lines=[
 {t:0,text:'Welcome to the show, I am glad you are here.'},
 {t:8,text:'Today we look at Warren Buffett and what he built in Omaha, Nebraska.'},
 {t:20,text:'Buffett grew up in Omaha and later moved back to Omaha.'},
 {t:35,text:'He worked with Charlie Munger for decades at Berkshire Hathaway.'},
 {t:50,text:'The meeting happens every May in Nebraska.'},
];

test('extractMentions finds people, companies and places with timestamps',()=>{
 const items=extractMentions(lines);
 const names=items.map(i=>i.name);
 assert.ok(names.includes('Warren Buffett'));
 assert.ok(names.includes('Charlie Munger'));
 assert.ok(names.includes('Berkshire Hathaway'));
 assert.ok(names.includes('Omaha'));
 assert.ok(names.includes('Nebraska'));
 assert.equal(items.find(i=>i.name==='Warren Buffett').times[0],8);
 assert.deepEqual(items.find(i=>i.name==='Omaha').times,[8,20,20]);
});

test('extractMentions drops sentence-start filler, months and subsumed surnames',()=>{
 const names=extractMentions(lines).map(i=>i.name);
 assert.ok(!names.includes('Welcome'));
 assert.ok(!names.includes('May'));
 assert.ok(!names.includes('The'));
 assert.ok(!names.includes('Buffett'));
 assert.ok(!names.includes('Today'));
});

test('extractMentions ignores untimestamped or empty lines',()=>{
 assert.deepEqual(extractMentions([{t:null,text:'Warren Buffett in Omaha.'},{text:'No time here'}]),[]);
 assert.deepEqual(extractMentions([]),[]);
});

const lines2=[
 {t:0,text:'This week we cover the disappearance of a young woman from Denver.'},
 {t:12,text:'Her name was Kenia Monge and she was nineteen years old.'},
 {t:30,text:'Police said Kenia had gone to a concert that night in Denver.'},
 {t:44,text:'Witnesses later said Kenya was seen near the light rail station.'},
];

test('bare first names merge into the full name, including spelling variants',()=>{
 const items=extractMentions(lines2);
 const names=items.map(i=>i.name);
 assert.ok(names.includes('Kenia Monge'));
 assert.ok(!names.includes('Kenia'));
 assert.ok(!names.includes('Kenya'));
 assert.deepEqual(items.find(i=>i.name==='Kenia Monge').times,[12,30,44]);
});

test('a full name mentioned only once is kept',()=>{
 const items=extractMentions([
  {t:5,text:'Detectives identified the driver as Marcus Webb.'},
  {t:9,text:'He said nothing else about it.'},
 ]);
 assert.ok(items.map(i=>i.name).includes('Marcus Webb'));
});

test('contractions, greetings and ID-style tokens never become mentions',()=>{
 const items=extractMentions([
  {t:1,text:"It's Brett here with your morning update."},
  {t:2,text:'Good Morning everyone, welcome back to the show.'},
  {t:3,text:'Check your IDs at the door and IDs again at the gate.'},
  {t:4,text:'Thank you for listening to the program today.'},
 ]);
 const names=items.map(i=>i.name);
 assert.ok(!names.some(n=>/Brett/.test(n)));
 assert.ok(!names.includes('Good Morning'));
 assert.ok(!names.some(n=>/IDs/i.test(n)));
 assert.deepEqual(names,[]);
});

test('garbled duplicates of the same full name merge into one person',()=>{
 const items=extractMentions([
  {t:10,text:'Kenia Monge was last seen leaving the party that night.'},
  {t:40,text:'Detectives said Kenya Monhe had been reported missing by her family.'},
  {t:70,text:'Friends of Kenia Monge gathered for a vigil in Denver.'},
 ]);
 const fam=items.filter(i=>/monge|monhe/i.test(i.name));
 assert.equal(fam.length,1);
 assert.equal(fam[0].name,'Kenia Monge');
 assert.deepEqual(fam[0].times,[10,40,70]);
});

test('imageLookup keeps only full-name photos carrying the surname token',async()=>{
 const ctx2=vm.createContext({});
 const slice=source.slice(source.indexOf('let imgCache'),source.indexOf('async function bingImageLookup'));
 const store={};
 ctx2.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}};
 ctx2.fetch=async()=>({ok:true,json:async()=>({results:[
  {title:'Kenya safari landscape',creator:'A',license:'by',url:'https://img/kenya.jpg',foreign_landing_url:'https://x/1'},
  {title:'Vigil for Kenia Monge in Denver',creator:'B',license:'by',url:'https://img/monge.jpg',foreign_landing_url:'https://x/2'},
 ]})});
 ctx2.setTimeout=setTimeout;ctx2.clearTimeout=clearTimeout;
 vm.runInContext(slice,ctx2);
 const out=await ctx2.imageLookup('Kenia Monge');
 assert.ok(out&&out.images.length===1);
 assert.equal(out.images[0].src,'https://img/monge.jpg');
 const out2=await ctx2.imageLookup('Kenya Monhe');
 assert.equal(out2,null);
});

test('bingImageLookup drops results whose titles lack the surname',async()=>{
 const ctx3=vm.createContext({});
 const slice=source.slice(source.indexOf('async function bingImageLookup'),source.indexOf('const PERSON_RE='));
 const html='x {"murl":"https://img/her.jpg","turl":"https://th/her.jpg","purl":"https://news/1","t":"Kenia Monge vigil held in Denver"} y {"murl":"https://img/kenya.jpg","turl":"https://th/kenya.jpg","purl":"https://travel/2","t":"Kenya safari tours and landscapes"} z';
 ctx3.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:html})}}}};
 ctx3.URL=URL;
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),ctx3);
 vm.runInContext(slice,ctx3);
 const out=await ctx3.bingImageLookup('Kenia Monge');
 assert.ok(out&&out.images.length===1);
 assert.equal(out.images[0].full,'https://img/her.jpg');
 assert.equal(out.images[0].title,'Kenia Monge vigil held in Denver');
 assert.equal(out.images[0].credit,'news','Bing credit is the source site domain');
});

test('ensureMention search order: Bing first for people and unknown full names, library first for places',async()=>{
 const slice=source.slice(source.indexOf('function ensureMention(it){'),source.indexOf('function updateMentionCard(){'));
 assert.ok(slice.includes('ensureMention'),'ensureMention slice present');
 const run=async(kind,{name='Some Name',ov={images:[{src:'ov'}]},bing={images:[{src:'bing'}]}}={})=>{
  const calls=[];
  const ctx4=vm.createContext({});
  ctx4.mentionState={resolved:new Map(),pending:new Set(),current:null};
  ctx4.mentionKind=async()=>kind;
  ctx4.imageLookup=async()=>{calls.push('openverse');return ov};
  ctx4.bingImageLookup=async(n,loose)=>{calls.push('bing:'+!!loose);return bing};
  vm.runInContext(slice,ctx4);
  ctx4.ensureMention({key:'x',name});
  await new Promise(r=>setTimeout(r,30));
  return calls;
 };
 assert.deepEqual(await run('person'),['bing:true'],'people: Bing first with loose retry armed');
 assert.deepEqual(await run('place'),['openverse'],'places: library first');
 assert.deepEqual(await run('unknown'),['bing:true'],'unknown full names (Emile Decker): Bing first with the loose filter');
 assert.deepEqual(await run('unknown',{bing:null}),['bing:true','openverse'],'unknown full names fall back to the library when Bing has nothing');
 assert.deepEqual(await run('unknown',{name:'Blorp'}),[],'unknown single words are rejected before any search');
});
test('bingImageLookup loose retry rescues a garbled surname, strict stays empty',async()=>{
 const slice=source.slice(source.indexOf('async function bingImageLookup'),source.indexOf('const PERSON_RE='));
 const html='m {"murl":"https://img/money.jpg","turl":"https://th/money.jpg","purl":"https://fx/0","t":"Kenya shilling banknotes and coins"} x {"murl":"https://img/her.jpg","turl":"https://th/her.jpg","purl":"https://news/1","t":"Kenia Monge vigil held in Denver"} y {"murl":"https://img/her2.jpg","turl":"https://th/her2.jpg","purl":"https://news/2","t":"Family of Kenia Monge speaks out"} z';
 const mk=()=>{const c=vm.createContext({});c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:html})}}}};c.URL=URL;vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);vm.runInContext(slice,c);return c};
 const strictOut=await mk().bingImageLookup('Kenya Monhe');
 assert.equal(strictOut,null,'no caption contains "Monhe", so strict finds nothing');
 const looseOut=await mk().bingImageLookup('Kenya Monhe',true);
 assert.ok(looseOut&&looseOut.images.length===2,'loose retry keeps only near-spellings of the full name');
 assert.equal(looseOut.images[0].full,'https://img/her.jpg');
 assert.ok(!looseOut.images.some(i=>i.full.includes('money')),'the Kenya money photo is filtered out');
});

test('mention photo replaces the player artwork for 10 seconds, then restores it',()=>{
 const ctx5=vm.createContext({});
 const els={};
 const el=()=>({innerHTML:'',textContent:'',hidden:true,setAttribute(){}});
 ctx5.$=id=>els[id]||(els[id]=el());
 vm.runInContext("var fullArtKey='';",ctx5);
 ctx5.S={current:'ep1',episodes:{ep1:{id:'ep1',title:'MURDERED: Kenia Monge',show:'sh1',art:'https://img/episode.jpg'}},shows:{sh1:{title:'Crime Junkie'}},downloads:{},settings:{back:15,forward:30,adSkip:false}};
 ctx5.audio={currentTime:0,paused:true};
 ctx5.art=()=>'EPISODE_ART';
 ctx5.updateSpeedLabels=()=>{};
 ctx5.prepareMentions=()=>{};ctx5.ensureMention=()=>{};
 ctx5.esc=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;');
 ctx5.mentionState={id:'ep1',done:true,preparing:false,lastTry:Date.now(),items:[{key:'kenya monhe',name:'Kenya Monhe',times:[100,300]}],resolved:new Map([['kenya monhe',{images:[{src:'https://th/her.jpg',credit:'denverpost.com'}]}]]),shownKey:null};
 const rfp=source.slice(source.indexOf('function renderFullPlayer(e){'),source.indexOf('function renderPlayer(){'));
 const upd=source.slice(source.indexOf('function updateMentionCard(){'),source.indexOf('function dismissMention(){'));
 vm.runInContext(rfp+upd,ctx5);
 ctx5.renderFullPlayer(ctx5.S.episodes.ep1);
 const at=t=>{ctx5.audio.currentTime=t;ctx5.updateMentionCard();return els.fullArt.innerHTML};
 assert.equal(at(99),'EPISODE_ART','podcast artwork before the mention');
 const shown=at(105);
 assert.ok(shown.includes('https://th/her.jpg')&&shown.includes('Kenya Monhe')&&shown.includes('denverpost.com'),'photo with name and credit replaces the artwork');
 assert.equal(at(109),shown,'photo stays through the 10 seconds');
 assert.equal(at(111),'EPISODE_ART','podcast artwork restored after 10 seconds');
 assert.ok(at(305).includes('https://th/her.jpg'),'photo returns at the next mention');
});

test('prepareMentions anchors bare first names and garbled spellings to the episode title',async()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 assert.ok(prepSlice.includes('prepareMentions')&&!prepSlice.includes('updateMentionCard'),'prepareMentions slice is exact');
 const setup=(title,lines)=>{
  const c=vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
  c.mentionState={id:null,items:[],resolved:new Map(),pending:new Set(),shownKey:null,token:0,preparing:false,done:false,lastTry:0};
  c.S={episodes:{ep1:{title,show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
  c.storedTranscript=async()=>({lines,complete:true});
  c.transcriptJob=null;c.adEpisode=null;c.adRecord=null;c.navigator={onLine:true};
  vm.runInContext(prepSlice,c);
  return c;
 };
 // Bethany: the transcript only ever says "Bethany"
 const cB=setup('MISSING: Bethany Decker',[
  {t:30,text:'Bethany was living in Ashburn with her husband that year.'},
  {t:134,text:'And Bethany told her friends she was scared.'},
  {t:200,text:'Nobody has seen Bethany since that night in January.'},
 ]);
 await cB.prepareMentions('ep1');
 const bItems=cB.mentionState.items;
 assert.ok(bItems.some(i=>i.name==='Bethany Decker'),'bare Bethany is anchored to Bethany Decker');
 assert.deepEqual(JSON.parse(JSON.stringify(bItems.find(i=>i.name==='Bethany Decker').times)),[30,134,200],'her mention times carry over');
 assert.ok(!bItems.some(i=>i.name==='Bethany'),'no bare Bethany item remains');
 // Kenia: the transcript garbles her, the title spells her right
 const cK=setup('MURDERED: Kenia Monge',[
  {t:41,text:'It is the spring of 2011, and Kenya Monhe is nineteen years old.'},
  {t:96,text:'Witnesses say Kenya Monhe left the club with a man.'},
 ]);
 await cK.prepareMentions('ep1');
 const kItems=cK.mentionState.items;
 assert.ok(kItems.some(i=>i.name==='Kenia Monge'),'garbled Kenya Monhe folds into the title spelling Kenia Monge');
 assert.deepEqual(JSON.parse(JSON.stringify(kItems.find(i=>i.name==='Kenia Monge').times)),[41,96]);
 assert.ok(!kItems.some(i=>i.name==='Kenya Monhe'),'no garbled item remains');
});

test('surname matching is exact-word: Deckers the painter no longer counts as Decker',async()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 c.localStorage={getItem:()=>null,setItem:()=>{}};c.imgCache={};
 c.fetch=async()=>({json:async()=>({results:[
  {title:'File:Emile Deckers.jpg',creator:'Will Paisible',url:'https://upload.wikimedia.org/wikipedia/commons/7/75/Emile_Deckers.jpg',thumbnail:'https://t.example/deckers.jpg',foreign_landing_url:'https://commons.wikimedia.org/wiki/File:Emile_Deckers.jpg'},
  {title:'Emile Decker in court, 2011',creator:'Staff Photo',url:'https://news.example/emile-decker.jpg',thumbnail:'https://t.example/emile.jpg',foreign_landing_url:'https://news.example/story'},
 ]})});
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('async function bingImageLookup')),c);
 const out=await c.imageLookup('Emile Decker');
 assert.ok(out&&out.images.length===1,'only the exact-surname photo survives');
 assert.equal(out.images[0].credit,'Staff Photo');
 // Bing strict pass applies the same rule
 const b=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),b);
 const obj=(murl,t)=>`{"murl":"${murl}","turl":"${murl}?thumb=1","t":"${t}","purl":"https://news.example/story"}`;
 const html=obj('https://img.example/painter.jpg','Emile Deckers portrait')+obj('https://img.example/husband.jpg','Emile Decker appears in court');
 b.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:html})}}}};
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),b);
 vm.runInContext(source.slice(source.indexOf('async function bingImageLookup'),source.indexOf('const PERSON_RE')),b);
 const bout=await b.bingImageLookup('Emile Decker',false);
 assert.ok(bout&&bout.images.length===1,'Bing strict pass drops Deckers too');
 assert.equal(bout.images[0].full,'https://img.example/husband.jpg');
});

test('unclassified full names ask Bing before the photo library',async()=>{
 const c=vm.createContext({});
 c.mentionState={resolved:new Map(),pending:new Set()};
 c.mentionKind=async()=>'unknown';
 const order=[];
 c.bingImageLookup=async()=>{order.push('bing');return{images:[{src:'b.jpg',credit:'news.example'}]}};
 c.imageLookup=async()=>{order.push('library');return{images:[{src:'l.jpg',credit:'Lib'}]}};
 vm.runInContext(source.slice(source.indexOf('function ensureMention'),source.indexOf('function updateMentionCard')),c);
 c.ensureMention({name:'Emile Decker',key:'emile decker',times:[0]});
 await new Promise(r=>setTimeout(r,20));
 assert.deepEqual(order,['bing'],'Bing is tried first for an unclassified full name');
 assert.equal(c.mentionState.resolved.get('emile decker').images[0].src,'b.jpg');
});

test('a mention photo that fails to load is dropped and the next photo is tried',()=>{
 const c=vm.createContext({});
 c.mentionState={resolved:new Map([['emile decker',{images:[{src:'bad.jpg',credit:'X'},{src:'good.jpg',credit:'Y'}]}]]),pending:new Set()};
 c.S={episodes:{},current:null};c.renderFullPlayer=()=>{};c.updateMentionCard=()=>{};c.esc=s=>s;
 vm.runInContext(source.slice(source.indexOf('let mentionArt=null;'),source.indexOf('function dismissMention')),c);
 c.setMentionArt({id:'ep1',stamp:'emile decker:120',src:'bad.jpg',name:'Emile Decker',credit:'X'});
 c.mentionImgError();
 const d=c.mentionState.resolved.get('emile decker');
 assert.equal(d.images.length,1,'the broken photo is removed from the set');
 assert.equal(d.images[0].src,'good.jpg','the next photo becomes the candidate');
});

test('mug shots are dropped and solo-name photos rank first (Bethany Decker set)',async()=>{
 const c=vm.createContext({});
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:''})}}}};c.URL=URL;
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 const obj=(murl,t,pu)=>`{"murl":"${murl}","turl":"${murl}?th=1","t":"${t}","purl":"${pu}"}`;
 const html=[
  obj('https://img.example/group.jpg','Ronald Roldan charged; Bethany Decker remembered at vigil','https://news.example/1'),
  obj('https://img.example/her.jpg','Bethany Decker','https://news.example/2'),
  obj('https://img.example/mug.jpg','Ronald Roldan mugshot in Bethany Decker case','https://news.example/3'),
 ].join(' ');
 c.window.Capacitor.Plugins.CapacitorHttp.get=async()=>({data:html});
 vm.runInContext(source.slice(source.indexOf('async function bingImageLookup'),source.indexOf('const PERSON_RE')),c);
 const out=await c.bingImageLookup('Bethany Decker',true);
 assert.ok(out,'a photo set is returned');
 assert.ok(!out.images.some(i=>i.full.includes('mug.jpg')),'the mug shot is dropped');
 assert.equal(out.images[0].full,'https://img.example/her.jpg','her solo photo ranks first');
 assert.equal(out.images[out.images.length-1].full,'https://img.example/group.jpg','the photo naming someone else ranks last');
 // Openverse path drops mug shots too
 const o=vm.createContext({});
 o.localStorage={getItem:()=>null,setItem:()=>{}};o.imgCache={};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),o);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function bingImageLookup')),o);
 o.fetch=async()=>({json:async()=>({results:[
  {title:'Bethany Decker mugshot released',creator:'Wire',url:'https://img.example/mug2.jpg',thumbnail:'https://img.example/mug2.jpg',foreign_landing_url:'https://news.example/9'},
  {title:'Bethany Decker smiling outdoors',creator:'Family Photo',url:'https://img.example/her2.jpg',thumbnail:'https://img.example/her2.jpg',foreign_landing_url:'https://news.example/10'},
 ]})});
 const oout=await o.imageLookup('Bethany Decker');
 assert.ok(oout&&oout.images.length===1&&oout.images[0].full==='https://img.example/her2.jpg','library path drops the mug shot too');
});

test('sentence boundaries never glue names together ("Bethany. She")',async()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 const setup=(title,lines)=>{
  const c=vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
  c.mentionState={id:null,items:[],resolved:new Map(),pending:new Set(),shownKey:null,token:0,preparing:false,done:false,lastTry:0};
  c.S={episodes:{ep1:{title,show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
  c.storedTranscript=async()=>({lines,complete:true});
  c.transcriptJob=null;c.adEpisode=null;c.adRecord=null;c.navigator={onLine:true};
  vm.runInContext(prepSlice,c);
  return c;
 };
 const cS=setup('MISSING: Bethany Decker',[
  {t:10,text:'They kept searching for Bethany. She had vanished without a trace.'},
  {t:40,text:'Nobody had seen Bethany. The trail went cold that winter.'},
  {t:70,text:'The file was reviewed by Dr. Patel in Loudoun County.'},
 ]);
 await cS.prepareMentions('ep1');
 const items=cS.mentionState.items;
 assert.ok(!items.some(i=>i.name==='Bethany. She'||i.name==='Bethany She'),'no glued "Bethany. She" item');
 assert.ok(!items.some(i=>i.key.includes('bethany she')),'no glued key in any form');
 const bd=items.find(i=>i.name==='Bethany Decker');
 assert.ok(bd,'sentence-final Bethany still anchors to Bethany Decker');
 assert.deepEqual(JSON.parse(JSON.stringify(bd.times)),[10,40],'both sentence-final mentions kept');
 assert.ok(!items.some(i=>i.name==='Patel'),'Dr. Patel is not split at the abbreviation');
 assert.ok(items.some(i=>i.name.includes('Patel')),'the Patel mention survives whole');
});

test('buildEpisodeInsights generates chapters, summary bullets and key names from a transcript',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup')),c);
 const lines=[
  {t:0,text:'Welcome back to the show. Today we are telling the story of a young woman from Virginia.'},
  {t:30,text:'Bethany Decker was twenty one years old and pregnant when she vanished in January of twenty eleven.'},
  {t:70,text:'Bethany Decker had been living in Ashburn with her husband Emile during that year.'},
  {t:120,text:'Friends say Bethany Decker told them she was scared of a man she had been seeing.'},
  {t:180,text:'That man was Ronald Roldan, and he had a history that worried her friends deeply.'},
  {t:240,text:'She was last seen at her apartment complex on the night of January twenty ninth.'},
  {t:300,text:'When she missed work the next morning, her coworkers knew something was wrong immediately.'},
  {t:360,text:'Her car was still in the parking lot and her phone went straight to voicemail.'},
  {t:430,text:'Police searched the apartment and found no signs of a struggle inside it.'},
  {t:500,text:'The case went cold for years while her family kept searching for answers.'},
  {t:600,text:'Welcome back. Years later, Detective Ramos took a fresh look at the case file.'},
  {t:660,text:'Detective Ramos reinterviewed witnesses and found statements that did not line up.'},
  {t:720,text:'Detective Ramos focused on the timeline of that last night in Ashburn.'},
  {t:790,text:'New records showed phone calls that placed Ronald Roldan near the apartment that evening.'},
  {t:860,text:'Prosecutors eventually charged Ronald Roldan in connection with her disappearance.'},
  {t:930,text:'Her family finally heard the charges read aloud in a Loudoun County courtroom.'},
  {t:1000,text:'The courtroom was silent as the judge described the evidence in the case.'},
  {t:1100,text:'Today the search for Bethany continues, and her family asks anyone with information to call.'},
  {t:1200,text:'If you know anything about that night, please contact the Loudoun County sheriff office.'},
 ];
 const ins=c.buildEpisodeInsights({lines,duration:1210,audioKey:'k1'},[{start:560,end:600}]);
 assert.ok(ins,'insights are built');
 assert.equal(ins.key,'k1','insights are keyed to the recording');
 assert.equal(ins.chapters[0].t,0,'the first chapter starts at 0');
 assert.ok(ins.chapters.some(x=>x.t===600),'a chapter starts where the commercial break ends');
 const ts=ins.chapters.map(x=>x.t);
 assert.ok(ts.every((v,i)=>i===0||v>ts[i-1]),'chapter starts strictly increase');
 assert.ok(ts.every((v,i)=>((ts[i+1]??1210)-v)<=660),'no chapter runs longer than about ten minutes');
 assert.ok(ins.chapters.some(x=>x.title==='Bethany Decker'),'a chapter is titled by its featured person');
 assert.ok(ins.bullets.length>=3,'the summary has at least three bullets');
 assert.ok(ins.bullets.every(b=>/[.!?]$/.test(b)),'bullets are complete sentences');
 const allText=lines.map(l=>l.text).join(' ').toLowerCase();
 assert.ok(ins.bullets.every(b=>allText.includes(b.replace(/[.!?]$/,'').toLowerCase())),'bullets are real sentences from the transcript');
 assert.ok(ins.names.includes('Bethany Decker'),'key names include the featured person');
 assert.equal(c.buildEpisodeInsights({lines:[{t:0,text:'Hello there.'},{t:5,text:'Bye now.'}]}),null,'a nearly empty transcript yields no insights');
});

test('newsPhotoFromHtml pulls the headline photo only from articles naming the person',()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('function newsPhotoFromHtml'),source.indexOf('const PERSON_RE')),c);
 const page='https://www.cbc.ca/news/canada/edmonton/amber-tuccaro-1.1234567';
 const html='<html><head><meta property="og:title" content="Amber Tuccaro\'s final phone call released by Alberta RCMP"><meta property="og:image" content="https://i.cbc.ca/1.2345678.1699999999!/fileImage/httpImage/image.jpg_gen/derivatives/16x9_1180/amber-tuccaro.jpg"></head></html>';
 const got=c.newsPhotoFromHtml(html,page,'Amber Tuccaro');
 assert.ok(got,'a news photo is pulled when the headline names her');
 assert.equal(got.credit,'cbc.ca','the photo is credited to the news site');
 assert.ok(got.src.includes('amber-tuccaro.jpg'),'the article main photo is used');
 assert.equal(c.newsPhotoFromHtml(html,page,'Henry McCabe'),null,'an article about someone else yields nothing');
 const mug='<html><head><meta property="og:title" content="Amber Tuccaro suspect in custody"><meta property="og:image" content="https://cdn.example.com/mugshot-123.jpg"></head></html>';
 assert.equal(c.newsPhotoFromHtml(mug,page,'Amber Tuccaro'),null,'mug shots are rejected');
 const garbled='<html><head><meta property="og:title" content="Family of Amber Tucaro still seeking answers"><meta property="og:image" content="/images/amber.jpg"></head></html>';
 const g2=c.newsPhotoFromHtml(garbled,'https://www.ctvnews.ca/canada/story-1','Amber Tuccaro');
 assert.ok(g2&&g2.src==='https://www.ctvnews.ca/images/amber.jpg','a one-letter-off headline spelling still counts and relative image URLs resolve');
});
test('newsImageLookup stays off the web (native app only)',async()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('function newsPhotoFromHtml'),source.indexOf('const PERSON_RE')),c);
 assert.equal(await c.newsImageLookup('Amber Tuccaro'),null,'without the native http plugin there is no news pull');
});

test('title anchoring tolerates a two-edit garble (Amber Tocaro -> Amber Tuccaro)',async()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 assert.equal(c.nearName('tocaro','tuccaro'),false,'the general rule stays at one edit');
 assert.equal(c.nearName2('tocaro','tuccaro'),true,'the title rule allows two edits');
 c.mentionState={id:null,items:[],resolved:new Map(),pending:new Set(),shownKey:null,token:0,preparing:false,done:false,lastTry:0};
 c.S={episodes:{ep1:{title:'MURDERED: Amber Tuccaro // Henry McCabe',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 c.storedTranscript=async()=>({lines:[
  {t:176,text:'Amber Tocaro was twenty six years old when she got into that vehicle.'},
  {t:210,text:'The last phone call of Amber Tocaro was recorded by the man driving.'},
  {t:260,text:'Police released the recording of Amber Tocaro asking where they were going.'},
  {t:1204,text:'Henry McCabe was found in the lake weeks after he disappeared.'},
  {t:1300,text:'The family of Henry McCabe still wants answers about that night.'},
 ],complete:true});
 c.transcriptJob=null;c.adEpisode=null;c.adRecord=null;c.navigator={onLine:true};
 vm.runInContext(prepSlice,c);
 await c.prepareMentions('ep1');
 const items=c.mentionState.items;
 const amber=items.find(i=>i.name==='Amber Tuccaro');
 assert.ok(amber,'the two-edit garble folds into the title spelling Amber Tuccaro');
 assert.deepEqual(JSON.parse(JSON.stringify(amber.times)),[176,210,260],'her mention times carry over');
 assert.ok(!items.some(i=>i.name==='Amber Tocaro'),'no garbled item remains');
 assert.ok(items.some(i=>i.name==='Henry McCabe'),'the second title name is untouched');
});

test('invalidateMentions rebuilds the mention list after a transcript repair',async()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 c.mentionState={id:null,items:[],resolved:new Map(),pending:new Set(),shownKey:null,token:0,preparing:false,done:false,lastTry:0};
 c.S={episodes:{ep1:{title:'MURDERED: Amber Tuccaro // Henry McCabe',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 let lines=[
  {t:176,text:'Amber Tocaro was twenty six years old when she got into that vehicle.'},
  {t:210,text:'The last phone call of Amber Tocaro was recorded by the man driving.'},
 ];
 c.storedTranscript=async()=>({lines,complete:true});
 c.transcriptJob=null;c.adEpisode=null;c.adRecord=null;c.navigator={onLine:true};c.setMentionArt=()=>{};
 vm.runInContext(prepSlice,c);
 await c.prepareMentions('ep1');
 let amber=c.mentionState.items.find(i=>i.name==='Amber Tuccaro');
 assert.ok(amber,'her name is anchored before the repair');
 assert.deepEqual(JSON.parse(JSON.stringify(amber.times)),[176,210]);
 // The repair lands: a new mention of her inside the old hole.
 lines=[...lines,{t:226,text:'Amber flew from her hometown to Edmonton with her young son.'}];
 c.invalidateMentions('ep1');
 assert.equal(c.mentionState.done,false,'the mention list is marked stale');
 assert.equal(c.mentionState.items.length,0,'stale mentions are cleared');
 await c.prepareMentions('ep1');
 amber=c.mentionState.items.find(i=>i.name==='Amber Tuccaro');
 assert.ok(amber,'still anchored after the rebuild');
 assert.deepEqual(JSON.parse(JSON.stringify(amber.times)),[176,210,226],'the repaired mention joins her times');
});

test('anchoredMentions builds the episode list core: anchored, show-filtered, first-mention order',()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 c.S={episodes:{ep1:{title:'MURDERED: Amber Tuccaro // Henry McCabe',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(prepSlice,c);
 const lines=[
  {t:100,text:'Welcome back to Crime Junkie, the show about true crime stories.'},
  {t:176,text:'Amber Tocaro was twenty six years old when she got into that vehicle.'},
  {t:210,text:'The last phone call of Amber Tocaro was recorded by the man driving.'},
  {t:226,text:'Amber flew from her hometown to Edmonton with her young son.'},
  {t:400,text:'Connie Walker covered the case for the CBC in her own series.'},
 ];
 const items=c.anchoredMentions(lines,'ep1');
 const amber=items.find(i=>i.name==='Amber Tuccaro');
 assert.ok(amber,'the garbled spelling anchors to the title name');
 assert.deepEqual(JSON.parse(JSON.stringify(amber.times)),[176,210,226],'all her mention times merge in order');
 assert.ok(!items.some(i=>i.key.includes('crime junkie')),'the show title itself is filtered out');
 assert.equal(items[0].name,'Amber Tuccaro','rows sort by first mention');
 assert.ok(items.some(i=>i.name==='Connie Walker'),'other full names are kept');
});
test('mentionGateOk passes people, places and multiword unknowns only',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function mentionGateOk'),source.indexOf('function updateMentionCard')),c);
 assert.equal(c.mentionGateOk('person','Amber Tuccaro'),true);
 assert.equal(c.mentionGateOk('place','Fort McMurray'),true);
 assert.equal(c.mentionGateOk('unknown','Amber Tuccaro'),true);
 assert.equal(c.mentionGateOk('unknown','Amber'),false,'a bare unknown first name is gated out');
 assert.equal(c.mentionGateOk('other','Golden State Killer'),false);
});
test('Show notes renders the Mentioned section and drops the Key names line',()=>{
 assert.ok(source.includes('id="mentionList"'),'the details page has the mention list container');
 assert.ok(source.includes('renderMentionList(id)'),'the details page builds the list');
 assert.ok(!source.includes('Key names:'),'the summary no longer duplicates names as a text line');
});

test('extractMentions splits people glued together with "and"',()=>{
 const items=extractMentions([
  {t:10,text:'He said Diana and Corey went to the fair that day.'},
  {t:20,text:'Later, Diana and Corey were seen near the rides.'},
  {t:30,text:'Corey Bober and I left before the fair closed.'},
  {t:40,text:'Everyone agreed Corey Bober and I had left early.'},
 ]);
 const names=items.map(i=>i.name);
 assert.ok(names.includes('Diana'),'Diana stands as her own mention');
 const bober=items.find(i=>i.name==='Corey Bober');
 assert.ok(bober,'the full name survives the split intact');
 assert.deepEqual(bober.times,[10,20,30,40],'bare Corey mentions merge into Corey Bober, as designed');
 assert.ok(!names.some(n=>n.includes(' and ')),'no glued names remain');
});

test('anchoredMentions folds a three-edit surname garble when the first name matches the title',()=>{
 const prepSlice=source.slice(source.indexOf('async function prepareMentions'),source.indexOf('async function imageLookup'));
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(prepSlice,c);
 const lines=[
  {t:99,text:'Misty Kopsie was last seen at the Washington State Fair.'},
  {t:150,text:'The search for Misty Kopsie continued through the night.'},
  {t:200,text:'Her classmate Misty Smith was interviewed by police.'},
 ];
 const items=c.anchoredMentions(lines,'ep1');
 const misty=items.find(i=>i.name==='Misty Copsey');
 assert.ok(misty,'the garbled spelling anchors to the title name');
 assert.deepEqual(JSON.parse(JSON.stringify(misty.times)),[99,150],'her mention times merge under the correct spelling');
 assert.ok(items.some(i=>i.name==='Misty Smith'),'a different person with the same first name is not folded in');
});

test('mention artwork shows the whole photo (contain) over a blurred fill',()=>{
 const c=vm.createContext({});
 c.mentionState={resolved:new Map(),pending:new Set()};c.S={episodes:{},current:null};c.renderFullPlayer=()=>{};c.updateMentionCard=()=>{};c.esc=s=>s;
 vm.runInContext(source.slice(source.indexOf('let mentionArt=null;'),source.indexOf('function dismissMention')),c);
 c.setMentionArt({id:'ep1',stamp:'misty copsey:99',src:'wide.jpg',name:'Misty Copsey',credit:'News'});
 const html=c.mentionArtHTML();
 assert.ok(html.includes('mention-art-bg'),'a blurred backdrop layer is rendered');
 assert.ok(html.includes('mention-art-img'),'the main photo layer is rendered');
 assert.ok(html.includes('mentionImgError()'),'the broken-photo guard stays wired');
 assert.ok(html.includes('Misty Copsey'),'the caption still names the person');
 const css=fs.readFileSync(__dirname+'/../index.html','utf8');
 assert.ok(css.includes('.mention-art-img{')&&css.includes('object-fit:contain'),'the main photo fits whole inside the square — no cropping');
 assert.ok(css.includes('.mention-art-bg{')&&css.includes('blur('),'the backdrop is the same photo, blurred');
});

test('extractMentions keeps a possessive with the person, not the thing possessed',()=>{
 const items=extractMentions([
  {t:10,text:'He was working for Ruben’s Boss at the fair office that night.'},
  {t:20,text:'She said Ruben’s Boss had sent him home early.'},
  {t:30,text:'Then Ruben was seen near the fairground gates.'},
  {t:40,text:'Later that night, Ruben called his mother from a pay phone.'},
 ]);
 assert.ok(!items.some(i=>/boss/i.test(i.name)),'no "Ruben’s Boss" item survives');
 const ruben=items.find(i=>i.name==='Ruben');
 assert.ok(ruben,'Ruben is a mention in his own right');
 assert.deepEqual(ruben.times,[10,20,30,40],'the possessive mentions count for Ruben');
});

test('extractMentions folds an apostrophe-less possessive into the bare name',()=>{
 const items=extractMentions([
  {t:10,text:'He was working for Rubens Boss at the fair office that night.'},
  {t:20,text:'She said Rubens Boss had sent him home early.'},
  {t:30,text:'Then Ruben was seen near the fairground gates.'},
  {t:40,text:'Later that night, Ruben called his mother from a pay phone.'},
 ]);
 assert.ok(!items.some(i=>/boss/i.test(i.name)),'the glued possessive item is gone');
 const ruben=items.find(i=>i.name==='Ruben');
 assert.ok(ruben,'Ruben keeps his mentions');
 assert.deepEqual(ruben.times,[10,20,30,40],'the glued mentions move to Ruben');
});

test('assocCandidatesFromBlocks requires two listings and a same-listing link to the main person',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const blocks=[
  'Ruben Schmidt was questioned in the Copsey case in Puyallup.',
  'Where is Ruben Schmidt now? The disappearance of Misty Copsey still haunts the town.',
  'Photos of Ruben Schmidt from the nineties.',
  'Ruben Diaz won the local raffle on Saturday.',
 ];
 assert.equal(c.assocCandidatesFromBlocks(blocks,'Ruben','Misty Copsey'),'Ruben Schmidt');
 assert.equal(c.assocCandidatesFromBlocks(['Ruben Diaz met Ruben Diaz at lunch.'],'Ruben','Misty Copsey'),null,'one listing is not enough');
 assert.equal(c.assocCandidatesFromBlocks(['Ruben Schmidt did it.','Ruben Schmidt again.'],'Ruben','Misty Copsey'),null,'no listing links him to the main person: no resolution');
 // The 4.0.78 failure, replayed: sports headlines about a different Ruben
 // elsewhere in the results must not win over the case listings.
 const polluted=[
  'Ruben Must Go: United boss under pressure after another defeat.',
  'Ruben Must Win: the next three games decide his future.',
  ...blocks,
 ];
 assert.equal(c.assocCandidatesFromBlocks(polluted,'Ruben','Misty Copsey'),'Ruben Schmidt','headline words never resolve');
 const html='<ul><li class="b_algo"><h2>A</h2><p>'+blocks[0]+'</p></li><li class="b_algo"><h2>B</h2><p>'+blocks[1]+'</p></li></ul><div class="b_footer">Ruben Must Ruben Must</div>';
 const parsed=c.assocResultBlocks(html);
 assert.equal(parsed.length,2,'only real result listings are read');
 assert.ok(!parsed.some(b=>b.includes('Ruben Must')),'page furniture is excluded');
});

test('resolveAssociations gives a heavily mentioned first name its full name',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const page='<ul><li class="b_algo"><h2>Ruben Schmidt questioned</h2><p>Ruben Schmidt was questioned in the Copsey case in Puyallup.</p></li><li class="b_algo"><h2>Where is Ruben Schmidt now?</h2><p>Misty Copsey vanished in 1992 and Ruben Schmidt lived nearby.</p></li><li class="b_algo"><h2>Photos</h2><p>Photos of Ruben Schmidt from the nineties.</p></li></ul>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:page})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 const ruben=out.find(i=>i.name==='Ruben Schmidt');
 assert.ok(ruben,'the first name resolves to the full name');
 assert.deepEqual(JSON.parse(JSON.stringify(ruben.times)),[10,20,30,40,50,60],'his mention times carry over');
 assert.equal(ruben.via,'Ruben','the report can show where the full name came from');
 assert.ok(!out.some(i=>i.key==='ruben'),'the bare first name is replaced');
});

test('rankMentionImages uses a booking photo only as a last resort, and never another person’s',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 const clean={src:'a',full:'a',link:'https://news/1',title:'Ruben Schmidt in 1992'};
 const ownMug={src:'b',full:'b',link:'https://news/2',title:'Ruben Schmidt mugshot'};
 const otherMug={src:'c',full:'c',link:'https://news/3',title:'Ronald Roldan mugshot'};
 assert.equal(c.rankMentionImages([ownMug],'Ruben Schmidt').length,0,'booking photos stay out by default');
 assert.deepEqual(c.rankMentionImages([ownMug],'Ruben Schmidt',true).map(i=>i.src),['b'],'his own booking photo is the last resort');
 assert.deepEqual(c.rankMentionImages([clean,ownMug],'Ruben Schmidt',true).map(i=>i.src),['a'],'a clean photo still wins outright');
 assert.equal(c.rankMentionImages([otherMug],'Bethany Decker',true).length,0,'someone else’s booking photo is never used');
});

test('lookupMentionPhotos falls back to the person’s own booking photo when nothing else exists',async()=>{
 const c=vm.createContext({});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const obj=(murl,t,pu)=>`{"murl":"${murl}","turl":"${murl}?th=1","t":"${t}","purl":"${pu}"}`;
 const imgHtml=obj('https://img.example/mug.jpg','Ruben Schmidt mugshot','https://news.example/ruben-story');
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('/images/')?imgHtml:'<html></html>'})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.lookupMentionPhotos('Ruben Schmidt','unknown');
 assert.ok(d&&d.images.length===1,'the booking photo comes through on the last-resort pass');
 assert.ok(/mugshot/.test(d.images[0].title),'and it is the booking photo');
});

test('resolveAssociations tries another query phrasing when the first resolves nothing',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const junk='<ul><li class="b_algo"><p>Ruben Blades performs Misty with his orchestra.</p></li><li class="b_algo"><p>Ruben Blades tour dates announced for spring.</p></li></ul>';
 const good='<ul><li class="b_algo"><h2>Ruben Schmidt questioned</h2><p>Ruben Schmidt was questioned in the Copsey case in Puyallup.</p></li><li class="b_algo"><h2>Where is Ruben Schmidt now?</h2><p>Misty Copsey vanished in 1992 and Ruben Schmidt lived nearby.</p></li><li class="b_algo"><h2>Photos</h2><p>Photos of Ruben Schmidt from the nineties.</p></li></ul>';
 let calls=0;
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>{calls++;return{data:decodeURIComponent(url).includes('"Misty Copsey"')?junk:good}}}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(out.some(i=>i.name==='Ruben Schmidt'),'the second phrasing resolves him');
 assert.ok(calls>=2,'more than one phrasing was tried');
});

test('assocNameFromArticle and assocArticleLinks find the surname inside the articles',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const article='Ruben Schmidt was a regular at the fair. Police questioned Ruben Schmidt for hours. Misty Copsey vanished that night. Ruben Schmidt denied knowing her. Years later, Ruben Schmidt still lives in town.';
 assert.equal(c.assocNameFromArticle(article,'Ruben','Misty Copsey'),'Ruben Schmidt');
 assert.equal(c.assocNameFromArticle(article.replaceAll('Copsey','Smith'),'Ruben','Misty Copsey'),null,'the article must be about the main person');
 assert.equal(c.assocNameFromArticle('Ruben Schmidt met Ruben Schmidt once. Copsey.','Ruben','Misty Copsey'),null,'two mentions are not enough in an article');
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/case-story">Case update</a></h2><p>Ruben was questioned in the Copsey case.</p></li><li class="b_algo"><h2><a href="https://songs.example/misty">Misty the song</a></h2><p>Ruben Blades performs the classic.</p></li></ul>';
 assert.equal(JSON.stringify(c.assocArticleLinks(serp,'Ruben','Copsey')),JSON.stringify(['https://news.example/case-story']),'only case-related listings are followed');
});

test('resolveAssociations follows article links when the listings never print the surname',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/case-story">Case update</a></h2><p>Ruben was questioned by police in the Copsey case.</p></li><li class="b_algo"><h2>Gallery</h2><p>Ruben Schmidt photo gallery from the fair days.</p></li></ul>';
 const article='Ruben Schmidt was a regular at the fair. Police questioned Ruben Schmidt for hours. Misty Copsey vanished that night. Ruben Schmidt denied knowing her. Years later, Ruben Schmidt still lives in town.';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?article:serp})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(out.some(i=>i.name==='Ruben Schmidt'),'the article gives him his full name');
});

test('resolveAssociations never treats a title as a first name',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 let calls=0;
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>{calls++;return{data:''}}}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Sergeant',key:'sergeant',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(out.some(i=>i.name==='Sergeant'),'the title stays a title');
 assert.equal(calls,0,'no search is wasted on it');
});

test('assocDDG reads result titles, snippets and real article URLs',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const html='<div class="result"><h2><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnews.example%2Fcase-story&rut=abc">Ruben Schmidt questioned</a></h2><a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">Ruben Schmidt was questioned in the Copsey case.</a></div>';
 const dd=c.assocDDG(html);
 assert.equal(dd.blocks.length,1);
 assert.ok(dd.blocks[0].includes('Ruben Schmidt was questioned in the Copsey case.'));
 assert.equal(dd.links[0],'https://news.example/case-story','the redirect wrapper is unwrapped');
});

test('resolveAssociations cross-checks a listing sighting against an article',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 // The surname appears in exactly ONE listing (not enough alone) and the
 // linked article names him only twice (not enough alone) — together
 // they corroborate.
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/case-story">Case update</a></h2><p>Ruben Schmidt was questioned in the Copsey case.</p></li><li class="b_algo"><h2>Fair days</h2><p>Ruben worked the fair booths that summer.</p></li></ul>';
 const article='Police questioned Ruben Schmidt for hours. Misty Copsey vanished that night. Ruben Schmidt denied knowing her.';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?article:url.includes('duckduckgo')?'':serp})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(out.some(i=>i.name==='Ruben Schmidt'),'the cross-check resolves him');
 assert.ok(items.some(i=>i.name==='Ruben Schmidt'),'the caller’s list is updated in place, mid-pass');
 const dbg=vm.runInContext('assocDebug',c);
 assert.equal(dbg.id,'ep1');
 assert.ok(dbg.lines.some(l=>l.startsWith('Ruben:')&&l.includes('cross-check')),'the report records how he resolved');
});

test('resolveAssociations records a readable near-miss when nothing resolves',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const serp='<ul><li class="b_algo"><h2>Gallery</h2><p>Ruben Schmidt photo gallery from the fair days.</p></li></ul>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:serp})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(!out.some(i=>i.name==='Ruben Schmidt'),'one listing is still not enough');
 const line=vm.runInContext('assocDebug',c).lines.find(l=>l.startsWith('Ruben:'));
 assert.ok(line&&line.includes('no match')&&line.includes('Ruben Schmidt'),'the near-miss is in the diagnostics');
});

test('association scanners merge spelling variants of the same person',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 // Neither spelling alone reaches two listings with a link; together they do.
 const blocks=[
  'Ruben Schmidt was questioned by police that night.',
  'Rubin Schmidt and the Copsey case files were reviewed again.',
 ];
 assert.equal(c.assocCandidatesFromBlocks(blocks,'Ruben','Misty Copsey'),'Ruben Schmidt','split evidence combines');
 // And inside one article: two mentions per spelling, four for the man.
 const article='Ruben Schmidt denied it. Rubin Schmidt left town early. Misty Copsey vanished that night. Ruben Schmidt called home. Rubin Schmidt drove off.';
 assert.equal(c.assocNameFromArticle(article,'Ruben','Misty Copsey'),'Ruben Schmidt','article counts combine across spellings');
});

test('resolveAssociations cross-checks across different preferred spellings',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/case-story">Case update</a></h2><p>Ruben Schmidt was questioned in the Copsey case.</p></li><li class="b_algo"><h2>Fair days</h2><p>Ruben worked the fair booths that summer.</p></li></ul>';
 const article='Rubin Schmidt denied knowing her. Misty Copsey vanished that night. Rubin Schmidt left town the next day.';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?article:url.includes('duckduckgo')?'':serp})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 assert.ok(out.some(i=>i.name==='Ruben Schmidt'),'the evidence resolves him; the displayed first name is the episode’s own spelling (4.0.84)');
});

test('a later all-cached pass does not erase the detailed diagnostics',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const page='<ul><li class="b_algo"><h2>Ruben Schmidt questioned</h2><p>Ruben Schmidt was questioned in the Copsey case in Puyallup.</p></li><li class="b_algo"><h2>Where is Ruben Schmidt now?</h2><p>Misty Copsey vanished in 1992 and Ruben Schmidt lived nearby.</p></li><li class="b_algo"><h2>Photos</h2><p>Photos of Ruben Schmidt from the nineties.</p></li></ul>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:page})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=()=>[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 await c.resolveAssociations(items(),'ep1');
 await c.resolveAssociations(items(),'ep1');
 const lines=vm.runInContext('assocDebug',c).lines;
 assert.ok(lines.some(l=>l.includes('resolved to Ruben Schmidt')&&l.includes('Bing')),'the detailed first-pass line survives');
});

test('resolveAssociations keeps the transcript’s first-name spelling',async()=>{
 const c=vm.createContext({});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const page='<ul><li class="b_algo"><h2>Rueben Schmidt questioned</h2><p>Rueben Schmidt was questioned in the Copsey case in Puyallup.</p></li><li class="b_algo"><h2>Where is Rueben Schmidt now?</h2><p>Misty Copsey vanished in 1992 and Rueben Schmidt lived nearby.</p></li><li class="b_algo"><h2>Photos</h2><p>Photos of Rueben Schmidt from the nineties.</p></li></ul>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:page})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out=await c.resolveAssociations(items,'ep1');
 const ruben=out.find(i=>i.via==='Ruben');
 assert.ok(ruben,'he resolved');
 assert.equal(ruben.name,'Ruben Schmidt','the surname comes from the web; the first name stays the episode’s');
 assert.equal(ruben.assoc,'Misty Copsey','the item remembers its case context for photo searches');
 assert.equal(ruben.rawName,'Rueben Schmidt','and the sources’ own spelling, for searching');
});

test('lookupMentionPhotos searches resolved names with case context first',async()=>{
 const c=vm.createContext({});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const obj=(murl,t,pu)=>`{"murl":"${murl}","turl":"${murl}?th=1","t":"${t}","purl":"${pu}"}`;
 const advisor=obj('https://img.example/advisor.jpg','Rueben Schmidt financial advisor','https://advisor.rbcfinancialplanning.com/team');
 const booking=obj('https://img.example/mug.jpg','Ruben Schmidt mugshot','https://news.example/ruben-story');
 const casePage='The Misty Copsey case. Ruben Schmidt was questioned by police in Puyallup. Ruben Schmidt lived near the fairgrounds when Misty Copsey vanished.';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:!url.includes('/images/')?casePage:(url.includes('Copsey')?booking:advisor)})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const withCtx=await c.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.ok(withCtx&&/mugshot/.test(withCtx.images[0].title),'with context, the case’s booking photo wins');
 const plain=await c.lookupMentionPhotos('Ruben Schmidt','unknown');
 assert.ok(plain&&/advisor/.test(plain.images[0].title),'without context, the old plain-search behavior remains as fallback');
});

test('resolved names show only case-verified photos',async()=>{
 const setup=(imagesJson)=>{
  const c=vm.createContext({});
  c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
  c.fetch=async()=>({json:async()=>({results:[]})});
  const casePage='<html><body>The Misty Copsey case files. Ruben Schmidt was questioned by police. A photo of Ruben Schmidt from 1992. Misty Copsey vanished after the fair.</body></html>';
  c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?casePage:url.includes('/images/')?imagesJson:'<html></html>'})}}}};
  vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
  vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
  vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
  vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
  return c;
 };
 const obj=(murl,t,pu)=>`{"murl":"${murl}","turl":"${murl}?th=1","t":"${t}","purl":"${pu}"}`;
 // The booking photo sits on a case page: it verifies and is shown.
 const booking=setup(obj('https://img.example/mug.jpg','Ruben Schmidt mugshot','https://news.example/ruben-story'));
 const good=await booking.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.ok(good&&/mugshot/.test(good.images[0].title),'a photo from a case page verifies');
 // The researcher's headshot: its page never mentions the case, and
 // there is no unverified fallback for a resolved name.
 const prof=setup(obj('https://img.example/prof.jpg','Ruben Schmidt researcher profile','https://www.researchgate.net/profile/ruben-schmidt'));
 const bad=await prof.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.equal(bad,null,'an unverifiable same-named stranger is not shown');
});

test('assocArticleImages harvests only photos captioned with the person',()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const html='<figure><img src="/photos/ruben.jpg" alt="Ruben Schmidt booking photo"><figcaption>Ruben Schmidt</figcaption></figure>'
  +'<img src="https://cdn.example/misty.jpg" alt="Misty Copsey">'
  +'<img src="https://cdn.example/logo.png" alt="Ruben Schmidt logo">';
 const got=c.assocArticleImages(html,'https://news.example/story','Ruben Schmidt');
 assert.equal(got.length,1);
 assert.equal(got[0].src,'https://news.example/photos/ruben.jpg');
 assert.equal(got[0].credit,'news.example');
});

test('resolveAssociations harvests captioned photos and caches them',async()=>{
 const c=vm.createContext({URL});
 c.localStorage={getItem:()=>null,setItem:()=>{}};
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/story">Case story</a></h2><p>Ruben was at the fair. Misty Copsey vanished that night.</p></li></ul>';
 const article='Ruben Schmidt denied it. Misty Copsey vanished. Ruben Schmidt called home. Ruben Schmidt left town.'
  +'<figure><img src="/photos/ruben.jpg" alt="Ruben Schmidt"><figcaption>Ruben Schmidt</figcaption></figure>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?article:url.includes('duckduckgo')?'':serp})}}}};
 c.S={episodes:{ep1:{title:'MISSING: Misty Copsey',show:'sh1'}},shows:{sh1:{title:'Crime Junkie'}}};
 vm.runInContext(source.slice(source.indexOf('const MENTION_STOP'),source.indexOf('let mentionState=')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const items=()=>[{name:'Ruben',key:'ruben',times:[10,20,30,40,50,60]},{name:'Misty Copsey',key:'misty copsey',times:[5]}];
 const out1=await c.resolveAssociations(items(),'ep1');
 const r1=out1.find(i=>i.via==='Ruben');
 assert.ok(r1&&r1.photos&&r1.photos.length===1,'the fresh resolution carries the harvested photo');
 assert.equal(r1.photos[0].src,'https://news.example/photos/ruben.jpg');
 const out2=await c.resolveAssociations(items(),'ep1');
 const r2=out2.find(i=>i.via==='Ruben');
 assert.ok(r2&&r2.photos&&r2.photos.length===1,'the cached resolution still carries it');
});

test('verification accepts a plain-words case page and records diagnostics',async()=>{
 const c=vm.createContext({});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const page='rubin schmidt was questioned by police. misty copsey vanished after the fair.';
 const obj=(murl,t,pu)=>`{"murl":"${murl}","turl":"${murl}?th=1","t":"${t}","purl":"${pu}"}`;
 const booking=obj('https://img.example/mug.jpg','Ruben Schmidt mugshot','https://blog.example/case-post');
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('blog.example')?page:url.includes('/images/')?booking:'<html></html>'})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.ok(d&&/mugshot/.test(d.images[0].title),'a lowercase case page verifies under the softened rule');
 const dbg=vm.runInContext('photoDebug',c);
 assert.ok(dbg['Ruben Schmidt']&&dbg['Ruben Schmidt'].some(l=>l.includes('verified')),'diagnostics were recorded');
});

test('the news-article sweep finds captioned photos in case articles',async()=>{
 const setup=(articleHtml)=>{
  const c=vm.createContext({URL});
  c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
  c.fetch=async()=>({json:async()=>({results:[]})});
  const serp='<ul><li class="b_algo"><h2><a href="https://news.example/story">Case story</a></h2><p>Ruben Schmidt spoke about Misty Copsey this week.</p></li></ul>';
  c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?articleHtml:url.includes('bing.com/search')?serp:'<html></html>'})}}}};
  vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
  vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
  vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
  vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
  return c;
 };
 const withPhoto=setup('<p>Misty Copsey vanished in 1992.</p><figure><img src="/img/ruben-now.jpg" alt="Ruben Schmidt today"><figcaption>Ruben Schmidt</figcaption></figure>');
 const d=await withPhoto.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.ok(d&&d.images[0].src==='https://news.example/img/ruben-now.jpg','the captioned news photo is used');
 const dbg=vm.runInContext('photoDebug',withPhoto);
 assert.ok(dbg['Ruben Schmidt'].some(l=>l.includes('news-article sweep')&&l.includes('captioned')),'the sweep is on the record');
 const noPhoto=setup('<p>Ruben Schmidt declined to comment. Misty Copsey vanished in 1992.</p>');
 const d2=await noPhoto.assocNewsSweep('Ruben Schmidt','Copsey');
 assert.equal(d2,null,'an article without his captioned photo yields nothing');
});

test('assocArticleImages reads a caption printed under the photo',()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 // News Tribune layout: empty alt text, the name in a caption div after
 // the image, and the article itself about the case.
 const tnt='<p>Misty Copsey disappeared after the fair.</p><div class="image"><img src="https://cdn.example/ruben-1992.jpg" alt=""></div><div class="caption">Ruben Schmidt, shown in a 1992 photo.</div><p>He was never charged in the Copsey case.</p>';
 const got=c.assocArticleImages(tnt,'https://www.thenewstribune.com/news/article.html','Ruben Schmidt','Copsey');
 assert.equal(got.length,1,'the caption under the photo names him');
 assert.equal(got[0].src,'https://cdn.example/ruben-1992.jpg');
 // The same captioned layout on a page that never mentions the case is
 // a stranger, however good the caption looks.
 const prof='<div class="image"><img src="https://cdn.example/advisor.jpg" alt=""></div><div class="caption">Rueben Schmidt, financial advisor.</div>';
 assert.equal(c.assocArticleImages(prof,'https://advisor.example/team','Ruben Schmidt','Copsey').length,0,'no case mention, no photo');
});

test('assocArticleImages recognizes the Rheuban Schmidt caption',()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 assert.equal(c.nearName3('rheuban','ruben'),true,'three edits apart');
 assert.equal(c.nearName('rheuban','ruben'),false,'beyond the one-edit rule that missed it');
 // The News Tribune layout as inspected on the live page: the caption
 // is loose text following the photo, spelling him "Rheuban Schmidt".
 const tnt='<p>Four months after Misty Copsey disappeared, police took another look.</p>'
  +'<img src="https://cdn.example/rheuban-2001.jpg" alt="">'
  +'<p>Rheuban Schmidt, 2001 (Source: Pierce County Sheriff)</p>'
  +'<p>He was still regarded as a person of interest in the Copsey investigation.</p>';
 const got=c.assocArticleImages(tnt,'https://www.thenewstribune.com/news/special-reports/article.html','Ruben Schmidt','Copsey');
 assert.equal(got.length,1,'his captioned photo is harvested under the fifth spelling');
 assert.equal(got[0].src,'https://cdn.example/rheuban-2001.jpg');
});

test('assocSweepLinks keeps listings that name only the surname',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const serp='<ul>'
  +'<li class="b_algo"><h2><a href="https://www.thenewstribune.com/news/article.html">The Stolen Child</a></h2><p>Rheuban Schmidt, years later, still says he knows nothing.</p></li>'
  +'<li class="b_algo"><h2><a href="https://advisor.example/team">Our team</a></h2><p>Meet the advisors in our Tacoma office.</p></li>'
  +'</ul>';
 const links=c.assocSweepLinks(serp,'Schmidt','Copsey');
 assert.deepEqual(JSON.parse(JSON.stringify(links)),['https://www.thenewstribune.com/news/article.html'],'the Rheuban listing survives; the unrelated one does not');
});

test('assocArticleImages falls back to srcset for lazy-loaded photos',()=>{
 const c=vm.createContext({URL});
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 const html='<p>Misty Copsey disappeared after the fair.</p>'
  +'<img src="data:image/gif;base64,R0lGOD" srcset="https://cdn.example/rheuban-2001.jpg 600w, https://cdn.example/rheuban-big.jpg 1200w" alt="">'
  +'<p>Rheuban Schmidt, 2001 (Source: Pierce County Sheriff)</p>';
 const got=c.assocArticleImages(html,'https://www.thenewstribune.com/news/article.html','Ruben Schmidt','Copsey');
 assert.equal(got.length,1);
 assert.equal(got[0].src,'https://cdn.example/rheuban-2001.jpg');
});

test('the sweep traces each article it opens',async()=>{
 const c=vm.createContext({URL});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const serp='<ul><li class="b_algo"><h2><a href="https://news.example/story">The Stolen Child</a></h2><p>Rheuban Schmidt still says he knows nothing.</p></li></ul>';
 const article='<p>Misty Copsey vanished in 1992.</p><img src="https://cdn.example/r.jpg" alt=""><p>Rheuban Schmidt, 2001 (Source: Pierce County Sheriff)</p>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('news.example')?article:url.includes('bing.com/search')?serp:'<html></html>'})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey');
 assert.ok(d&&d.images[0].src==='https://cdn.example/r.jpg','the traced sweep lands the photo');
 const dbg=vm.runInContext('photoDebug',c);
 assert.ok(dbg['Ruben Schmidt'].some(l=>l.includes('news.example')&&l.includes('captioned photo found')),'the opened article is on the record');
});

test('the sweep also reads DuckDuckGo and the sources’ spelling',async()=>{
 const c=vm.createContext({URL});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const ddg='<a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.thenewstribune.com%2Fnews%2Farticle.html">The Stolen Child</a>'
  +'<a class="result__snippet">Rheuban Schmidt, years later, still says he knows nothing about that night.</a>';
 const article='<p>Misty Copsey vanished in 1992.</p><img src="https://cdn.example/rheuban.jpg" alt=""><p>Rheuban Schmidt, 2001 (Source: Pierce County Sheriff)</p>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('thenewstribune.com')?article:url.includes('duckduckgo')?ddg:'<html></html>'})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey','Rueben Schmidt');
 assert.ok(d&&d.images[0].src==='https://cdn.example/rheuban.jpg','the Tribune photo arrives via the second engine');
 const dbg=vm.runInContext('photoDebug',c);
 assert.ok(dbg['Ruben Schmidt'].some(l=>l.includes('thenewstribune.com')&&l.includes('captioned photo found')),'the Tribune is on the record this time');
});

test('braveImageLookup parses embedded results and filters by surname',async()=>{
 const c=vm.createContext({URL});
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async()=>({data:
  '{title:"",url:"https://crimejunkiepodcast.com/missing-misty-copsey/",source:"crimejunkiepodcast.com",thumbnail:{src:"https://imgs.search.brave.com/thumb1",original:"https://crimejunkiepodcast.com/wp-content/uploads/2020/12/RheubanSchmidt.jpg",height:300,width:200}},'
  +'{title:"Misty Copsey",url:"https://crimejunkiepodcast.com/missing-misty-copsey/",thumbnail:{src:"https://imgs.search.brave.com/thumb2",original:"https://crimejunkiepodcast.com/wp-content/uploads/2020/12/MistyCopsey.jpg",height:300,width:200}}'
 })}}}};
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.braveImageLookup('Ruben Schmidt','Copsey');
 assert.ok(d&&d.images.length===1,'only the surname-bearing candidate survives');
 assert.equal(d.images[0].full,'https://crimejunkiepodcast.com/wp-content/uploads/2020/12/RheubanSchmidt.jpg');
 assert.equal(d.images[0].link,'https://crimejunkiepodcast.com/missing-misty-copsey/');
 assert.equal(d.images[0].src,'https://imgs.search.brave.com/thumb1');
});

test('a Brave candidate verifies against the episode page',async()=>{
 const c=vm.createContext({URL});
 c.imgCache={};c.localStorage={getItem:()=>null,setItem:()=>{}};
 c.fetch=async()=>({json:async()=>({results:[]})});
 const brave='{title:"",url:"https://crimejunkiepodcast.com/missing-misty-copsey/",thumbnail:{src:"https://imgs.search.brave.com/thumb1",original:"https://crimejunkiepodcast.com/wp-content/uploads/2020/12/RheubanSchmidt.jpg"}}';
 const epPage='The case of Misty Copsey. Rheuban Schmidt was her friend. Schmidt had been questioned. Copsey vanished after the fair.';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('search.brave.com')?brave:url.includes('crimejunkiepodcast.com')?epPage:'<html></html>'})}}}};
 vm.runInContext(source.slice(source.indexOf('function nearName'),source.indexOf('function extractMentions')),c);
 vm.runInContext(source.slice(source.indexOf('const MUGSHOT_RE'),source.indexOf('async function imageLookup')),c);
 vm.runInContext(source.slice(source.indexOf('let assocCache'),source.indexOf('let imgCache')),c);
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const d=await c.lookupMentionPhotos('Ruben Schmidt','unknown','Copsey','Rueben Schmidt');
 assert.ok(d&&/RheubanSchmidt\.jpg/.test(d.images[0].full),'his photo, from the show’s own site, verifies and shows');
 const dbg=vm.runInContext('photoDebug',c);
 assert.ok(dbg['Ruben Schmidt'].some(l=>l.includes('Brave Images')),'the Brave pass is on the record');
});

test('verification checks beyond the third candidate, case-linked first',async()=>{
 const c=vm.createContext({URL});
 const pages={
  'advisor.example':'Ruben Schmidt, financial advisor. Book a consultation today.',
  'school.example':'Ruben Schmidt teaches chemistry. Faculty directory and office hours.',
  'team.example':'Ruben Schmidt scored twice for the under-18 squad on Saturday.',
  'obit.example':'Ruben Schmidt, 1941-2019. Survived by his wife and three children.',
  'show.example':'The case of Misty Copsey. Rheuban Schmidt was her friend. Copsey vanished after the fair.',
 };
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>{for(const k in pages)if(url.includes(k))return{data:pages[k]};return{data:''}}}}}};
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const mk=h=>({src:'https://'+h+'/p.jpg',full:'https://'+h+'/p.jpg',link:'https://'+h+'/page',title:'Ruben Schmidt',credit:h});
 const notes=[];
 const d=await c.verifyCtxImages({images:[mk('advisor.example'),mk('school.example'),mk('team.example'),mk('obit.example'),mk('show.example')]},'Ruben Schmidt','Copsey',notes);
 assert.ok(d&&d.images[0].link.includes('show.example'),'the fifth candidate is reached and verifies');
 assert.ok(notes.some(l=>l.includes('advisor.example')&&l.includes('did not name both')),'rejections name their hosts now');
 // Case-linked candidates jump the queue: the show page is checked
 // first even when it is listed second.
 const notes2=[];
 const d2=await c.verifyCtxImages({images:[mk('advisor.example'),{src:'https://cdn.example/x.jpg',full:'https://cdn.example/x.jpg',link:'https://show.example/missing-misty-copsey',title:'Rheuban Schmidt',credit:'show.example'}]},'Ruben Schmidt','Copsey',notes2);
 assert.ok(d2&&d2.images[0].link.includes('copsey'),'the case-linked candidate verifies');
 assert.equal(notes2.filter(l=>l.includes('did not name both')).length,0,'and it was checked before the stranger');
});

test('verification reads the page markup, where photo filenames live',async()=>{
 const c=vm.createContext({URL});
 // Modeled on the show's real episode page: the surname exists ONLY
 // inside the photo's own file path in an <img> tag; the visible text
 // names the primary but never him.
 const epPage='<html><body><p>The case of Misty Copsey, who vanished after the fair in Puyallup.</p>'
  +'<img src="https://crimejunkiepodcast.com/wp-content/uploads/2020/12/RheubanSchmidt.jpg" title="Rheuban was 18 and a senior when Misty disappeared.">'
  +'<p>Her mother has never stopped searching.</p></body></html>';
 const stranger='<html><body><p>Ruben Schmidt, financial advisor. A page about an unrelated professional.</p></body></html>';
 c.window={Capacitor:{Plugins:{CapacitorHttp:{get:async({url})=>({data:url.includes('crimejunkiepodcast')?epPage:stranger})}}}};
 vm.runInContext(source.slice(source.indexOf('async function imageLookup'),source.indexOf('function updateMentionCard')),c);
 const notes=[];
 const d=await c.verifyCtxImages({images:[
  {src:'https://advisor.example/p.jpg',full:'https://advisor.example/p.jpg',link:'https://advisor.example/ruben-schmidt',title:'Ruben Schmidt',credit:'advisor.example'},
  {src:'https://imgs.search.brave.com/t1',full:'https://crimejunkiepodcast.com/wp-content/uploads/2020/12/RheubanSchmidt.jpg',link:'https://crimejunkiepodcast.com/episodes/missing/',title:'',credit:'crimejunkiepodcast.com'},
 ]},'Ruben Schmidt','Copsey',notes);
 assert.ok(d&&/RheubanSchmidt\.jpg/.test(d.images[0].full),'a surname carried by the photo’s own filename now verifies');
 assert.ok(notes.some(l=>l.includes('advisor.example')&&l.includes('missing: copsey')),'the rejection says which name was missing');
});
