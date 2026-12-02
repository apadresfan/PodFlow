const test=require('node:test');
const assert=require('node:assert/strict');
require('../universal-ads.js');
const {chapterAds,notesAds}=globalThis.PodFlowUniversal;
const spans=ranges=>ranges.map(r=>[r.start,r.end]);

test('chapterAds trusts an explicitly labelled sponsor chapter with an end time',()=>{
 const chapters=[{startTime:0,title:'Intro'},{startTime:120,title:'Sponsor: Acme',endTime:210},{startTime:210,title:'The story'}];
 assert.deepEqual(spans(chapterAds(chapters,3600)),[[120,210]]);
 assert.equal(chapterAds(chapters,3600)[0].confidence,'High');
});

test('chapterAds ends a labelled chapter at the next chapter when no end time is given',()=>{
 const chapters=[{startTime:600,title:'The story'},{startTime:900,title:'Ad break'},{startTime:1020,title:'Back to the story'}];
 assert.deepEqual(spans(chapterAds(chapters,3600)),[[900,1020]]);
});

test('chapterAds ignores ordinary chapters and implausible lengths',()=>{
 assert.deepEqual(chapterAds([{startTime:0,title:'Intro'},{startTime:60,title:'Interview with Acme founder'}],3600),[]);
 assert.deepEqual(chapterAds([{startTime:60,title:'Sponsor',endTime:65}],3600),[]);
 assert.deepEqual(chapterAds([{startTime:60,title:'Sponsor',endTime:900}],3600),[]);
});

test('chapterAds caps a final labelled chapter at the episode duration',()=>{
 assert.deepEqual(spans(chapterAds([{startTime:3500,title:'Sponsored post-roll'}],3600)),[[3500,3600]]);
});

test('notesAds reads a timestamped sponsor segment from HTML show notes',()=>{
 const notes='<p>00:00 Intro</p><p>02:00 Sponsor: Acme</p><p>03:30 The story begins</p>';
 assert.deepEqual(spans(notesAds(notes,3600)),[[120,210]]);
});

test('notesAds reads an explicit advertising range and does not duplicate it',()=>{
 assert.deepEqual(spans(notesAds('<p>Ad break 12:30 - 14:00 — thanks for listening</p>',3600)),[[750,840]]);
});

test('notesAds reads one-line timestamp lists and a post-roll at the duration',()=>{
 assert.deepEqual(spans(notesAds('00:00 Intro 10:00 Advert: Acme 11:00 Back to the show',3600)),[[600,660]]);
 assert.deepEqual(spans(notesAds('58:00 Sponsored by Acme',3600)),[[3480,3600]]);
});

test('notesAds ignores timestamps without an explicit advertising label',()=>{
 assert.deepEqual(notesAds('00:00 Intro\n05:00 Interview with the Acme founder\n09:00 The verdict',3600),[]);
 assert.deepEqual(notesAds('No timestamps, just a word from our sponsor Acme at acme.com',3600),[]);
});
