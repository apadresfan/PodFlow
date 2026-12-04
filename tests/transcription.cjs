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
