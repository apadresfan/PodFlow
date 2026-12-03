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
