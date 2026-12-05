'use strict';
const $=id=>document.getElementById(id), audio=$('audio');
const defaults={shows:{},episodes:{},queue:[],current:null,positions:{},positionAt:{},played:{},favorites:{},bookmarks:[],settings:{colorScheme:'violet',speed:1,back:15,forward:30,queueRule:'last',autoDownload:false,cleanup:false,proxy:'',hidePlayed:false,episodeSort:'newest',adSkip:false,voiceBoost:true,autoPrepare:false},downloads:{}};
const APP_VERSION=(document.querySelector('.app-version')?.textContent||'').replace(/[^0-9.]/g,'')||'unknown';
let S;try{S={...defaults,...JSON.parse(localStorage.getItem('podflow-v1')||'{}')};S.settings={...defaults.settings,...S.settings}}catch{S=structuredClone(defaults)}
const colorSchemes=[
 {id:'violet',label:'Classic Violet',color:'#7815d5'},
 {id:'ocean',label:'Ocean Blue',color:'#116293'},
 {id:'forest',label:'Forest Green',color:'#30673e'},
 {id:'rose',label:'Rose',color:'#a2315a'},
 {id:'midnight',label:'Midnight Blue',color:'#91caff',night:true},
 {id:'ember',label:'Ember Amber',color:'#f0bd82',night:true},
 {id:'amethyst',label:'Dark Amethyst',color:'#d0affe',night:true}
];
function applyColorScheme(){
 const scheme=colorSchemes.find(option=>option.id===S.settings.colorScheme)||colorSchemes[0];
 document.documentElement.dataset.scheme=scheme.id;
 const root=document.documentElement;
 root.toggleAttribute('data-night',!!scheme.night);
 document.querySelector('meta[name="theme-color"]').content=scheme.night?getComputedStyle(root).getPropertyValue('--bg').trim():scheme.color;
}
function appearanceSettings(){
 const options=schemes=>schemes.map(({id,label,color})=>`<label><input type="radio" name="color-scheme" value="${id}" ${document.documentElement.dataset.scheme===id?'checked':''} onchange="setSetting('colorScheme',this.value)"><span aria-hidden="true" class="scheme-swatch" style="background:${color}"></span>${label}</label>`).join('');
 return `<section class="section settings"><h2>Appearance</h2><div role="radiogroup" aria-label="Color scheme">${[false,true].map(night=>`<h3 class="scheme-heading">${night?'Night':'Day'}</h3><div class="scheme-options">${options(colorSchemes.filter(s=>!!s.night===night))}</div>`).join('')}</div></section>`;
}
applyColorScheme();
let page='Home',filter='All',searchResults=[],busy=false,sleepEnd=0,sleepEpisode=false,activeURL='',lastSave=0,loadToken=0,selectedShow=null,toastTimer;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeURL=x=>{try{let u=new URL(x,location.href);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}};
const fmt=n=>{n=Math.max(0,Math.floor(Number(n)||0));return (n>=3600?Math.floor(n/3600)+':':'')+String(Math.floor(n/60)%60).padStart(n>=3600?2:1,'0')+':'+String(n%60).padStart(2,'0')};
const save=()=>{try{localStorage.setItem('podflow-v1',JSON.stringify(S))}catch{toast('Storage is full. Export a backup.')}};
function toast(t){$('status').textContent=t;$('fullStatus').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('status').textContent='';$('fullStatus').textContent=''},6500)}
function art(e){const url=e?.art?safeURL(e.art):'';return url?`<img class="art" src="${esc(url)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'art',textContent:'♫'}))">`:'<div class="art">♫</div>'}
function idFor(s){let h=2166136261;for(const c of s){h=Math.imul(h^c.charCodeAt(0),16777619)}return 'p'+(h>>>0).toString(36)}
function togglePlayedVisibility(){S.settings.hidePlayed=!S.settings.hidePlayed;if(S.settings.hidePlayed&&filter==='Played')filter='All';save();render()}
function playedToggle(){return `<button aria-pressed="${S.settings.hidePlayed}" class="${S.settings.hidePlayed?'primary':''}" onclick="togglePlayedVisibility()">${S.settings.hidePlayed?'✓ Hide played':'Hide played'}</button>`}
function markPlayed(id){if(!S.episodes[id])return;const played=!S.played[id];if(played){S.played[id]=Date.now();S.positions[id]=0;S.queue=S.queue.filter(x=>x!==id)}else{delete S.played[id];S.positions[id]=0}save();render();toast(played?'Marked as played':'Marked as unplayed')}
function setEpisodeSort(value){S.settings.episodeSort=value==='oldest'?'oldest':'newest';save();render()}
function sortControl(){return `<label>Sort: <select aria-label="Sort episodes" onchange="setEpisodeSort(this.value)"><option value="newest" ${S.settings.episodeSort!=='oldest'?'selected':''}>Newest first</option><option value="oldest" ${S.settings.episodeSort==='oldest'?'selected':''}>Oldest first</option></select></label>`}
function sortEpisodes(es){return [...es].sort((a,b)=>{const ad=Number(a.date)||0,bd=Number(b.date)||0;if(!ad||!bd)return Number(!ad)-Number(!bd);return S.settings.episodeSort==='oldest'?ad-bd:bd-ad})}
function goDownloads(){page='Episodes';selectedShow=null;filter='Downloaded';render()}
function downloadButton(e){return S.downloads[e.id]?`<button class="small" title="Remove offline copy" onclick="removeDownload('${e.id}')">✓ Offline</button>`:e.url?`<button class="small" ${downloading.has(e.id)?'disabled':''} onclick="downloadEpisode('${e.id}')">${downloading.has(e.id)?'Downloading '+(downloadProgress[e.id]||'…'):'↓ Download'}</button>`:''}
function go(p){page=p;selectedShow=null;render();if(p==='Discover'||p==='Home')loadRecommendations()}
function render(){const pages=['Home','Discover','Library','Downloads','Stats'];const paths={Home:'<path d="m3 10 9-7 9 7v10h-6v-7H9v7H3z"/>',Discover:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',Library:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h8"/>',Downloads:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',Stats:'<path d="M4 20v-5m5 5V9m6 11V5m5 15V2"/>'};$('nav').innerHTML=pages.map(p=>{const active=p===page||(p==='Downloads'&&page==='Episodes'&&filter==='Downloaded');const action=p==='Downloads'?'goDownloads()':p==='Stats'?'statsDialog()':"go('"+p+"')";return '<button class="'+(active?'active':'')+'" aria-label="'+p+'" aria-current="'+(active?'page':'false')+'" onclick="'+action+'"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+paths[p]+'</svg></span><span class="nav-label">'+p+'</span></button>'}).join('');document.body.dataset.page=page;let h='';const es=Object.values(S.episodes).sort((a,b)=>(b.date||0)-(a.date||0));const shows=Object.values(S.shows);if(page==='Home'){const current=S.episodes[S.current];const resume=es.filter(e=>e.id!==S.current&&S.positions[e.id]>0&&!S.played[e.id]).slice(0,4);h=`<div class="minimal-home"><section class="home-playing"><button type="button" class="home-kicker" onclick="expandPlayer(true)" aria-label="Open full player">Now Playing</button>${current?`<div class="home-episode"><button class="home-art-button" onclick="expandPlayer(true)" aria-label="Open full player">${art(current)}</button><div><button class="home-title-button" onclick="expandPlayer(true)">${esc(current.title)}</button><p>${esc(S.shows[current.show]?.title||'PodFlow')}</p></div></div><div class="home-progress"><input id="homeSeek" type="range" min="0" max="100" value="0" step="0.1" aria-label="Playback position" oninput="if(audio.src)audio.currentTime=Number(this.value)"><div><span id="homeElapsed">0:00</span><span id="homeDuration">0:00</span></div><button type="button" id="homeAdLegend" class="timeline-legend" hidden onclick="commercialOptions()" aria-label="View detected commercial breaks"><span data-ad-count></span><span data-quiet-key hidden>Silence</span></button></div><div class="home-controls"><button id="homeBack" onclick="skip(-1)" aria-label="Skip backward">↶ ${S.settings.back}</button><button id="homePlay" class="home-play" onclick="togglePlay()" aria-label="Play">▶</button><button id="homeForward" onclick="skip(1)" aria-label="Skip forward">${S.settings.forward} ↷</button></div><div class="home-tools"><button data-speed-control aria-label="Playback speed: tap to cycle, hold for choices" onclick="speedDialog()"><span id="homeRate">1.0×</span> Speed</button><button id="homeAds" onclick="commercialOptions()">✦ Skip Ads</button><button onclick="openTranscript()">▤ Transcript</button></div><div class="home-actions"><button onclick="markPlayed('${current.id}')">${S.played[current.id]?'Mark as unplayed':'✓ Mark as played'}</button><button onclick="nextEpisode()">Next episode ⏭</button></div>`:'<div class="home-empty"><h2>Ready to listen?</h2><p>Choose an episode from your library.</p><button onclick="go(\'Library\')">Open library</button></div>'}</section><section class="home-section"><header><h2>Continue Listening</h2><button onclick="filter='All';go('Episodes')">View All ›</button></header>${resume.length?resume.map(e=>`<div class="home-resume">${art(e)}<div class="home-resume-text"><h3>${esc(e.title)}</h3><p>${esc(S.shows[e.show]?.title||'PodFlow')} · ${fmt(e.length)}</p><div class="home-resume-track"><i style="width:${Math.min(100,Math.max(0,(S.positions[e.id]||0)/Math.max(1,e.length||1)*100))}%"></i></div></div><button onclick="playEpisode('${e.id}')" aria-label="Resume episode">▶</button></div>`).join(''):'<p class="home-empty-note">Other unfinished episodes will appear here.</p>'}</section><section class="home-section home-shows"><header><h2>Your Shows</h2><button onclick="go('Library')">View All ›</button></header><div class="home-show-grid">${shows.length?shows.map(s=>`<button onclick="page='Library';selectedShow='${s.id}';render()" aria-label="${esc(s.title)}">${art(s)}<span>${esc(s.title)}</span></button>`).join(''):'<p class="home-empty-note">Discover podcasts to build your library.</p>'}</div></section></div>`}else if(page==='Discover'){h=`<h1>Discover</h1><p class="muted">Search the Apple Podcasts directory or add a feed.</p><div id="recommendations">${recommendationHTML()}</div><form class="toolbar" onsubmit="event.preventDefault();discover(this.q.value)"><input name="q" placeholder="Search podcasts" required><button class="primary">Search</button></form><form class="toolbar" onsubmit="event.preventDefault();subscribe(this.url.value)"><input name="url" type="url" placeholder="Paste public or private RSS URL" required><button>Add RSS</button></form><div class="toolbar"><button onclick="localAudio()">Open local audio</button><button onclick="directAudio()">Add audio URL</button></div><div class="cards">${searchResults.map((s,i)=>`<article class="card">${art(s)}<h3>${esc(s.title)}</h3><small>${esc(s.author)}</small><button onclick="subscribeResult(${i})">Subscribe</button></article>`).join('')}</div>`}else if(page==='Library'){h=`<h1>Your library</h1><div class="toolbar"><button onclick="refreshAll()">Refresh feeds</button><button onclick="go('Discover')">Add show</button></div>${selectedShow&&S.shows[selectedShow]?`<button onclick="selectedShow=null;render()">← All shows</button><h2 class="section">${esc(S.shows[selectedShow].title)}</h2><div class="toolbar"><button onclick="showSettings('${selectedShow}')">Show settings</button><button onclick="refreshShow('${selectedShow}')">Refresh</button>${playedToggle()}${sortControl()}<button onclick="unsubscribe('${selectedShow}')">Unsubscribe</button></div>${episodeList(sortEpisodes(es.filter(e=>e.show===selectedShow&&(!S.settings.hidePlayed||!S.played[e.id]))))}`:showCards(shows)}`}else if(page==='Episodes'){const filters=['All','Unplayed','Under 30 min','Downloaded','Favorites','News','Played'];let list=es.filter(e=>filter==='All'||filter==='Unplayed'&&!S.played[e.id]||filter==='Under 30 min'&&!S.played[e.id]&&e.length>0&&e.length<1800||filter==='Downloaded'&&S.downloads[e.id]||filter==='Favorites'&&S.favorites[e.id]||filter==='News'&&/news|urgent/i.test(e.title+' '+(S.shows[e.show]?.category||''))||filter==='Played'&&S.played[e.id]);h=`<h1>Episodes</h1>${filter==='Downloaded'?`<div class="notice">${Object.keys(S.downloads).length} saved episodes · ${(Object.values(S.downloads).reduce((n,d)=>n+(d.size||0),0)/1048576).toFixed(1)} MB on this device. Open PodFlow while online before traveling, then use this list offline.</div>`:''}<div class="toolbar">${playedToggle()}${sortControl()}</div><div class="toolbar">${filters.map(f=>`<button class="${filter===f?'primary':''}" onclick="filter='${f}';render()">${f}</button>`).join('')}</div><input style="width:100%" placeholder="Filter episode titles" oninput="document.querySelectorAll('#episodeResults .episode').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(this.value.toLowerCase()))"><div id="episodeResults">${episodeList(sortEpisodes(list.filter(e=>filter==='Played'||filter==='Downloaded'||!S.settings.hidePlayed||!S.played[e.id])))}</div>`}else if(page==='Bookmarks'){h=`<h1>Bookmarks</h1>${S.bookmarks.length?S.bookmarks.map((b,i)=>`<div class="episode"><div class="info"><h3>${esc(S.episodes[b.id]?.title||'Episode')}</h3><small>${fmt(b.time)} • ${esc(b.note)}</small></div><button onclick="playEpisode('${b.id}',${b.time})">Play</button><button onclick="S.bookmarks.splice(${i},1);save();render()">Delete</button></div>`).join(''):'<p class="empty">Save moments while listening using the star in the player.</p>'}`}else if(page==='Settings'){h=`<h1>Settings</h1>${appearanceSettings()}<div id="offlineDashboard">${offlineDashboard()}</div><div class="section settings"><h2>Playback</h2>${settingNumber('Default speed','speed',.5,3,.05)}${settingNumber('Back skip (seconds)','back',5,120,1)}${settingNumber('Forward skip (seconds)','forward',5,300,1)}<label class="setting">New episodes on refresh<select onchange="setSetting('queueRule',this.value)">${[['none','Do not queue'],['next','Play next'],['last','Play last'],['now','Interrupt playback']].map(([v,l])=>`<option value="${v}" ${S.settings.queueRule===v?'selected':''}>${l}</option>`).join('')}</select></label>${settingCheck('Prefetch next episode on reported Wi-Fi','autoDownload')}${settingCheck('Delete played downloads after 24 hours','cleanup')}${settingCheck('Auto-download & prepare new episodes','autoPrepare')}<p class="muted">When feeds refresh, up to 5 newest episodes per show download automatically. While PodFlow is open, it transcribes downloaded episodes ahead of time — Up Next first, including the next episode while you listen — so they are ready when you are. If prep is interrupted, finished pieces are kept.</p><label class="setting">Voice Boost — even out every episode's loudness automatically<input type="checkbox" ${S.settings.voiceBoost!==false?'checked':''} onchange="setSetting('voiceBoost',this.checked)"></label><label class="setting">Smart rewind — back up a few seconds after a long pause<input type="checkbox" ${S.settings.smartRewind!==false?'checked':''} onchange="setSetting('smartRewind',this.checked)"></label><div class="notice">Voice Boost measures each episode once (while playback is paused) and plays it at a consistent loudness. In the iPhone app it can boost quiet episodes up; on the web it levels by turning loud episodes down. Pitch preservation uses the browser audio engine.</div><h2>AI commercial skipping</h2><button onclick="commercialOptions()">✦ Commercial skipping: ${S.settings.adSkip?'On':'Off'}</button><p class="muted">Uses transcript-based detection; uncertain breaks are left alone.</p><h2>RSS access</h2><p class="muted">Some podcast servers block browser requests. An optional trusted CORS proxy can be configured for public feeds only. Never send private subscription URLs through an untrusted proxy.</p><input placeholder="Optional proxy URL prefix, ending in ?url=" value="${esc(S.settings.proxy)}" onchange="setSetting('proxy',this.value)"><h2>Library & backup</h2><div class="toolbar"><button onclick="importOPML()">Import OPML</button><button onclick="exportOPML()">Export OPML</button><button onclick="backup()">Export backup</button><button onclick="restore()">Restore backup</button></div><p class="muted">Backups can contain private RSS tokens. Keep them secure. Audio downloads are not included. Cross-device automatic sync is not configured.</p></div>`}$('view').innerHTML=h;renderQueue();renderPlayer();renderOffline()}
function settingNumber(label,k,min,max,step){return `<label class="setting">${label}<input type="number" min="${min}" max="${max}" step="${step}" value="${S.settings[k]}" onchange="setSetting('${k}',Math.min(${max},Math.max(${min},Number(this.value)||${min})))"></label>`}
function settingCheck(label,k){return `<label class="setting">${label}<input type="checkbox" ${S.settings[k]?'checked':''} onchange="setSetting('${k}',this.checked)"></label>`}
function setSetting(k,v){S.settings[k]=v;if(k==='colorScheme')applyColorScheme();save();if(k==='speed')applyRate(v);renderPlayer();if(k==='cleanup')cleanup();if(k==='autoDownload')prefetch();if(k==='autoPrepare'&&v)prepQueue();if(k==='voiceBoost'){if(v)prepareVoiceBoost(S.current);else applyBoostDb(0)}}
function showCards(shows){return shows.length?`<div class="cards">${shows.map(s=>`<article class="card">${art(s)}<h3>${esc(s.title)}</h3><small>${Object.values(S.episodes).filter(e=>e.show===s.id&&!S.played[e.id]).length} unplayed</small><button onclick="page='Library';selectedShow='${s.id}';render()">View show</button></article>`).join('')}</div>`:'<p class="empty">No subscriptions yet. Discover a show or add an RSS feed.</p>'}
function episodeList(es){return es.length?es.map(e=>`<article class="episode compact-episode"><button type="button" class="episode-choice" aria-label="Actions for ${esc(e.title)}" aria-haspopup="dialog" data-id="${esc(e.id)}" onclick="episodeTitleMenu(this.dataset.id)"></button>${art(e)}<div class="info"><h3>${esc(e.title)}</h3><small>${esc(S.shows[e.show]?.title||'Local audio')} ${e.date?' • '+esc(new Date(e.date).toLocaleDateString()):''} ${e.length?' • '+fmt(e.length):''} ${S.played[e.id]?' • Played':''} ${S.downloads[e.id]?' • ✓ Offline':downloading.has(e.id)?' • Downloading '+esc(downloadProgress[e.id]||'…'):''}</small></div><button class="episode-more" aria-label="Episode options" aria-haspopup="dialog" onclick="episodeMenu('${e.id}')">⋯</button></article>`).join(''):'<p class="empty">Nothing here yet.</p>'}
function modal(h){$('modal').dataset.kind='';$('modal').innerHTML='<button class="small close" onclick="closeModal()">✕</button>'+h;if(!$('modal').open)$('modal').showModal()}
function fullPlayerMoreMenu(){const e=S.episodes[S.current],rate=(audio.src?audio.playbackRate:S.settings.speed).toFixed(2);modal(`<h2>Playback options</h2><div class="settings section episode-options"><button onclick="showSpeedMenu()">Speed (${rate}×)</button><button onclick="sleepDialog()">◷ Sleep timer</button><button onclick="bookmark()">☆ Bookmark</button><button onclick="showQueue()">Up next queue</button><button onclick="closeModal();toggleSilence()">Silence trimming (${S.settings.silenceTrim?'On':'Off'})</button><button onclick="statsDialog()">Statistics</button><button onclick="closeModal();drive(true)">Driving mode</button><button onclick="closeModal();expandPlayer(false);go('Settings')">App settings</button><button onclick="openDetails()">Show notes</button><button onclick="commercialOptions()">✦ AI commercial skipping (${S.settings.adSkip?'On':'Off'})</button>${e?.url?`<button ${downloading.has(e.id)?'disabled':''} onclick="closeModal();${S.downloads[e.id]?'toast(\'Available offline\')':"downloadEpisode('"+e.id+"')"}">${S.downloads[e.id]?'✓ Available offline':downloading.has(e.id)?'Downloading…':'↓ Download episode'}</button>`:''}</div>`)}
function closeModal(){$('modal').close()}
function episodeTitleMenu(id){
 const episode=S.episodes[id];
 if(!episode)return;
 modal(`<h2>${esc(episode.title)}</h2><div class="settings section episode-options"><button class="primary" id="episodeTitlePlay">Play</button><button id="episodeTitlePlayed">${S.played[id]?'Mark as unplayed':'Mark as played'}</button></div>`);
 $('episodeTitlePlay').onclick=()=>{closeModal();playEpisode(id)};
 $('episodeTitlePlayed').onclick=()=>{closeModal();markPlayed(id)};
}
function episodeMenu(id){let e=S.episodes[id];if(!e)return;modal(`<h2>${esc(e.title)}</h2><div class="settings section episode-options"><button class="primary" onclick="closeModal();playEpisode('${id}')">▶ Play now</button><button onclick="enqueue('${id}','next');closeModal()">Play next</button><button onclick="enqueue('${id}','last');closeModal()">Play last</button><button onclick="markPlayed('${id}');closeModal()">${S.played[id]?'Mark unplayed':'✓ Mark played'}</button>${e.url?`<button ${downloading.has(id)?'disabled':''} onclick="closeModal();${S.downloads[id]?`removeDownload('${id}')`:`downloadEpisode('${id}')`}">${S.downloads[id]?'Remove download':downloading.has(id)?'Downloading…':'↓ Download episode'}</button>`:''}<button onclick="S.favorites['${id}']=!S.favorites['${id}'];save();render();closeModal()">${S.favorites[id]?'Remove favorite':'☆ Add favorite'}</button><button onclick="openDetails('${id}')">Show notes & chapters</button><button onclick="openTranscript('${id}')">Transcript / Generate</button></div>`)}

const genreMap={'arts':1301,'business':1321,'comedy':1303,'education':1304,'fiction':1483,'government':1511,'history':1487,'health & fitness':1512,'kids & family':1305,'leisure':1502,'music':1310,'news':1489,'religion & spirituality':1314,'science':1533,'society & culture':1324,'sports':1545,'technology':1318,'true crime':1488,'tv & film':1309};
const normalizeRec=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function recGenres(show){const raw=[show.category,...(show.genres||[])].filter(Boolean).map(x=>String(x).toLowerCase());return Object.keys(genreMap).filter(g=>raw.some(x=>x===g||x.includes(g)))}
let recItems=[],recLoading=false,recError='',recKey='',recOffset=0,recTime=0;
function libraryRecKey(){return Object.values(S.shows).map(x=>x.id+':'+x.category+':'+(x.genres||[]).join(',')).sort().join('|')}
async function recJSON(url){const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);try{const r=await fetch(url,{credentials:'omit',signal:c.signal,referrerPolicy:'no-referrer'});if(!r.ok)throw Error('Directory unavailable');return await r.json()}finally{clearTimeout(timer)}}
function recAvailable(){const shows=Object.values(S.shows),names=new Set(shows.map(s=>normalizeRec(s.title))),feeds=new Set(shows.map(s=>s.feed));return recItems.filter(s=>!names.has(normalizeRec(s.title))&&!feeds.has(s.feed))}
function recommendationHTML(){const available=recAvailable();const visible=available.length?Array.from({length:Math.min(6,available.length)},(_,i)=>available[(recOffset+i)%available.length]):[];return '<section class="rec-panel"><div class="rec-head"><div><span class="rec-kicker">✦ DISCOVER SOMETHING NEW</span><h2>'+ (Object.keys(S.shows).length?'Recommended for you':'Popular podcasts')+'</h2></div><button class="small" onclick="moreRecommendations()" aria-label="More recommendations">↻ More</button></div><p class="rec-sub">'+(Object.values(S.shows).some(s=>recGenres(s).length)?'Popular shows matched to your library’s topics.':'Trending US shows — add categorized podcasts for personalized matches.')+'</p>'+(recLoading?'<p class="rec-sub">Finding popular podcasts…</p>':'')+(visible.length?'<div class="rec-strip">'+visible.map(s=>'<article class="rec-card">'+art(s)+'<h3>'+esc(s.title)+'</h3><small>'+esc(s.category||'Podcast')+'</small><span class="rec-rank">'+esc(s.rankLabel)+'</span><button class="small" onclick="subscribeRecommendation('+recItems.indexOf(s)+')">＋ Subscribe</button></article>').join('')+'</div>':!recLoading?'<p class="rec-sub">'+esc(recError||'No matching chart shows found. Try again later.')+'</p>':'')+'</section>'}
function renderRecommendations(){const el=$('recommendations');if(el)el.innerHTML=recommendationHTML()}
function moreRecommendations(){if(recAvailable().length>6){recOffset=(recOffset+6)%recAvailable().length;renderRecommendations()}else loadRecommendations(true)}
async function subscribeRecommendation(i){const s=recItems[i];if(s&&await subscribe(s.feed,{...s,publicDirectory:true})){recKey='';loadRecommendations(true)}}
async function loadRecommendations(force=false){if(navigator.onLine===false){recError='Reconnect to get new recommendations.';renderRecommendations();return}const key=libraryRecKey();if(recLoading)return;if(!force&&key===recKey&&Date.now()-recTime<3600000){renderRecommendations();return}recLoading=true;recError='';if(key!==recKey){recItems=[];recOffset=0}renderRecommendations();try{
 const shows=Object.values(S.shows),weights={};for(const s of shows)for(const g of recGenres(s))weights[g]=(weights[g]||0)+1;
 const genres=Object.keys(weights).sort((a,b)=>weights[b]-weights[a]).slice(0,3);
 const jobs=genres.map(g=>({g,url:'https://itunes.apple.com/us/rss/toppodcasts/limit=50/genre='+genreMap[g]+'/json'}));jobs.push({g:null,url:'https://rss.marketingtools.apple.com/api/v2/us/podcasts/top/100/podcasts.json'});
 const charts=await Promise.allSettled(jobs.map(async j=>({g:j.g,data:await recJSON(j.url)})));
 const ranked=new Map();for(const result of charts){if(result.status!=='fulfilled')continue;const {g,data}=result.value;const list=data.feed?.entry||data.feed?.results||[];list.forEach((x,i)=>{const id=String(x.id?.attributes?.['im:id']||x.id||'');if(!/^\d+$/.test(id))return;const rank=i+1,score=(g?120+(weights[g]||1)*10:20)-rank*.5;const old=ranked.get(id);if(!old||score>old.score)ranked.set(id,{id,g,rank,score})})}
 if(!ranked.size)throw Error('Apple podcast charts are unavailable. Tap More to retry.');
 const candidates=[...ranked.values()].sort((a,b)=>b.score-a.score).slice(0,100);
 const details=await Promise.allSettled(Array.from({length:Math.ceil(candidates.length/25)},(_,i)=>recJSON('https://itunes.apple.com/lookup?country=us&entity=podcast&id='+candidates.slice(i*25,i*25+25).map(x=>x.id).join(','))));
 const found=[];for(const d of details)if(d.status==='fulfilled')for(const x of d.value.results||[]){const r=ranked.get(String(x.collectionId||x.trackId));if(!r||!x.feedUrl)continue;const cats=recGenres({category:x.primaryGenreName,genres:x.genres});const matched=cats.filter(g=>weights[g]);if(shows.length&&genres.length&&!r.g&&!matched.length)continue;found.push({title:x.collectionName||x.trackName,author:x.artistName,art:x.artworkUrl600||x.artworkUrl100,feed:x.feedUrl,category:x.primaryGenreName||r.g,genres:x.genres||[],score:r.score+matched.reduce((n,g)=>n+weights[g]*12,0),rankLabel:r.g?'#'+r.rank+' in '+(x.primaryGenreName||r.g):'#'+r.rank+' US chart'})}
 if(!found.length)throw Error('No matching chart results available. Tap More to retry.');
 const seen=new Set();recItems=found.sort((a,b)=>b.score-a.score).filter(x=>{const k=normalizeRec(x.title);if(seen.has(k))return false;seen.add(k);return true});recKey=key;recTime=Date.now();recOffset=0;
 if(shows.length&&!genres.length)recError='Library categories unavailable; showing popular US podcasts.';
 }catch(e){recError=e.message||'Recommendations unavailable';}finally{recLoading=false;renderRecommendations()}
}

async function discover(q){if(navigator.onLine===false){toast('Discover needs internet. Your library is available offline.');return}toast('Searching…');try{let r=await fetch('https://itunes.apple.com/search?media=podcast&entity=podcast&limit=36&term='+encodeURIComponent(q));if(!r.ok)throw Error('Search service unavailable');let j=await r.json();searchResults=j.results.filter(x=>x.feedUrl).map(x=>({title:x.collectionName,author:x.artistName,art:x.artworkUrl600||x.artworkUrl100,feed:x.feedUrl,category:x.primaryGenreName,genres:x.genres||[]}));render();toast(searchResults.length+' shows found')}catch(e){toast('Search failed. Try adding an RSS URL directly.')}}

async function fetchText(url,proxyAllowed=false){let u=safeURL(url);if(!u)throw Error('Invalid URL');try{let r=await fetch(u,{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('HTTP '+r.status);return await r.text()}catch(e){if(!proxyAllowed||!S.settings.proxy)throw Error('Feed is unavailable or blocks browser requests (CORS).');let p=safeURL(S.settings.proxy+encodeURIComponent(u));if(!p)throw Error('Invalid proxy');let r=await fetch(p,{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('Proxy failed');return r.text()}}
const child=(n,name)=>Array.from(n.children).find(c=>c.localName===name);const txt=(n,name)=>child(n,name)?.textContent?.trim()||'';const attr=(n,name,a)=>child(n,name)?.getAttribute(a)||'';
function seconds(s){return String(s||'').split(':').reduce((a,v)=>a*60+(Number(v)||0),0)}
async function subscribe(url,meta={},refresh=false,keepPlaying=false){if(navigator.onLine===false){toast('Offline — saved library is unchanged.');return false}if(busy){toast('A feed request is already running.');return false}let feed=safeURL(url);if(!feed){toast('Enter a valid HTTP(S) feed URL.');return false}busy=true;toast('Loading feed…');try{let id=idFor(feed);let xml=new DOMParser().parseFromString(await fetchText(feed,!!meta.publicDirectory),'application/xml');if(xml.querySelector('parsererror'))throw Error('Invalid RSS XML');let channel=xml.querySelector('channel');if(!channel)throw Error('RSS channel not found');let old=S.shows[id];let show={...old,id,feed,title:txt(channel,'title')||meta.title||'Podcast',art:attr(channel,'image','href')||txt(child(channel,'image')||channel,'url')||meta.art||'',category:meta.category||old?.category||attr(channel,'category','text')||txt(channel,'category'),genres:meta.genres||old?.genres||Array.from(channel.children).filter(x=>x.localName==='category').map(x=>x.getAttribute('text')||x.textContent.trim()).filter(Boolean),publicDirectory:!!(meta.publicDirectory||old?.publicDirectory),settings:old?.settings||{}};S.shows[id]=show;let newIds=[];for(let item of Array.from(channel.children).filter(x=>x.localName==='item')){let enc=child(item,'enclosure');let media=safeURL(enc?.getAttribute('url'));if(!media)continue;let eid=idFor(id+'|'+(txt(item,'guid')||media));if(!S.episodes[eid])newIds.push(eid);S.episodes[eid]={id:eid,show:id,title:txt(item,'title')||'Untitled',url:media,art:attr(item,'image','href')||show.art,date:Date.parse(txt(item,'pubDate'))||0,length:seconds(txt(item,'duration')),notes:txt(item,'encoded')||txt(item,'description'),chapters:attr(item,'chapters','url'),transcript:attr(item,'transcript','url'),transcriptType:attr(item,'transcript','type')}}if(old&&refresh&&newIds.length){let rule=show.settings.queueRule||S.settings.queueRule;if(keepPlaying&&rule==='now'&&S.current)rule='next';if(rule==='now'){for(let x of newIds.slice(1).reverse())enqueue(x,'next',false);playEpisode(newIds[0])}else if(rule!=='none'){for(let x of (rule==='next'?[...newIds].reverse():newIds))enqueue(x,rule,false)}}if(old&&S.settings.autoPrepare&&newIds.length){const fresh=newIds.slice(0,5);Promise.allSettled(fresh.map(x=>downloadEpisode(x,true))).then(()=>prepQueue())}save();render();toast(`${show.title}: ${newIds.length} new episodes`);return true}catch(e){toast(e.message);return false}finally{busy=false}}
async function subscribeResult(i){let s=searchResults[i];if(s&&await subscribe(s.feed,{...s,publicDirectory:true}))loadRecommendations(true)}
function refreshShow(id){let s=S.shows[id];return s&&subscribe(s.feed,s,true)}async function refreshAll(){if(navigator.onLine===false){toast('Offline — showing saved episodes.');return}for(let id of Object.keys(S.shows))if(S.shows[id].feed)await refreshShow(id)}
function unsubscribe(id){if(!confirm('Unsubscribe? Downloaded audio and episode history will remain.'))return;delete S.shows[id];selectedShow=null;save();render()}
function showSettings(id){let s=S.shows[id],v=s.settings||{};modal(`<h2>${esc(s.title)}</h2><form class="settings section" onsubmit="event.preventDefault();saveShowSettings('${id}',this)"><label class="setting">Speed (blank = global)<input name="speed" type="number" min="0.5" max="3" step="0.05" value="${v.speed||''}"></label><label class="setting">Intro skip seconds<input name="intro" type="number" min="0" max="3600" value="${v.intro||0}"></label><label class="setting">Outro skip seconds<input name="outro" type="number" min="0" max="3600" value="${v.outro||0}"></label><label class="setting">Keep latest downloaded episodes (0 = unlimited)<input name="keep" type="number" min="0" max="999" value="${v.keep||0}"></label><label class="setting">New episode queue<select name="rule">${[['','Global'],['none','Do not queue'],['next','Play next'],['last','Play last'],['now','Interrupt']].map(([a,b])=>`<option value="${a}" ${(v.queueRule||'')===a?'selected':''}>${b}</option>`).join('')}</select></label><button class="primary">Save</button></form>`)}
function saveShowSettings(id,f){S.shows[id].settings={speed:Number(f.speed.value)||0,intro:Number(f.intro.value)||0,outro:Number(f.outro.value)||0,keep:Number(f.keep.value)||0,queueRule:f.rule.value};save();closeModal();retention(id);toast('Show settings saved')}
function enqueue(id,where,draw=true){if(!S.episodes[id]||id===S.current)return;S.queue=S.queue.filter(x=>x!==id);where==='next'?S.queue.unshift(id):S.queue.push(id);save();if(draw){renderQueue();toast('Added to queue');prefetch()}}
function queueHTML(){return S.queue.length?S.queue.map((id,i)=>`<div class="queueitem"><h3>${esc(S.episodes[id]?.title||'Unavailable')}</h3><div class="actions"><button onclick="playEpisode('${id}')">▶</button><button onclick="moveQueue(${i},-1)">↑</button><button onclick="moveQueue(${i},1)">↓</button><button onclick="S.queue.splice(${i},1);save();renderQueue()">✕</button></div></div>`).join(''):'<p class="empty">Add episodes to build your queue.</p>'}
function renderQueue(){$('queue').innerHTML=queueHTML();if($('modal').open&&$('modal').dataset.kind==='queue')$('modalQueue').innerHTML=queueHTML()}
function showQueue(){modal('<h2>Up next</h2><div id="modalQueue">'+queueHTML()+'</div>');$('modal').dataset.kind='queue'}$('modal').addEventListener('close',()=>$('modal').dataset.kind='');
function moveQueue(i,d){let j=i+d;if(j<0||j>=S.queue.length)return;[S.queue[i],S.queue[j]]=[S.queue[j],S.queue[i]];save();renderQueue()}
function speedLabel(v){return Number(Number(v).toFixed(2)).toString()+'×'}
function currentSpeed(){return Number(audio.src?audio.playbackRate:S.settings.speed)||1}
function updateSpeedLabels(){const v=currentSpeed();for(const id of ['rate','homeRate','minimalRate','speedValue','txRate']){const el=$(id);if(el){el.textContent=speedLabel(v);if(el.tagName==='BUTTON')el.setAttribute('aria-label','Playback speed '+speedLabel(v)+'. Tap to cycle or hold for choices')}}}
function applyRate(v){audio.preservesPitch=true;audio.webkitPreservesPitch=true;audio.playbackRate=Math.max(.5,Math.min(3,Number(v)||1));updateSpeedLabels()}
function nextPlaybackSpeed(v){const steps=[.75,1,1.25,1.5,1.75,2,2.5,3];return steps.find(x=>x>v+.001)??steps[0]}
// Speed learning: a speed chosen while an episode is loaded becomes that
// show's remembered speed, so its next episodes start there automatically.
// (The same value stays editable — or clearable back to global — in the
// show's own settings.) Returns the show title when it learned, else null.
function learnShowSpeed(v){
 const e=S.episodes[S.current],sh=e&&S.shows[e.show];
 if(!e||!sh||!audio.src)return null;
 (sh.settings??={}).speed=v;save();return sh.title;
}
function cyclePlaybackSpeed(){const v=nextPlaybackSpeed(currentSpeed());if(!audio.src){S.settings.speed=v;save()}applyRate(v);const lt=learnShowSpeed(v);if(lt)toast('Speed saved for '+lt);if($('modal').open&&$('modal').dataset.kind!=='transcript')closeModal()}
let preparedPlayback=null;
async function playAfterAnalysis(id){
 const request={id};
 preparedPlayback=request;
 toast('Checking commercials before playback. Tap Play to listen immediately.');
 try{
  await autoPrepareAds(id);
  if(preparedPlayback!==request||S.current!==id)return;
  // Transcription can start repair and classifier jobs asynchronously.
  while(S.settings.adSkip&&(transcriptJob?.id===id||semanticJob?.id===id)){
   await new Promise(resolve=>setTimeout(resolve,250));
   if(preparedPlayback!==request||S.current!==id)return;
  }
  if(S.settings.adSkip&&(!playbackAudioKey||adEpisode!==id||!adRecord?.complete||adRecord.audioKey!==playbackAudioKey)){
   toast('Commercial analysis is incomplete. Tap Play to listen now.');
   return;
  }
  if(audio.paused)await audio.play();
 }catch{if(preparedPlayback===request)toast('Could not start prepared playback. Tap Play to continue.')}
 finally{if(preparedPlayback===request)preparedPlayback=null}
}
async function playEpisode(id,at,autoplay=true,skipInitialScan=false){if(!skipInitialScan)preparedPlayback=null;let e=S.episodes[id];if(!e)return;const token=++loadToken;let blob;try{blob=await getBlob(id)}catch{}if(token!==loadToken)return;if(!blob&&S.downloads[id]){delete S.downloads[id];save()}if(!blob&&navigator.onLine===false){if(autoplay)toast('This episode is not stored offline. Download it while connected.');render();return}persistPosition();audio.pause();audio.removeAttribute('src');audio.load();if(activeURL){URL.revokeObjectURL(activeURL);activeURL=''}clearAdDownloadRetry();stopSemantic();universalProfile=null;universalMatches=[];universalStatus='Waiting for audio';universalTask=null;semanticStatus='Waiting for transcript';S.current=id;adCandidates=[];playbackAudioKey=blob&&S.downloads[id]?String(S.downloads[id].date)+':'+blob.size:null;adRecord=null;adProgress=0;resetListeningClock();loadSilence(id);manualAdStart=null;adUndo=null;adBypass=null;adRanges=[];adEpisode=null;S.queue=S.queue.filter(x=>x!==id);if(blob){activeURL=URL.createObjectURL(blob);audio.src=activeURL}else if(e.url){audio.src=e.url}else{toast('Local audio is missing. Re-import the file.');render();return}let st=S.shows[e.show]?.settings||{};let target=at??(S.positions[id]||st.intro||0);pauseStamp=null;
if(at==null&&autoplay&&S.settings.smartRewind!==false&&target>0&&S.positionAt?.[id]){const back=smartRewindSeconds((Date.now()-S.positionAt[id])/1000);if(back>0){target=Math.max(st.intro||0,target-back);setTimeout(()=>toast('Rewound '+back+'s to catch you up'),700)}}if(autoplay&&S.played[id])delete S.played[id];audio.onloadedmetadata=()=>{if(token!==loadToken)return;audio.currentTime=Math.min(target,Number.isFinite(audio.duration)?audio.duration:target);if(Number.isFinite(audio.duration)){e.length=audio.duration;save()}updateTime()};applyRate(st.speed||S.settings.speed);save();render();if(autoplay&&!document.body.classList.contains('driving')&&!($('modal').open&&$('modal').dataset.kind==='transcript'))expandPlayer(true);if(autoplay&&S.settings.adSkip&&S.settings.prepareBeforePlay!==false&&!skipInitialScan){
 mediaMeta(e);prefetch();void playAfterAnalysis(id);return;
}if(autoplay)try{await audio.play()}catch{toast('Playback did not start. Tap Play or check the audio URL.')}mediaMeta(e);prefetch();prepareVoiceBoost(id);if(S.settings.adSkip&&!skipInitialScan)autoPrepareAds(id);else if(!skipInitialScan&&S.settings.silenceTrim&&!transcriptJob){const quiet=await getBlob('silence:'+id).catch(()=>null);if((!quiet||quiet.audioKey!==playbackAudioKey)&&S.current===id&&playbackAudioKey)generateTranscript(id,true,null)}}
function togglePlay(){preparedPlayback=null;if(!audio.src){if(S.current)playEpisode(S.current);else toast('Choose an episode first.');return}if(audio.paused)audio.play().catch(()=>toast('Could not play this audio.'));else audio.pause()}
function skip(d){if(!audio.src)return;audio.currentTime=Math.max(0,Math.min(Number.isFinite(audio.duration)?audio.duration:Infinity,audio.currentTime+(d<0?-S.settings.back:S.settings.forward)))}
function persistPosition(){if(S.current&&audio.src&&Number.isFinite(audio.currentTime)){if(!S.played[S.current]){S.positions[S.current]=audio.currentTime;S.positionAt??={};S.positionAt[S.current]=Date.now()}save()}}
let fullArtKey='';
function expandPlayer(on){if(on&&!S.episodes[S.current]){toast('Choose an episode first.');return}if(on)document.body.classList.remove('driving');document.body.classList.toggle('now-expanded',on);$('fullPlayer').setAttribute('aria-hidden',String(!on));if(on){renderPlayer();$('fullCollapse').focus({preventScroll:true})}else $('now').focus({preventScroll:true})}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal').open&&document.body.classList.contains('now-expanded'))expandPlayer(false)});
function renderFullPlayer(e){const useM=mentionArt&&e&&mentionArt.id===e.id;const key=useM?'mention|'+mentionArt.stamp:e?.id+'|'+e?.art;if(fullArtKey!==key){$('fullArt').innerHTML=useM?mentionArtHTML():art(e);fullArtKey=key}$('fullTitle').textContent=e?.title||'Nothing playing';$('fullShow').textContent=S.shows[e?.show]?.title||'PodFlow';$('fullOffline').textContent=S.downloads[e?.id]?'✓ Available offline':'';$('fullBack').textContent='↶ '+S.settings.back;$('fullForward').textContent=S.settings.forward+' ↷';$('fullPlay').textContent=audio.paused?'▶':'Ⅱ';$('fullPlay').setAttribute('aria-label',audio.paused?'Play':'Pause');updateSpeedLabels();$('minimalAds').setAttribute('aria-pressed',String(!!S.settings.adSkip));}
function renderPlayer(){syncMediaState();const hp=$('homePlay');if(hp){hp.textContent=audio.paused?'▶':'Ⅱ';hp.setAttribute('aria-label',audio.paused?'Play':'Pause');updateSpeedLabels();$('homeAds').setAttribute('aria-pressed',String(!!S.settings.adSkip))}let e=S.episodes[S.current];$('now').innerHTML=art(e)+`<div style="min-width:0"><h3>${esc(e?.title||'Nothing playing')}</h3><small>${esc(S.shows[e?.show]?.title||'PodFlow')}</small></div>`;$('driveTitle').textContent=e?.title||'Nothing playing';$('back').textContent='↶ '+S.settings.back;$('forward').textContent=S.settings.forward+' ↷';$('play').textContent=audio.paused?'▶':'Ⅱ';$('drivePlay').textContent=audio.paused?'Play':'Pause';updateSpeedLabels();renderFullPlayer(e);updateTime();adStatus();updateMentionCard()}
function updateTime(){const hs=$('homeSeek');if(hs){const d=audio.duration||S.episodes[S.current]?.length||0;hs.max=d||100;if(document.activeElement!==hs)hs.value=audio.currentTime||0;$('homeElapsed').textContent=fmt(audio.currentTime);$('homeDuration').textContent=fmt(d)}drawSmartTimeline();followTranscript();$('elapsed').textContent=fmt(audio.currentTime);$('duration').textContent=fmt(audio.duration||S.episodes[S.current]?.length);$('seek').max=Number.isFinite(audio.duration)?audio.duration:100;$('seek').value=audio.currentTime||0;$('fullSeek').max=$('seek').max;$('fullSeek').value=$('seek').value;$('fullElapsed').textContent=fmt(audio.currentTime);$('fullRemaining').textContent=fmt(audio.duration||S.episodes[S.current]?.length||0);if('mediaSession'in navigator&&Number.isFinite(audio.duration)&&audio.duration>0)try{navigator.mediaSession.setPositionState({duration:audio.duration,position:Math.min(audio.currentTime,audio.duration),playbackRate:audio.playbackRate})}catch{}}
$('fullSeek').oninput=()=>{if(audio.src)audio.currentTime=Number($('fullSeek').value)};$('seek').oninput=()=>{if(audio.src)audio.currentTime=Number($('seek').value)};audio.addEventListener('timeupdate',()=>{recordListening();maybeSkipCommercial();maybeSkipSilence();updateTime();updateMentionCard();if(Date.now()-lastSave>3000){lastSave=Date.now();persistPosition()}let outro=S.shows[S.episodes[S.current]?.show]?.settings?.outro||0;if(outro>0&&Number.isFinite(audio.duration)&&audio.duration>outro&&audio.currentTime>=audio.duration-outro&&!audio.paused)finish()});audio.addEventListener('ratechange',updateSpeedLabels);audio.addEventListener('play',renderPlayer);audio.addEventListener('pause',()=>{persistPosition();renderPlayer()});audio.addEventListener('ended',finish);audio.addEventListener('pause',resumeDeferredScan);audio.addEventListener('ended',resumeDeferredScan);audio.addEventListener('pause',()=>{if(boostPending)prepareVoiceBoost(S.current)});audio.addEventListener('ended',()=>{if(boostPending)prepareVoiceBoost(S.current)});audio.addEventListener('error',()=>{if(audio.src)toast('Audio could not be loaded. Check the feed or file format.')});window.addEventListener('pagehide',persistPosition);audio.addEventListener('seeking',resetListeningClock);audio.addEventListener('pause',resetListeningClock);
function finish(){let id=S.current;if(!id)return;if(!S.played[id])stats().completed++;audio.pause();S.played[id]=Date.now();S.positions[id]=0;save();if(sleepEpisode){sleepEpisode=false;toast('Sleep timer finished');render();return}let next=navigator.onLine===false?S.queue.find(x=>S.downloads[x]):S.queue[0];save();if(next)playEpisode(next,0);else render()}
// Live mention cards: as playback passes names in the transcript, search
// the web (Openverse) for photos and show one in the full player.
const MENTION_STOP=new Set(('i,the,a,an,and,but,or,so,it,he,she,we,they,you,this,that,there,here,what,when,where,who,why,how,if,in,on,at,to,of,for,with,as,by,is,are,was,were,be,been,not,no,yes,well,okay,ok,right,now,then,just,like,thanks,thank,welcome,hello,hi,yeah,oh,let,lets,one,first,second,january,february,march,april,may,june,july,august,september,october,november,december,monday,tuesday,wednesday,thursday,friday,saturday,sunday,u.s,u.s.a,us,its,god,jesus,christ,lord,heaven,hell,satan,bible,id,ids,hey,wow,please,sorry,patreon').split(','));
const MENTION_PHRASES=new Set(['good morning','good evening','good night','good afternoon','breaking news','stay tuned','welcome back','coming up','thank you','of course']);
const NAME_ABBREV=new Set(['dr','mr','mrs','ms','st','jr','sr','prof','hon','vs','u.s','u.k','u.s.a','d.c','mt','ft','gen','sen','rep','gov','sgt','cpl','pvt','ave','blvd','dept','est','inc','ltd','co']);
// True when a capitalized word ends a sentence ("Bethany."), as opposed to an
// abbreviation or initial that continues a name ("Dr.", "U.S.", "J.").
function endsSentenceWord(w){
 const core=String(w).replace(/['"’”)\]]+$/,'');
 if(!/[.!?]$/.test(core))return false;
 const base=core.replace(/[.!?]+$/,'');
 if(/^[A-Z]$/.test(base))return false;
 return !NAME_ABBREV.has(base.toLowerCase());
}
function nearName(a,b){
 if(a===b)return true;
 if(a.length<4||b.length<4)return false;
 if(a.slice(0,4)===b.slice(0,4))return true;
 let prev=Array.from({length:b.length+1},(_,j)=>j);
 for(let i=1;i<=a.length;i++){
  const cur=[i];
  for(let j=1;j<=b.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
  prev=cur;
 }
 return prev[b.length]<=1;
}
// Two-edit tolerance, used ONLY against the episode title's authoritative
// spelling: "Amber Tocaro" in a transcript vs "Amber Tuccaro" in the title is
// a two-edit garble (missing u and c) that the one-edit rule misses.
function nearName2(a,b){
 if(a===b)return true;
 if(a.length<4||b.length<4)return false;
 let prev=Array.from({length:b.length+1},(_,j)=>j);
 for(let i=1;i<=a.length;i++){
  const cur=[i];
  for(let j=1;j<=b.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
  prev=cur;
 }
 return prev[b.length]<=2;
}
// Three-edit tolerance for a SURNAME, used only when the first name already
// matches an authoritative spelling exactly: "Misty Kopsie" in a transcript
// vs "Misty Copsey" in the episode title is a three-edit garble (k for c,
// i for e, e for y) that the two-edit rule misses.
function nearName3(a,b){
 if(a===b)return true;
 if(a.length<4||b.length<4)return false;
 let prev=Array.from({length:b.length+1},(_,j)=>j);
 for(let i=1;i<=a.length;i++){
  const cur=[i];
  for(let j=1;j<=b.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
  prev=cur;
 }
 return prev[b.length]<=3;
}
// Token-wise match against an authoritative name (episode title / show
// notes): first names must be near-identical; when the first name is exact,
// the surname may drift up to three edits — transcription garbles surnames
// far more than first names. When the first name is itself garbled, the
// surname tolerance stays at one edit, so a different person who merely
// sounds similar (Kenya Moore vs Kenia Monge) is never folded in.
function titleNameMatch(words,auth){
 if(!words?.length||words.length!==auth?.length)return false;
 const firstExact=words[0]===auth[0];
 return words.every((w,k)=>{
  if(k===0)return nearName(w,auth[k]);
  if(k===words.length-1)return firstExact?nearName3(w,auth[k]):nearName(w,auth[k]);
  return nearName2(w,auth[k]);
 });
}
function extractMentions(lines){
 const found=new Map();
 const runRe=/[A-Z][A-Za-z'’.-]*(?:\s+(?:[A-Z][A-Za-z'’.-]*|of|the|de|and|for|&))*/g;
 const noteMention=(words,sentenceStart,t,seen)=>{
  // A possessive ends the name: "Ruben's Boss" is Ruben, plus his boss —
  // the words after the apostrophe belong to the thing possessed, not to
  // the person's name.
  const poss=words.findIndex(w=>/['’]s$/i.test(w.replace(/\.+$/,'')));
  if(poss>=0){words=words.slice(0,poss+1);words[poss]=words[poss].replace(/\.+$/,'').replace(/['’]s$/i,'')}
  while(words.length>1&&/^(of|the|de|and|for|&)$/i.test(words[words.length-1]))words.pop();
  while(words.length>1&&MENTION_STOP.has(words[0].toLowerCase().replace(/[.']/g,'')))words.shift();
  let name=words.join(' ').replace(/['’]s$/,'').replace(/[.,'-]+$/,'').trim();
  if(name.length<3)return;
  const parts=name.toLowerCase().split(/\s+/);
  if(parts.every(w=>MENTION_STOP.has(w.replace(/[.']/g,''))))return;
  if(words.some(w=>/^(it|that|there|here|what|let|i|we|you|they|he|she)'(s|m|re|ve|ll|d)$/i.test(w)||/^(don|can|won|isn|aren|didn|doesn|couldn|wouldn|shouldn|wasn|weren|haven|hasn)'t$/i.test(w)))return;
  if(MENTION_PHRASES.has(name.toLowerCase()))return;
  const key=name.toLowerCase();
  if(seen.has(key))return;seen.add(key);
  let e=found.get(key);
  if(!e){e={name,key,times:[],count:0,mid:false};found.set(key,e)}
  e.count++;e.times.push(t);if(!sentenceStart)e.mid=true;
 };
 let prevEnds=true;
 for(const line of lines||[]){
  if(line?.t==null||!line?.text)continue;const t=Number(line.t);if(!Number.isFinite(t))continue;
  const text=String(line.text);let m;
  runRe.lastIndex=0;
  while((m=runRe.exec(text))){
   // The word pattern allows periods, so one run can span a sentence
   // boundary ("Bethany. She"); split it into per-sentence segments first.
   const rawWords=m[0].replace(/\s+/g,' ').trim().split(' ');
   const segs=[];let cur=[];
   for(const w of rawWords){cur.push(w);if(endsSentenceWord(w)){cur[cur.length-1]=w.replace(/['"’”)\]]*[.!?]+['"’”)\]]*$/,'');segs.push(cur);cur=[]}}
   if(cur.length)segs.push(cur);
   for(let si=0;si<segs.length;si++){
   const words=segs[si];
   const sentenceStart=si>0?true:(m.index===0?prevEnds:/[.!?]\s$/.test(text.slice(0,m.index)));
   const seen=new Set();
   // A run can glue two people together ("Diana and Corey", "Corey Bober
   // and I"): split on the joining "and" and record each side as its own
   // mention. Sides after the first are mid-sentence by construction, and
   // a side that is only a pronoun ("I") is filtered by the usual rules.
   const andAt=[];words.forEach((w,i)=>{if(i>0&&i<words.length-1&&w.toLowerCase().replace(/[.,]+$/,'')==='and')andAt.push(i)});
   if(andAt.length){
    let prev=0;const sides=[];
    for(const i of andAt){sides.push(words.slice(prev,i));prev=i+1}
    sides.push(words.slice(prev));
    sides.forEach((side,k)=>noteMention(side,k===0?sentenceStart:false,t,seen));
   }else noteMention(words,sentenceStart,t,seen);
   }
  }
  prevEnds=/[.!?]['"’)]?\s*$/.test(text);
 }
 // An apostrophe-less possessive glues a person to the thing possessed
 // ("Rubens Boss" is "Ruben's boss" with the apostrophe lost in
 // transcription): when the stem is itself mentioned bare in this
 // episode, the glued item's times belong to that person.
 for(const e of [...found.values()]){
  if(!found.has(e.key)||!e.name.includes(' '))continue;
  const ft=e.key.split(' ')[0],tail=e.key.split(' ')[1];
  if(ft.length<4||!ft.endsWith('s')||tail==='of')continue;
  const stem=found.get(ft.slice(0,-1));
  if(stem&&!stem.name.includes(' ')&&stem.count>=2){
   stem.times.push(...e.times);stem.times.sort((a,b)=>a-b);stem.count+=e.count;stem.mid=stem.mid||e.mid;
   found.delete(e.key);
  }
 }
 // A bare first name belongs to the full name it matches (Kenia -> Kenia
 // Monge), including near-spellings a transcript often makes (Kenya).
 const multis=[...found.values()].filter(e=>e.name.includes(' '));
 for(const e of [...found.values()]){
  if(e.name.includes(' '))continue;
  const host=multis.find(m=>nearName(e.key,m.key.split(' ')[0]));
  if(host){host.times.push(...e.times);host.times.sort((a,b)=>a-b);host.count+=e.count;found.delete(e.key)}
 }
 // A long run ending in a known full name belongs to that name (Friends of Kenia Monge).
 for(const e of [...found.values()]){
  if(!found.has(e.key))continue;
  const parts=e.key.split(' ');
  if(parts.length>2){
   const host=found.get(parts.slice(-2).join(' '));
   if(host&&host!==e){host.times.push(...e.times);host.times.sort((a,b)=>a-b);host.count+=e.count;found.delete(e.key)}
  }
 }
 // Merge garbled duplicates of the same full name (Kenia Monge / Kenya Monhe).
 const multiList=[...found.values()].filter(e=>e.name.includes(' '));
 for(let i=0;i<multiList.length;i++){
  for(let j=i+1;j<multiList.length;j++){
   const A=multiList[i],B=multiList[j];
   if(!found.has(A.key)||!found.has(B.key))continue;
   const aw=A.key.split(' '),bw=B.key.split(' ');
   if(aw.length===bw.length&&aw.every((w,k)=>nearName(w,bw[k]))){
    const keep=A.count>=B.count?A:B,drop=keep===A?B:A;
    keep.times.push(...drop.times);keep.times.sort((a,b)=>a-b);keep.count+=drop.count;keep.mid=keep.mid||drop.mid;
    found.delete(drop.key);
   }
  }
 }
 let items=[...found.values()].filter(e=>{
  const multi=e.name.includes(' ');
  return multi?e.count>=1:(e.mid&&e.count>=2);
 });
 const lasts=new Set(items.filter(e=>e.name.includes(' ')).map(e=>e.key.split(' ').pop()));
 items=items.filter(e=>e.name.includes(' ')||!lasts.has(e.key));
 items.sort((a,b)=>a.times[0]-b.times[0]);
 return items.slice(0,60).map(e=>({name:e.name,key:e.key,times:[...e.times].sort((a,b)=>a-b)}));
}

let mentionState={id:null,items:[],resolved:new Map(),pending:new Set(),shownKey:null,token:0,preparing:false,done:false,lastTry:0};
async function prepareMentions(id){
 if(!id||mentionState.preparing&&mentionState.id===id)return;
 const token=(mentionState.token||0)+1;
 const carry=mentionState.id===id?mentionState:null;
 mentionState={id,items:carry?.items||[],resolved:carry?.resolved||new Map(),pending:carry?.pending||new Set(),shownKey:carry?.shownKey||null,token,preparing:true,done:false,lastTry:Date.now()};
 let lines=null,complete=false;
 try{const rec=await storedTranscript(id);if(rec?.lines?.length){lines=rec.lines;complete=!!rec.complete}}catch{}
 if(!lines&&transcriptJob?.id===id&&transcriptJob.record?.lines?.length)lines=transcriptJob.record.lines;
 if(!lines&&adEpisode===id&&adRecord?.lines?.length){lines=adRecord.lines;complete=!!adRecord.complete}
 if(!lines&&S.episodes[id]?.transcript&&navigator.onLine!==false){try{lines=parseTranscript(await fetchText(S.episodes[id].transcript));complete=true}catch{}}
 if(mentionState.token!==token)return;
 mentionState.preparing=false;
 if(!lines?.length)return;
 mentionState.done=complete;
 mentionState.items=anchoredMentions(lines,id);
 const st=mentionState;
 try{const resolved=await resolveAssociations(st.items,id);if(resolved&&mentionState===st)st.items=resolved}catch{}
}
// Extract an episode's mentions from transcript lines: the show's own title is
// filtered out, and names are anchored to the episode title — "Missing:
// Bethany Decker" supplies the full name when the transcript only ever says
// "Bethany", and "Murdered: Kenia Monge" supplies the correct spelling when
// the transcript garbles it. Shared by the live photo swap and the Show notes
// "Mentioned in this episode" list so the two can never drift apart.
function anchoredMentions(lines,id){
 let items=extractMentions(lines);
 const showTitle=(S.shows[S.episodes[id]?.show]?.title||'').toLowerCase();
 if(showTitle)items=items.filter(it=>it.key!==showTitle&&!showTitle.includes(it.key));
 const titleNames=extractMentions([{t:0,text:S.episodes[id]?.title||''}]).filter(x=>x.name.includes(' '));
 for(const tn of titleNames){
  const tks=tn.key.split(' ');
  let host=items.find(x=>x.key===tn.key)||null;
  const twin=items.find(x=>x!==host&&x.name.includes(' ')&&titleNameMatch(x.key.split(' '),tks));
  const bare=items.find(x=>x!==host&&x!==twin&&!x.name.includes(' ')&&nearName(x.key,tks[0]));
  if(twin||bare){
   if(!host){host={name:tn.name,key:tn.key,times:[]};items.push(host)}
   for(const src of [twin,bare])if(src){host.times.push(...src.times);items=items.filter(x=>x!==src)}
   host.times=[...new Set(host.times)].sort((a,b)=>a-b);
  }
 }
 items.sort((a,b)=>(a.times[0]??0)-(b.times[0]??0));
 return items;
}
let assocCache;try{assocCache=JSON.parse(localStorage.getItem('pf-assoc-v8')||'{}')}catch{assocCache={}}
let assocDebug={id:null,lines:[]};
const photoDebug={};
function saveAssocCache(){try{localStorage.setItem('pf-assoc-v8',JSON.stringify(assocCache))}catch{}}
// Scan one web-results page (tags stripped) for a full name for firstName
// that is tied to the episode's main person: the name must show up at
// least twice, at least once near the main person's surname, and must not
// simply be the main person themselves.
function assocResultBlocks(html){
 const raw=String(html||'');
 const parts=raw.split(/<li[^>]+class="[^"]*b_algo[^"]*"/i);
 if(parts.length<2)return [];
 return parts.slice(1).map(chunk=>{
  const cut=chunk.search(/<\/li\s*>|<li[\s>]/i);
  const seg=cut>0?chunk.slice(0,cut):chunk.slice(0,6000);
  return seg.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim();
 }).filter(Boolean);
}
const ASSOC_SURNAME_BLOCKLIST=new Set(['must','says','said','goes','going','gone','wins','won','gets','takes','makes','comes','gives','wants','needs','faces','claims','reveals','admits','calls','hits','dies','dead','alive','missing','found','lost','back','now','today','live','update','updates','latest','breaking','news','story','case','report','reports','video','videos','watch','photo','photos','official','exclusive']);
// A full name for firstName is accepted only when it appears in at least
// two DIFFERENT result listings, at least one of those listings also
// names the episode's main person in the same listing, and the surname
// is not the main person's own surname or an ordinary headline word.
// (First version scanned the whole results page as one bag of text and
// resolved Ruben to "Ruben Must" out of a sports headline module.)
// Adjacent capitalized word pairs, including overlapping ones — a plain
// two-word regex match consumes the second word, so "Gallery Ruben
// Schmidt" would never yield "Ruben Schmidt".
function assocPairs(text){
 const t=String(text||'');
 const words=[...t.matchAll(/\b([A-Z][a-z]+)\b/g)].map(m=>({w:m[1],i:m.index,e:m.index+m[1].length}));
 const out=[];
 for(let k=0;k<words.length-1;k++){
  if(!/^\s+$/.test(t.slice(words[k].e,words[k+1].i)))continue;
  out.push({first:words[k].w,sur:words[k+1].w.toLowerCase(),full:words[k].w+' '+words[k+1].w});
 }
 return out;
}
function assocScanBlocks(blocks,firstName,primary){
 const surname=(primary||'').split(' ').pop()?.toLowerCase()||'';
 // Near-spellings of the same person (Ruben/Rubin Schmidt) are one
 // candidate with combined evidence; sources disagree on spelling too
 // often for exact-name counting (4.0.82 testing: Diana and Randy, with
 // stable spellings, resolved; Ruben, split across two, did not).
 const entries=[];
 (blocks||[]).forEach((block,bi)=>{
  const seenHere=new Set();
  for(const pr of assocPairs(block)){
   if(!nearName(pr.first.toLowerCase(),firstName.toLowerCase()))continue;
   if(pr.sur===surname||ASSOC_SURNAME_BLOCKLIST.has(pr.sur))continue;
   let e=entries.find(x=>nearName(x.firstLc,pr.first.toLowerCase())&&nearName(x.surLc,pr.sur));
   if(!e){e={firstLc:pr.first.toLowerCase(),surLc:pr.sur,spellings:new Map(),blocks:new Set(),linked:false};entries.push(e)}
   if(seenHere.has(e))continue;seenHere.add(e);
   e.spellings.set(pr.full,(e.spellings.get(pr.full)||0)+1);
   e.blocks.add(bi);
   if(block.toLowerCase().includes(surname))e.linked=true;
  }
 });
 const canon=e=>[...e.spellings.entries()].sort((a,b)=>b[1]-a[1])[0][0];
 let name=null,nameBlocks=0,best=null;const sightings=new Map();
 for(const e of entries){
  const full=canon(e);
  sightings.set(full,e.blocks.size);
  if(!best||e.blocks.size>best.blocks||(e.blocks.size===best.blocks&&e.linked&&!best.linked))best={name:full,blocks:e.blocks.size,linked:e.linked};
  if(e.blocks.size>=2&&e.linked&&e.blocks.size>nameBlocks){name=full;nameBlocks=e.blocks.size}
 }
 return {name,best,sightings};
}
function assocCandidatesFromBlocks(blocks,firstName,primary){return assocScanBlocks(blocks,firstName,primary).name}
// Titles and filler words are not first names, however often a transcript
// repeats them ("Sergeant" resolved to a person in 4.0.80 testing).
const ASSOC_FIRSTNAME_STOP=new Set(['sergeant','sheriff','officer','detective','captain','lieutenant','colonel','doctor','mister','chief','agent','judge','mayor','pastor','father','mother','sister','brother','listen','wait','someone','something','investigators','police','girl','boy','man','woman']);
// Links out of the result listings that talk about the first name AND the
// main person — the articles worth opening when the listings themselves
// never print the surname.
function assocArticleImages(html,pageUrl,name,primarySurname='',diag=null){
 // Photos embedded in a case article whose own alt text, title or figure
 // caption names this person are case-verified by construction: they sit
 // inside case coverage, labeled with the person's name. (Added after
 // source-page verification proved too fragile on its own: news sites
 // bot-wall the fetches, and even Diana Smith lost her photos.)
 const first=name.split(' ')[0].toLowerCase(),sur=name.split(' ').pop().toLowerCase();
 // The surname must match closely; the first name gets the wide
 // three-edit tolerance because case sources invent spellings no
 // transcript anticipates — the News Tribune's long case retrospective
 // calls him "Rheuban Schmidt" throughout, caption included, which is
 // three edits from the transcript's "Ruben". Inside an article already
 // gated to the case, surname + loose first name cannot be a stranger.
 const named=txt=>assocPairs(String(txt||'').replace(/<[^>]+>/g,' ')).some(pr=>(nearName(pr.first.toLowerCase(),first)||nearName3(pr.first.toLowerCase(),first))&&nearName(pr.sur,sur));
 // When the primary's surname is given, the article itself must be about
 // the case — a same-named stranger's captioned photo fails here even
 // though its caption names him.
 if(primarySurname){
  const flat=String(html||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').toLowerCase();
  if(!flat.includes(primarySurname.toLowerCase())){if(diag)diag.gated=true;return []}
 }
 if(diag){diag.scanned=0;diag.closest=''}
 const out=[];const seen=new Set();
 const take=(tag,ok)=>{
  if(diag)diag.scanned++;
  if(!ok)return;
  let m=tag.match(/(?:data-src|src)\s*=\s*"([^"]+)"/i)||tag.match(/(?:data-src|src)\s*=\s*'([^']+)'/i);
  let raw=m?.[1]||'';
  if(!raw||raw.startsWith('data:')){
   const ss=tag.match(/srcset\s*=\s*"([^"]+)"/i)||tag.match(/srcset\s*=\s*'([^']+)'/i);
   raw=ss?ss[1].split(',')[0].trim().split(/\s+/)[0]:'';
  }
  if(!raw)return;
  let u='';try{u=new URL(raw,pageUrl).href}catch{return}
  if(!u.startsWith('https://')||seen.has(u))return;
  if(/logo|icon|sprite|avatar|emoji|pixel|blank\.gif/i.test(u))return;
  seen.add(u);
  let host='';try{host=new URL(pageUrl).hostname.replace(/^www\./,'')}catch{}
  out.push({src:u,full:u,link:pageUrl,title:name,credit:host});
 };
 for(const f of String(html||'').match(/<figure[\s\S]*?<\/figure>/gi)||[]){
  const img=f.match(/<img[^>]+>/i);
  if(img)take(img[0],named(f));
  if(out.length>=4)return out;
 }
 const H=String(html||'');
 for(const m of H.matchAll(/<img[^>]+>/gi)){
  const tag=m[0];
  const alt=(tag.match(/alt\s*=\s*"([^"]*)"/i)||tag.match(/alt\s*=\s*'([^']*)'/i)||[])[1]||'';
  const ttl=(tag.match(/title\s*=\s*"([^"]*)"/i)||[])[1]||'';
  // News layouts put the caption in a div right under the photo rather
  // than inside the figure or the alt text (the News Tribune page with
  // Ruben Schmidt's photo works this way), so the stretch of page
  // following the image counts as its caption too.
  const win=H.slice(m.index+tag.length,m.index+tag.length+1200);
  const ok=named(alt)||named(ttl)||named(win);
  if(!ok&&diag&&!diag.closest){
   const cand=[alt,ttl,win].map(x=>String(x||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()).find(x=>x.toLowerCase().includes(sur));
   if(cand)diag.closest=cand.slice(0,80);
  }
  take(tag,ok);
  if(out.length>=4)break;
 }
 return out;
}
function assocSweepLinks(html,surname,primarySurname){
 // Link collection for the photo sweep: keep a result when its listing
 // names the person's surname (any first-name spelling — "Rheuban" does
 // not contain "ruben", so a first-name substring test discards exactly
 // the articles that use a new spelling) or the primary's surname. The
 // article gate and caption matcher do the precise work downstream.
 const raw=String(html||'');
 const parts=raw.split(/<li[^>]+class="[^"]*b_algo[^"]*"/i);
 if(parts.length<2)return [];
 const out=[];const sur=String(surname||'').toLowerCase(),pri=String(primarySurname||'').toLowerCase();
 for(const chunk of parts.slice(1)){
  const cut=chunk.search(/<\/li\s*>|<li[\s>]/i);
  const seg=cut>0?chunk.slice(0,cut):chunk;
  const text=seg.replace(/<[^>]+>/g,' ').toLowerCase();
  if(!((sur&&text.includes(sur))||(pri&&text.includes(pri))))continue;
  const m=seg.match(/<h2[^>]*>\s*<a[^>]+href="(https:[^"]+)"/i)||seg.match(/href="(https:[^"]+)"/i);
  const u=m?.[1]?.replace(/&amp;/g,'&');
  if(u&&!/bing\.com|microsoft\.com|msn\.com/.test(u))out.push(u);
  if(out.length>=6)break;
 }
 return out;
}
function assocArticleLinks(html,firstName,surname){
 const raw=String(html||'');
 const parts=raw.split(/<li[^>]+class="[^"]*b_algo[^"]*"/i);
 if(parts.length<2)return [];
 const out=[];
 for(const chunk of parts.slice(1)){
  const cut=chunk.search(/<\/li\s*>|<li[\s>]/i);
  const seg=cut>0?chunk.slice(0,cut):chunk;
  const text=seg.replace(/<[^>]+>/g,' ').toLowerCase();
  if(!text.includes(firstName.toLowerCase())||!text.includes(String(surname||'').toLowerCase()))continue;
  const m=seg.match(/<h2[^>]*>\s*<a[^>]+href="(https:[^"]+)"/i)||seg.match(/href="(https:[^"]+)"/i);
  const u=m?.[1]?.replace(/&amp;/g,'&');
  if(u&&!/bing\.com|microsoft\.com|msn\.com/.test(u))out.push(u);
  if(out.length>=3)break;
 }
 return out;
}
// Scan one article's full text: the main person must be named in it, and
// a full name for firstName must appear at least three times.
function assocScanArticle(text,firstName,primary){
 const flat=String(text||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ');
 const surname=(primary||'').split(' ').pop()?.toLowerCase()||'';
 if(!surname||!flat.toLowerCase().includes(surname))return {name:null,best:null};
 const entries=[];
 for(const pr of assocPairs(flat)){
  if(!nearName(pr.first.toLowerCase(),firstName.toLowerCase()))continue;
  if(pr.sur===surname||ASSOC_SURNAME_BLOCKLIST.has(pr.sur))continue;
  let e=entries.find(x=>nearName(x.firstLc,pr.first.toLowerCase())&&nearName(x.surLc,pr.sur));
  if(!e){e={firstLc:pr.first.toLowerCase(),surLc:pr.sur,spellings:new Map(),n:0};entries.push(e)}
  e.spellings.set(pr.full,(e.spellings.get(pr.full)||0)+1);
  e.n++;
 }
 const canon=e=>[...e.spellings.entries()].sort((a,b)=>b[1]-a[1])[0][0];
 let name=null,nameN=0,best=null;
 for(const e of entries){
  const full=canon(e);
  if(!best||e.n>best.n)best={name:full,n:e.n};
  if(e.n>=3&&e.n>nameN){name=full;nameN=e.n}
 }
 return {name,best};
}
function assocNameFromArticle(text,firstName,primary){return assocScanArticle(text,firstName,primary).name}
// DuckDuckGo's plain-HTML results: title link + snippet per result, with
// the real article URL tucked into the uddg parameter of its redirect.
function assocDDG(html){
 const raw=String(html||'');
 const clean=t=>String(t||'').replace(/<[^>]+>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim();
 const titles=[...raw.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
 const snips=[...raw.matchAll(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)].map(m=>m[1]);
 const blocks=[],links=[];
 titles.forEach((m,i)=>{
  let u=m[1].replace(/&amp;/g,'&');
  const ud=u.match(/[?&]uddg=([^&]+)/);
  if(ud){try{u=decodeURIComponent(ud[1])}catch{}}
  if(u.startsWith('//'))u='https:'+u;
  blocks.push(clean(m[2]+' '+(snips[i]||'')));
  links.push(/^https:/.test(u)&&!/duckduckgo\.com/.test(u)?u:'');
 });
 return {blocks,links};
}
// Give heavily mentioned first names their full name: when an episode
// only ever calls someone "Ruben" (5+ mentions, counting near-spellings),
// search the web for that first name alongside the episode's main person
// (from the title) and, if a full name is solidly tied to both, rename
// the mention to it so the photo search can find the person. Resolutions
// (and misses) are cached on the device. Native app only; any failure
// leaves the mentions exactly as they were.
async function resolveAssociations(items,id){
 const http=window.Capacitor?.Plugins?.CapacitorHttp;
 if(!http||!items?.length)return items;
 const titleNames=extractMentions([{t:0,text:S.episodes[id]?.title||''}]).filter(x=>x.name.includes(' '));
 const primary=titleNames[0]?.name||items.filter(x=>x.name.includes(' ')).sort((a,b)=>b.times.length-a.times.length)[0]?.name||'';
 if(!primary)return items;
 const runLines=[];
 const publish=()=>{if(runLines.some(l=>!l.includes('cached'))||assocDebug.id!==id||!assocDebug.lines.length)assocDebug={id,lines:runLines.slice()}};
 let out=items;
 const done=new Set();
 for(const cand of out.filter(x=>!x.name.includes(' '))){
  if(done.has(cand.key))continue;
  if(ASSOC_FIRSTNAME_STOP.has(cand.key)){runLines.push(cand.name+': skipped (title or filler word, not a first name)');publish();continue}
  const group=out.filter(x=>!x.name.includes(' ')&&nearName(x.key,cand.key));
  group.forEach(x=>done.add(x.key));
  const total=group.reduce((n,x)=>n+x.times.length,0);
  if(total<5)continue;
  const rep=group.slice().sort((a,b)=>b.times.length-a.times.length)[0];
  const cacheKey=(primary+'|'+rep.key).toLowerCase();
  const cachedEntry=cacheKey in assocCache?assocCache[cacheKey]:undefined;
  let full=cachedEntry===undefined?undefined:(typeof cachedEntry==='string'?cachedEntry:(cachedEntry?.n??null));
  let itemPhotos=(cachedEntry&&typeof cachedEntry==='object'&&Array.isArray(cachedEntry.p))?cachedEntry.p:[];
  if(full===undefined){
   full=null;
   const notes=[];
   let photos=[];
   try{
    const headers={'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'};
    // Try a small ladder of phrasings on two engines, each judged by the
    // same strict listing rules; then follow the case-related article
    // links, where the surname usually lives in the full text.
    const queries=['"'+primary+'" '+rep.name,rep.name+' '+primary,rep.name+' '+primary.split(' ').pop()];
    const surname=primary.split(' ').pop();
    const sightings=new Map();
    const articleLinks=[];const seenLinks=new Set();const fetchedArts=[];
    const addLink=u=>{if(u&&!seenLinks.has(u)){seenLinks.add(u);articleLinks.push(u)}};
    const scan=(blocks,engine)=>{
     const r=assocScanBlocks(blocks,rep.name,primary);
     for(const [n,c] of r.sightings)sightings.set(n,Math.max(sightings.get(n)||0,c));
     notes.push(engine+': '+blocks.length+' listings'+(r.best?', best "'+r.best.name+'" in '+r.best.blocks+(r.best.linked?' (linked)':' (unlinked)'):''));
     return r.name;
    };
    for(const q of queries){
     const sr=await http.get({url:'https://www.bing.com/search?q='+encodeURIComponent(q),headers});
     const html=String(sr?.data||'');
     for(const u of assocArticleLinks(html,rep.name,surname))addLink(u);
     full=scan(assocResultBlocks(html),'Bing');
     if(full){notes.push('resolved from Bing listings');break}
    }
    if(!full){
     for(const q of queries){
      const sr=await http.get({url:'https://html.duckduckgo.com/html/?q='+encodeURIComponent(q),headers});
      const dd=assocDDG(String(sr?.data||''));
      dd.blocks.forEach((b,i)=>{const t=b.toLowerCase();if(t.includes(rep.name.toLowerCase())&&t.includes(surname.toLowerCase()))addLink(dd.links[i])});
      full=scan(dd.blocks,'DuckDuckGo');
      if(full){notes.push('resolved from DuckDuckGo listings');break}
     }
    }
    if(!full){
     let opened=0,bestArt=null;
     for(const u of articleLinks.slice(0,3)){
      try{
       const r=await http.get({url:u,headers});opened++;
       fetchedArts.push({u,html:String(r?.data||'')});
       const sc=assocScanArticle(String(r?.data||''),rep.name,primary);
       if(sc.best&&(!bestArt||sc.best.n>bestArt.n))bestArt=sc.best;
       if(sc.name){full=sc.name;notes.push('resolved from a linked article');break}
       if(sc.best&&sc.best.n>=2){
        const bn=sc.best.name.toLowerCase().split(' ');
        const sighted=[...sightings.entries()].some(([k,c])=>c>=1&&nearName(k.split(' ')[0].toLowerCase(),bn[0])&&nearName(k.split(' ').pop().toLowerCase(),bn[bn.length-1]));
        if(sighted){full=sc.best.name;notes.push('resolved by cross-check (a listing plus a linked article)');break}
       }
      }catch{}
     }
     if(!full)notes.push('articles: '+opened+' opened'+(bestArt?', best "'+bestArt.name+'" x'+bestArt.n:''));
    }
    if(full){
     for(const a of fetchedArts){photos=assocArticleImages(a.html,a.u,full,surname);if(photos.length)break}
     if(!photos.length){
      for(const u of articleLinks.filter(x=>!fetchedArts.some(a=>a.u===x)).slice(0,2)){
       try{const r=await http.get({url:u,headers});photos=assocArticleImages(String(r?.data||''),u,full,surname);if(photos.length)break}catch{}
      }
     }
     if(photos.length)notes.push('harvested '+photos.length+' captioned photo(s) from case articles');
    }
   }catch{notes.push('a search step failed')}
   itemPhotos=photos;
   assocCache[cacheKey]={n:full,p:itemPhotos};saveAssocCache();
   runLines.push(rep.name+': '+(full?'resolved to '+full:'no match')+' — '+notes.join('; '));
  }else{
   runLines.push(rep.name+': '+(full?'cached resolution to '+full:'cached miss'));
  }
  publish();
  const rawFull=full;
  if(full){
   // The episode keeps its own spelling of the first name; the web only
   // supplies the surname. (4.0.83 testing resolved him as "Rueben"
   // because a source's spelling outvoted the transcript's "Ruben", and
   // the photo search then found a financial advisor of that name.)
   const parts=full.split(' ');
   if(parts.length>=2)full=rep.name+' '+parts.slice(1).join(' ');
  }
  if(!full||out.some(x=>x.key===full.toLowerCase()))continue;
  const times=group.flatMap(x=>x.times).sort((a,b)=>a-b);
  out=out.filter(x=>!group.includes(x));
  out.push({name:full,key:full.toLowerCase(),times,via:rep.name,assoc:primary,...(rawFull&&rawFull!==full?{rawName:rawFull}:{}),...(itemPhotos.length?{photos:itemPhotos}:{})});
  // Apply the rename to the caller's list right away, so a name resolved
  // mid-playback takes effect at its next mention instead of waiting for
  // the whole pass (later candidates can take minutes of fetching).
  items.length=0;items.push(...out);
 }
 out.sort((a,b)=>(a.times[0]??0)-(b.times[0]??0));
 items.sort((a,b)=>(a.times[0]??0)-(b.times[0]??0));
 publish();
 return out;
}
let imgCache;try{imgCache=JSON.parse(localStorage.getItem('pf-img-v11')||'{}')}catch{imgCache={}}
const MUGSHOT_RE=/mug\s?shot|booking photo/;
function mugshotHit(im){return MUGSHOT_RE.test(((im.title||'')+' '+(im.link||'')+' '+(im.full||'')).toLowerCase())}
function otherNameIn(title,name){
 const mine=name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
 const runs=String(title||'').match(/[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/g)||[];
 return runs.some(run=>{const rt=run.toLowerCase().split(/\s+/);return !rt.some(w=>mine.some(m=>nearName(w,m)))});
}
function rankMentionImages(images,name,allowMug=false){
 let kept=images.filter(im=>!mugshotHit(im));
 // Last resort: when a person has no clean photo at all, a booking photo
 // that names them and nobody else is better than no photo — it is often
 // the only photo of a private person in a news story. A booking photo
 // naming a DIFFERENT person stays rejected either way.
 if(!kept.length&&allowMug)kept=images.filter(im=>mugshotHit(im)&&!otherNameIn(im.title,name));
 kept.sort((a,b)=>(otherNameIn(a.title,name)?1:0)-(otherNameIn(b.title,name)?1:0));
 return kept;
}
// New transcript lines landed for this episode (a repair merge, or a
// transcription completing): the mention list was built from the old lines,
// so mark it stale and clear it — the mention card logic re-prepares it
// from the updated transcript. Resolved photo lookups survive (prepareMentions
// carries them over for the same episode), so nothing is re-fetched.
function invalidateMentions(id){
 if(mentionState.id!==id)return;
 mentionState.done=false;mentionState.lastTry=0;mentionState.items=[];mentionState.shownKey=null;mentionState.current=null;
 setMentionArt(null);
}
function buildEpisodeInsights(record,breaks=[]){
 const lines=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&String(l.text||'').trim()).map(l=>({t:Number(l.t),text:String(l.text).trim()})).sort((a,b)=>a.t-b.t);
 if(lines.length<8)return null;
 const duration=Math.max(lines[lines.length-1].t+5,Number(record?.duration)||0);
 const stop=new Set("the,a,an,and,or,but,of,to,in,on,at,for,with,as,by,is,are,was,were,be,been,it,its,this,that,i,you,he,she,we,they,my,your,his,her,our,their,me,him,us,them,so,just,like,really,very,yeah,okay,right,now,then,there,here,what,when,where,who,how,why,about,into,over,after,before,while,one,two,im,youre,thats,dont,ive".split(','));
 const wordsOf=text=>(String(text).toLowerCase().match(/[a-z][a-z'-]{2,}/g)||[]).map(w=>w.replace(/^[-']+|[-']+$/g,'')).filter(w=>w.length>2&&!stop.has(w));
 const freq=new Map();for(const l of lines)for(const w of wordsOf(l.text))freq.set(w,(freq.get(w)||0)+1);
 // Chapter split candidates: commercial break ends (content resuming) and
 // topic-shift cues, spaced 3-10 minutes apart.
 const cueRe=/\b(welcome back|coming up|moving on|next up|let's (?:talk|get into|move on|turn to)|our (?:next|first) (?:story|case|topic|guest)|today's (?:case|story|episode))\b/i;
 const candidates=[];
 for(const b of breaks||[])if(Number.isFinite(b?.end)&&b.end>30&&b.end<duration-60)candidates.push(Math.round(b.end));
 for(const l of lines)if(l.t>60&&cueRe.test(l.text))candidates.push(Math.round(l.t));
 candidates.sort((a,b)=>a-b);
 const starts=[0];let last=0;
 for(const c of candidates){if(c-last>=180&&duration-c>=120){starts.push(c);last=c}}
 const merged=[0];let prev=0;
 for(const s of starts.slice(1)){while(s-prev>600){prev+=420;merged.push(prev)}merged.push(s);prev=s}
 while(duration-prev>600){prev+=420;merged.push(prev)}
 while(merged.length>1&&duration-merged[merged.length-1]<120)merged.pop();
 const chapters=merged.map((t,i)=>{
  const end=merged[i+1]??duration;
  const seg=lines.filter(l=>l.t>=t&&l.t<end);
  let title='';
  const topName=extractMentions(seg).filter(x=>x.name.includes(' ')).sort((a,b)=>b.times.length-a.times.length)[0];
  if(topName&&topName.times.length>=2)title=topName.name;
  if(!title){
   const segFreq=new Map();for(const l of seg)for(const w of wordsOf(l.text))segFreq.set(w,(segFreq.get(w)||0)+1);
   const words=[...segFreq.entries()].filter(([,n])=>n>=2).sort((a,b)=>(b[1]*b[1]/(freq.get(b[0])+2))-(a[1]*a[1]/(freq.get(a[0])+2))).slice(0,3).map(([w])=>w[0].toUpperCase()+w.slice(1));
   title=words.join(' ')||(i===0?'Introduction':'Part '+(i+1));
  }
  return {t,title};
 });
 // Summary: the most central sentence from each quarter of the episode.
 const sentences=[];
 for(const l of lines)for(const s of l.text.split(/(?<=[.!?])\s+/)){const text=s.trim();const n=text.split(/\s+/).filter(Boolean).length;if(n>=6&&n<=34)sentences.push({t:l.t,text})}
 const nameKeys=extractMentions(lines).filter(x=>x.name.includes(' ')).map(x=>x.key);
 const score=s=>{let sc=0;for(const w of wordsOf(s.text))sc+=freq.get(w)||0;sc/=Math.sqrt(Math.max(1,s.text.split(/\s+/).length));if(nameKeys.some(k=>s.text.toLowerCase().includes(k)))sc*=1.6;return sc};
 const bullets=[];const seenHeads=new Set();
 for(let q=0;q<4;q++){
  const lo=duration*q/4,hi=duration*(q+1)/4;
  const pool=sentences.filter(s=>s.t>=lo&&s.t<hi).sort((a,b)=>score(b)-score(a));
  for(const cand of pool){const head=cand.text.toLowerCase().split(/\s+/).slice(0,5).join(' ');if(seenHeads.has(head))continue;seenHeads.add(head);let text=cand.text[0].toUpperCase()+cand.text.slice(1);if(!/[.!?]$/.test(text))text+='.';bullets.push({t:cand.t,text});break}
 }
 bullets.sort((a,b)=>a.t-b.t);
 if(!bullets.length)return null;
 const names=extractMentions(lines).sort((a,b)=>((b.name.includes(' ')?1:0)-(a.name.includes(' ')?1:0))||(b.times.length-a.times.length)).filter(x=>x.name.includes(' ')||x.times.length>=5).slice(0,6).map(x=>x.name);
 return {key:record?.audioKey||'',chapters,bullets:bullets.map(b=>b.text),names,at:Date.now()};
}
async function imageLookup(name,allowMug=false,q=''){
 const key=name.toLowerCase()+(allowMug?':mug':'')+(q?':ctx':'');
 if(key in imgCache)return imgCache[key];
 let out=null;
 try{
  const u='https://api.openverse.org/v1/images/?page_size=8&license_type=all&q='+encodeURIComponent(q||name);
  const r=await fetch(u);const j=await r.json();
  const tokens=name.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>2);
  const all=(j?.results||[]).filter(x=>x&&(x.thumbnail||x.url)).map(x=>({src:x.thumbnail||x.url,full:x.url||x.thumbnail,link:x.foreign_landing_url||x.url||'',title:String(x.title||'').replace(/\s+/g,' ').trim(),credit:String(x.creator||'').replace(/\s+/g,' ').trim()}));
  const lastToken=tokens[tokens.length-1];
  const pick=list=>{
   const scored=list.map(x=>{const tt=x.title.toLowerCase().split(/[^a-z0-9]+/);return{x,all:tokens.every(w=>tt.includes(w)),last:lastToken?tt.includes(lastToken):true}}).filter(y=>y.last);
   scored.sort((a,b)=>((otherNameIn(a.x.title,name)?1:0)-(otherNameIn(b.x.title,name)?1:0))||((b.all?1:0)-(a.all?1:0)));
   return scored.map(y=>y.x).slice(0,8);
  };
  let images=pick(all.filter(im=>!mugshotHit(im)));
  if(!images.length&&allowMug)images=pick(all.filter(im=>mugshotHit(im)&&!otherNameIn(im.title,name)));
  if(images.length)out={images};
 }catch{}
 imgCache[key]=out;
 try{const ks=Object.keys(imgCache);while(ks.length>200)delete imgCache[ks.shift()];localStorage.setItem('pf-img-v11',JSON.stringify(imgCache))}catch{}
 return out;
}
async function bingImageLookup(name,loose=false,allowMug=false,q=''){
 try{
  const http=window.Capacitor?.Plugins?.CapacitorHttp;
  if(!http)return null;
  const headers={'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'};
  const parse=(html,strict)=>{
   const clean=String(html||'').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/\\u002f/g,'/');
   const objs=clean.match(/\{[^{}]*"murl":"[^"]+"[^{}]*\}/g)||[];
   const lastTok=name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).pop()||'';
   const nameToks=name.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>2);
   const multi=name.trim().includes(' ');
   const images=[];const seen=new Set();
   for(const o of objs){
    const m=o.match(/"murl":"(https:[^"]+)"/)?.[1],t=o.match(/"turl":"(https:[^"]+)"/)?.[1];
    if(!m||!t||seen.has(m))continue;seen.add(m);
    const title=(o.match(/"t":"([^"]*)"/)?.[1]||'').replace(/<[^>]+>/g,'').trim();
    const pu=o.match(/"purl":"(https:[^"]+)"/)?.[1]||'';
    if(strict){
     if(multi&&title&&lastTok&&!title.toLowerCase().split(/[^a-z0-9]+/).includes(lastTok))continue;
    }else if(multi){
     const hay=(title+' '+pu).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
     if(!nameToks.every(nt=>hay.some(w=>nearName(w,nt))))continue;
    }
    let credit='Bing Images';try{credit=new URL(pu).hostname.replace(/^www\./,'')||credit}catch{}
    images.push({src:t,full:m,link:pu||m,title:title||name,credit});
    if(images.length>=8)break;
   }
   return images;
  };
  const urls=['https://www.bing.com/images/search?q='+encodeURIComponent(q||name),'https://www.bing.com/images/async/search?q='+encodeURIComponent(q||name)+'&first=0&count=20'];
  const htmls=[];let images=[];
  for(const u of urls){
   const r=await http.get({url:u,headers});htmls.push(r?.data);
   const got=parse(r?.data,true);
   if(got.length>images.length)images=got;
   if(images.length>=3)break;
  }
  if(!images.length&&loose){
   for(const h of htmls){const got=parse(h,false);if(got.length>images.length)images=got}
  }
  if(images.length){const ranked=rankMentionImages(images,name,allowMug);if(ranked.length)return{images:ranked}}
  return null;
 }catch{return null}
}
function newsPhotoFromHtml(html,pageUrl,name,allowMug=false){
 try{
  const doc=String(html||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'");
  const meta=prop=>{const m=doc.match(new RegExp('<meta[^>]+(?:property|name)=["\']'+prop+'["\'][^>]+content=["\']([^"\']+)["\']','i'))||doc.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']'+prop+'["\']','i'));return m?.[1]?.trim()||''};
  const title=meta('og:title').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
  if(!title)return null;
  const nameToks=name.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>2);
  const titleToks=title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if(!nameToks.length||!nameToks.every(nt=>titleToks.some(w=>nearName(w,nt))))return null;
  let img=meta('og:image')||meta('twitter:image');
  if(!img)return null;
  img=new URL(img,pageUrl).href;
  if(!/^https:/i.test(img))return null;
  if(!allowMug&&MUGSHOT_RE.test((title+' '+pageUrl+' '+img).toLowerCase()))return null;
  let credit='';try{credit=new URL(pageUrl).hostname.replace(/^www\./,'')}catch{}
  return {src:img,full:img,link:pageUrl,title,credit:credit||'News photo'};
 }catch{return null}
}
async function newsImageLookup(name,allowMug=false,q=''){
 const cacheKey='news:'+name.toLowerCase()+(allowMug?':mug':'')+(q?':ctx':'');
 if(cacheKey in imgCache)return imgCache[cacheKey];
 let out=null;
 try{
  const http=window.Capacitor?.Plugins?.CapacitorHttp;
  if(http){
   const headers={'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'};
   const sr=await http.get({url:'https://www.bing.com/search?q='+encodeURIComponent(q?q+' news':'"'+name+'" news'),headers});
   const html=String(sr?.data||'').replace(/&amp;/g,'&');
   const links=[];const seen=new Set();
   for(const m of html.matchAll(/<h2[^>]*>\s*<a[^>]+href="(https:[^"]+)"/g)){const u=m[1];if(seen.has(u)||/bing\.com|microsoft\.com|msn\.com/.test(u))continue;seen.add(u);links.push(u);if(links.length>=4)break}
   const images=[];
   for(const u of links){
    if(images.length>=2)break;
    try{const r=await http.get({url:u,headers});const got=newsPhotoFromHtml(r?.data,u,name,allowMug);if(got&&!images.some(x=>x.full===got.full))images.push(got)}catch{}
   }
   if(images.length){const ranked=rankMentionImages(images,name,allowMug);if(ranked.length)out={images:ranked}}
  }
 }catch{}
 imgCache[cacheKey]=out;
 try{const ks=Object.keys(imgCache);while(ks.length>200)delete imgCache[ks.shift()];localStorage.setItem('pf-img-v11',JSON.stringify(imgCache))}catch{}
 return out;
}
const PERSON_RE=/\b(actor|actress|singer|rapper|author|writer|poet|politician|player|athlete|victim|murderer|killer|criminal|officer|detective|artist|musician|model|president|senator|governor|mayor|judge|lawyer|attorney|doctor|professor|scientist|activist|journalist|businessman|businesswoman|entrepreneur|comedian|soldier|priest|pastor|coach|chef|photographer|teacher|farmer|pilot|astronaut|historian|philosopher|economist|surgeon|nurse|firefighter|veteran|man|woman|boy|girl|mother|father|brother|sister|husband|wife|son|daughter|king|queen|prince|princess|emperor|pope|saint|footballer|golfer|boxer|wrestler|swimmer|runner|cyclist)\b/;
const PLACE_RE=/\b(city|town|village|county|state|country|capital|river|lake|mountain|mountains|island|islands|park|neighborhood|neighbourhood|district|region|province|territory|beach|valley|desert|forest|peninsula|bay|harbor|harbour|university|college|hospital|museum|stadium|bridge|castle|palace|cathedral|ocean|sea|volcano|canyon|waterfall|continent|republic|kingdom|borough|township)\b/;
let kindCache;try{kindCache=JSON.parse(localStorage.getItem('pf-kind-v2')||'{}')}catch{kindCache={}}
async function mentionKind(name){
 const key=name.toLowerCase();
 if(key in kindCache)return kindCache[key];
 let kind='unknown';
 try{
  const u='https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&prop=description&gsrsearch='+encodeURIComponent(name);
  const r=await fetch(u);const j=await r.json();
  const pages=j?.query?.pages?Object.values(j.query.pages):[];
  const pg=pages[0];
  if(pg){
   const titleTokens=pg.title.toLowerCase().split(/[^a-z0-9]+/);
   const nameTokens=key.split(/[^a-z0-9]+/).filter(w=>w.length>2);
   const desc=(pg.description||'').toLowerCase();
   const titleMatch=name.includes(' ')?nameTokens.every(w=>titleTokens.includes(w)):nameTokens.some(w=>titleTokens.includes(w));
   if(desc&&titleMatch){
    if(PERSON_RE.test(desc))kind='person';
    else if(PLACE_RE.test(desc))kind='place';
    else kind='other';
   }
  }
 }catch{}
 kindCache[key]=kind;
 try{const ks=Object.keys(kindCache);while(ks.length>300)delete kindCache[ks.shift()];localStorage.setItem('pf-kind-v2',JSON.stringify(kindCache))}catch{}
 return kind;
}
function ensureMention(it){
 if(!it||mentionState.resolved.has(it.key)||mentionState.pending.has(it.key))return;
 mentionState.pending.add(it.key);
 (async()=>{
  try{
   const kind=await mentionKind(it.name);
   if(!mentionGateOk(kind,it.name)){mentionState.resolved.set(it.key,{rejected:true});return}
   const data=it.photos?.length?{images:it.photos}:await lookupMentionPhotos(it.name,kind,it.assoc?it.assoc.split(' ').pop():'',it.rawName||'');
   mentionState.resolved.set(it.key,data||{images:[]});
  }catch{mentionState.resolved.set(it.key,{images:[]})}
  finally{mentionState.pending.delete(it.key)}
 })();
}
function mentionGateOk(kind,name){return kind==='person'||kind==='place'||(kind==='unknown'&&String(name).includes(' '))}
async function verifyCtxImages(data,name,ctxSurname,notes=[]){
 // For a name the app resolved by association, a photo counts only if
 // its source page is about the case: the page — its text or its
 // markup — must name both the primary person and this person's
 // surname, as plain words.
 // Professional-profile pages of same-named strangers never mention the
 // primary. (The first version demanded a full name-pair scan of the
 // page and rejected everything, Diana Smith included.)
 const http=window.Capacitor?.Plugins?.CapacitorHttp;
 if(!http||!data?.images?.length)return null;
 const sur=name.split(' ').pop().toLowerCase(),ctxLc=ctxSurname.toLowerCase();
 // Case-linked candidates first: a source page whose address carries
 // the primary surname (the show's own episode page, say) is the most
 // likely home of the real photo, whatever order the search returned.
 const squashUrl=u=>String(u||'').toLowerCase().replace(/[^a-z]/g,'');
 const caseFirst=im=>squashUrl(im.link+' '+im.full+' '+im.src).includes(ctxLc)?0:1;
 const ordered=[...data.images].sort((a,b)=>caseFirst(a)-caseFirst(b));
 for(const im of ordered.slice(0,8)){
  if(!im.link){notes.push('a candidate had no source page');continue}
  let host='';try{host=new URL(im.link).hostname.replace(/^www\./,'')}catch{}
  let html='';
  try{const r=await http.get({url:im.link,headers:{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'}});html=String(r.data||'')}catch{notes.push('a candidate’s page ('+host+') could not be loaded');continue}
  // Read the markup, not just the visible text: on the pages that
  // matter, the person's name often lives in the photo's own filename
  // or caption attribute (…/uploads/2020/12/RheubanSchmidt.jpg on the
  // show's episode page), and tag-stripping erased it — that page read
  // as naming the primary only, and the real photo was rejected.
  const flat=html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').toLowerCase();
  if(flat.includes(sur)&&flat.includes(ctxLc)){notes.push('a candidate’s page ('+host+') names both the person and '+ctxSurname+' — verified');return {images:[im]}}
  notes.push('a candidate’s page ('+host+') did not name both — rejected (missing: '+(!flat.includes(sur)?sur:ctxLc)+')');
 }
 return null;
}
const sweepCache={};
async function assocNewsSweep(name,ctxSurname,notes=[],rawName=''){
 // For a resolved name: web-search the person together with the case,
 // open the articles, and harvest photos captioned with the person.
 // Newsrooms caption their photos; the transcript pages the name
 // resolver reads carry no captioned photos at all (4.0.86 diagnostics:
 // the harvest pool was podcast artwork, and context image searches
 // returned almost nothing).
 const key=name.toLowerCase();
 if(key in sweepCache){notes.push(...sweepCache[key].tr);return sweepCache[key].out}
 const http=window.Capacitor?.Plugins?.CapacitorHttp;
 let out=null;const tr=[];
 if(http){
  const headers={'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'};
  const surname=name.split(' ').pop();
  try{
   const links=[];const seen=new Set();
   const variants=[name];
   if(rawName&&rawName.toLowerCase()!==name.toLowerCase())variants.push(rawName);
   for(const v of variants){
    for(const q of ['"'+v+'" '+ctxSurname,'"'+v+'"']){
     const sr=await http.get({url:'https://www.bing.com/search?q='+encodeURIComponent(q),headers});
     for(const u of assocSweepLinks(String(sr?.data||''),surname,ctxSurname))if(!seen.has(u)){seen.add(u);links.push(u)}
    }
   }
   // A second engine: DuckDuckGo's index carries case coverage Bing's
   // phone results missed more than once in this feature's testing.
   for(const q of ['"'+name+'" '+ctxSurname,'"'+name+'"']){
    const sr=await http.get({url:'https://html.duckduckgo.com/html/?q='+encodeURIComponent(q),headers});
    const dd=assocDDG(String(sr?.data||''));
    dd.blocks.forEach((b,i)=>{const t=b.toLowerCase();if(t.includes(surname.toLowerCase())||t.includes(ctxSurname.toLowerCase())){const u=dd.links[i];if(u&&!seen.has(u)){seen.add(u);links.push(u)}}});
   }
   tr.push('sweep: '+links.length+' article link(s) from the searches');
   for(const u of links.slice(0,12)){
    let host=u;try{host=new URL(u).hostname.replace(/^www\./,'')}catch{}
    try{
     const r=await http.get({url:u,headers});
     const diag={};
     const photos=assocArticleImages(String(r?.data||''),u,name,ctxSurname,diag);
     if(photos.length){out={images:photos};tr.push(host+': captioned photo found');break}
     tr.push(host+': '+(diag.gated?'page does not name '+ctxSurname:'scanned '+(diag.scanned||0)+' photo(s), no caption matched'+(diag.closest?' (closest: "'+diag.closest+'")':'')));
    }catch{tr.push(host+': page could not be loaded')}
   }
  }catch{tr.push('sweep: a search step failed')}
 }
 notes.push(...tr);
 sweepCache[key]={out,tr};
 return out;
}
async function braveImageLookup(name,ctxSurname){
 // Brave Images' index carries photos the other engines miss. For
 // Ruben Schmidt its top result is the Crime Junkie site's own episode
 // page hosting a file named RheubanSchmidt.jpg, and that page names
 // both Schmidt and Copsey — so the standard page verification passes
 // it unchanged; this lookup only has to deliver the candidate.
 // Results are embedded in the results page as JS objects:
 // {title, url:<source page>, thumbnail:{src, original:<image>}}.
 const http=window.Capacitor?.Plugins?.CapacitorHttp;
 if(!http)return null;
 const sur=name.split(' ').pop().toLowerCase();
 try{
  const r=await http.get({url:'https://search.brave.com/images?q='+encodeURIComponent(name+' '+ctxSurname),headers:{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'}});
  const raw=String(r?.data||'').replace(/\\u002F/g,'/').replace(/\\u003A/g,':');
  const out=[];const seen=new Set();
  const last=(win,re)=>{const ms=[...win.matchAll(re)];return ms.length?ms[ms.length-1][1]:''};
  for(const m of raw.matchAll(/original:"(https:[^"]+)"/g)){
   const img=m[1];
   if(seen.has(img))continue;
   const win=raw.slice(Math.max(0,m.index-900),m.index);
   const page=last(win,/url:"(https:[^"]+)"/g);
   const thumb=last(win,/src:"(https:[^"]+)"/g)||img;
   const title=last(win,/title:"([^"]*)"/g);
   // The candidate must at least claim the surname — in the image's own
   // filename or in its title. Page verification decides the rest.
   const squash=(img.split('/').pop()||'').toLowerCase().replace(/[^a-z]/g,'');
   if(!squash.includes(sur)&&!title.toLowerCase().includes(sur))continue;
   seen.add(img);
   let host='';try{host=new URL(page||img).hostname.replace(/^www\./,'')}catch{}
   out.push({src:thumb,full:img,link:page||img,title:title||name,credit:host});
   if(out.length>=8)break;
  }
  return out.length?{images:out}:null;
 }catch{return null}
}
async function lookupMentionPhotos(name,kind,ctx='',rawName=''){
 const chain=async(q,mug)=>{
  let d;
  if(kind==='person'||kind==='unknown'){d=await bingImageLookup(name,true,mug,q);if(!d)d=await imageLookup(name,mug,q);if(!d)d=await newsImageLookup(name,mug,q)}
  else{d=await imageLookup(name,mug,q);if(!d)d=await bingImageLookup(name,false,mug,q)}
  return d;
 };
 let d=null;
 if(ctx){
  // A name the app resolved by association is searched with the case
  // context first ("Ruben Schmidt Copsey"), and every candidate must
  // verify against its source page (verifyCtxImages). If none does,
  // there is no photo: an unverified same-named stranger (a financial
  // advisor on 4.0.83, a researcher on 4.0.84) is worse than none, so
  // the plain passes below are NOT used for resolved names.
  const notes=[];
  d=await assocNewsSweep(name,ctx,notes,rawName);
  notes.push('news-article sweep: '+(d?d.images.length+' captioned photo(s) found':'nothing captioned'));
  const swept=!!d;
  if(!d){
   d=await braveImageLookup(name,ctx);
   notes.push('Brave Images: '+(d?d.images.length+' candidate(s)':'nothing'));
   if(d)d=await verifyCtxImages(d,name,ctx,notes);
  }
  if(!d){
   d=await chain(name+' '+ctx,false);
   notes.push('context search (clean): '+(d?d.images.length+' candidate(s)':'nothing'));
   if(d)d=await verifyCtxImages(d,name,ctx,notes);
  }
  if(!d){
   d=await chain(name+' '+ctx,true);
   notes.push('context search (booking-photo pass): '+(d?d.images.length+' candidate(s)':'nothing'));
   if(d)d=await verifyCtxImages(d,name,ctx,notes);
  }
  notes.push(d?(swept?'showing the captioned photo from a case article':'showing the verified photo'):'no verified photo');
  photoDebug[name]=notes;
  return d;
 }
 d=await chain('',false);
 // Nothing clean anywhere: run the chain once more allowing booking
 // photos that name this person and nobody else (see rankMentionImages).
 if(!d)d=await chain('',true);
 return d;
}
function updateMentionCard(){
 const card=$('mentionCard');if(card)card.hidden=true;
 const id=S.current;
 if(!id||!S.episodes[id]){setMentionArt(null);return}
 if(mentionState.id!==id){prepareMentions(id);setMentionArt(null);return}
 if(!mentionState.done&&!mentionState.preparing&&Date.now()-mentionState.lastTry>30000)prepareMentions(id);
 if(!mentionState.items.length){setMentionArt(null);return}
 const t=audio.currentTime||0;let cur=null,upcoming=null;
 for(const it of mentionState.items){
  let latest=-1;
  for(const x of it.times){if(x<=t)latest=x;else break}
  if(latest>=0&&t-latest<=10&&(!cur||latest>cur.latest))cur={it,latest};
  if(!upcoming&&it.times[0]>t)upcoming=it;
 }
 if(upcoming)ensureMention(upcoming);
 for(const it of mentionState.items){const nt=it.times.find(x=>x>t);if(nt&&nt-t<=30)ensureMention(it)}
 if(!cur){setMentionArt(null);return}
 ensureMention(cur.it);
 const d=mentionState.resolved.get(cur.it.key);
 if(!d||d.rejected||!d.images?.length){setMentionArt(null);return}
 const im=d.images[0];
 setMentionArt({id,stamp:cur.it.key+':'+cur.latest,src:im.src,name:cur.it.name,credit:im.credit||'Openverse'});
}
let mentionArt=null;
function mentionArtHTML(){const a=mentionArt;return `<div class="mention-art-wrap"><img class="mention-art-bg" src="${esc(a.src)}" alt="" onerror="this.remove()"><img class="mention-art-img" src="${esc(a.src)}" alt="" onerror="mentionImgError()"><div class="mention-art-cap"><b>${esc(a.name)}</b><span>Photo: ${esc(a.credit||'Openverse')}</span></div></div>`}
function mentionImgError(){
 if(!mentionArt)return;
 const key=mentionArt.stamp.slice(0,mentionArt.stamp.lastIndexOf(':'));
 const d=mentionState.resolved.get(key);
 if(d?.images)d.images=d.images.filter(im=>im.src!==mentionArt.src);
 setMentionArt(null);
 updateMentionCard();
}
function setMentionArt(a){
 const changed=(a?.stamp||null)!==(mentionArt?.stamp||null)||(a?.id||null)!==(mentionArt?.id||null);
 mentionArt=a;
 if(changed){fullArtKey='__mention__';const e=S.episodes[S.current];if(e)renderFullPlayer(e)}
}
function dismissMention(){
 const card=$('mentionCard');if(card)card.hidden=true;
 if(mentionState.shownKey)mentionState.dismissedFor=mentionState.shownKey+':'+mentionState.shownLatest;
}
async function mentionReport(){
 const id=S.current;if(!id){toast('Choose an episode first');return}
 modal('<h2>Popup report</h2><p class="muted">Building report\u2026</p>');
 const rec=await storedTranscript(id).catch(()=>null);
 const out=['PodFlow mention popup report','Version: '+APP_VERSION,'Episode: '+(S.episodes[id]?.title||''),'Playback position: '+fmt(audio.currentTime||0),'Transcript lines: '+(rec?.lines?.length||0),'Transcript source: '+(rec?.source||'None'),'Transcript complete: '+!!rec?.complete,'Popup state ready: '+(mentionState.id===id),'Names found in this episode: '+mentionState.items.length,''];
 if(!mentionState.items.length)out.push('(none \u2014 the app found no names in this transcript)');
 for(const it of mentionState.items.slice(0,40)){
  const d=mentionState.resolved.get(it.key);
  const status=!d?(mentionState.pending.has(it.key)?'searching\u2026':'not searched yet'):d.rejected?'rejected by the people/places check':(d.images?.length?d.images.length+' photo(s) found':'no photo found');
  out.push(it.name+(it.via?' [resolved from "'+it.via+'"]':'')+' \u2014 mentioned '+it.times.length+'\u00d7, first at '+fmt(it.times[0])+' \u2014 '+(kindCache[it.key]||'not classified')+' \u2014 '+status);
 }
 if(assocDebug.id===id&&assocDebug.lines.length){out.push('','Association checks:');for(const l of assocDebug.lines)out.push(l)}
 const pres=mentionState.items.filter(i=>i.via&&photoDebug[i.name]);
 if(pres.length){out.push('','Photo checks (resolved names):');for(const i of pres)out.push(i.name+': '+photoDebug[i.name].join('; '))}
 modal(`<h2>Popup report</h2><textarea readonly rows="14" style="width:100%;box-sizing:border-box;font-size:13px;user-select:text;-webkit-user-select:text">${esc(out.join('\n'))}</textarea><button onclick="closeModal()">Close</button>`);
}
function openPhotoLookup(){
 const pre=mentionState?.current?.it?.name||'';
 modal(`<h2>Photo lookup</h2><p class="muted">Photos of a person or place — type a name from the episode.</p><input id="photoName" type="text" placeholder="Name" value="${esc(pre)}" autocomplete="off" onkeydown="if(event.key==='Enter')runPhotoLookup()" style="width:100%;padding:10px;margin:10px 0;box-sizing:border-box"><button onclick="runPhotoLookup()">Show photos</button> <button onclick="mentionReport()">Popup report</button> <button onclick="closeModal()">Cancel</button>`);
 setTimeout(()=>{const i=document.getElementById('photoName');if(i){i.focus();i.select()}},60);
}
async function runPhotoLookup(){
 const name=document.getElementById('photoName')?.value.trim();if(!name)return;
 modal(`<h2>${esc(name)}</h2><p class="muted">Searching for photos\u2026</p>`);
 const kind=await mentionKind(name);
 const d=await lookupMentionPhotos(name,kind);
 const gUrl='https://www.google.com/search?tbm=isch&q='+encodeURIComponent(name);
 if(!d?.images?.length){closeModal();window.open(gUrl,'_blank');return}
 modal(`<h2>${esc(name)}</h2><div class="mention-grid">${d.images.map(im=>`<a href="${esc(im.link||im.full)}" target="_blank" rel="noopener"><img src="${esc(im.src)}" alt="${esc(im.title||name)}" loading="lazy"></a>`).join('')}</div><p><a href="${gUrl}" target="_blank" rel="noopener">See photos on Google Images \u2197</a></p><button onclick="closeModal()">Close</button>`);
}
function openMention(){
 const key=mentionState.shownKey;if(!key)return;
 const it=mentionState.items.find(x=>x.key===key);
 const d=mentionState.resolved.get(key);if(!it||!d||d.rejected)return;
 const gUrl='https://www.google.com/search?tbm=isch&q='+encodeURIComponent(it.name);
 if(!d.images?.length){window.open(gUrl,'_blank');return}
 modal(`<h2>${esc(it.name)}</h2><div class="mention-grid">${d.images.map(im=>`<a href="${esc(im.link||im.full)}" target="_blank" rel="noopener"><img src="${esc(im.src)}" alt="${esc(im.title||it.name)}" loading="lazy"></a>`).join('')}</div><p><a href="${gUrl}" target="_blank" rel="noopener">See photos on Google Images ↗</a></p><button onclick="closeModal()">Close</button>`);
}
function nextEpisode(){const id=S.current;if(!id||!S.episodes[id])return;if(!S.played[id]){S.played[id]=Date.now();S.positions[id]=0}S.queue=S.queue.filter(x=>x!==id);let next=navigator.onLine===false?S.queue.find(x=>S.downloads[x]):S.queue[0];if(!next){const eps=Object.values(S.episodes).filter(e=>e.show===S.episodes[id].show).sort((a,b)=>(a.date||0)-(b.date||0));const idx=eps.findIndex(e=>e.id===id);const cand=eps[idx+1];if(cand)next=cand.id}save();if(next)playEpisode(next,0);else{toast('No next episode available');render()}}
function speedDialog(){cyclePlaybackSpeed()}
function showSpeedMenu(){const v=currentSpeed();const options=[.5,.75,1,1.1,1.25,1.4,1.5,1.75,2,2.25,2.5,2.75,3];if(!options.some(x=>Math.abs(x-v)<.001))options.push(v);options.sort((a,b)=>a-b);modal('<h2>Playback speed</h2><p class="muted">Choose a speed to continue listening.</p><div class="speed-list">'+options.map(x=>'<button class="'+(Math.abs(x-v)<.001?'speed-selected':'')+'" aria-pressed="'+(Math.abs(x-v)<.001)+'" onclick="selectPlaybackSpeed('+x+')"><span>'+speedLabel(x)+'</span><span aria-hidden="true">'+(Math.abs(x-v)<.001?'✓':'')+'</span></button>').join('')+'</div>')}
function selectPlaybackSpeed(v){if(!audio.src){S.settings.speed=v;save()}applyRate(v);const lt=learnShowSpeed(v);if(lt)toast('Speed saved for '+lt);closeModal()}
let speedPress=null,speedSuppressUntil=0;
function clearSpeedPress(){if(speedPress){clearTimeout(speedPress.timer);speedPress=null}}
document.addEventListener('pointerdown',e=>{const b=e.target.closest?.('[data-speed-control]');if(!b||e.button!==0||!e.isPrimary)return;clearSpeedPress();const p={id:e.pointerId,x:e.clientX,y:e.clientY,button:b,timer:null};speedPress=p;p.timer=setTimeout(()=>{if(speedPress!==p||!b.isConnected)return;speedSuppressUntil=Date.now()+2000;showSpeedMenu()},500)},true);
document.addEventListener('pointermove',e=>{if(speedPress?.id===e.pointerId&&Math.hypot(e.clientX-speedPress.x,e.clientY-speedPress.y)>12)clearSpeedPress()},true);
for(const name of ['pointerup','pointercancel'])document.addEventListener(name,e=>{if(speedPress?.id===e.pointerId)clearSpeedPress()},true);
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-speed-control]');if(b&&Date.now()<speedSuppressUntil){e.preventDefault();e.stopImmediatePropagation();speedSuppressUntil=0}},true);
document.addEventListener('contextmenu',e=>{if(!e.target.closest?.('[data-speed-control]'))return;e.preventDefault();if(Date.now()>=speedSuppressUntil){clearSpeedPress();speedSuppressUntil=Date.now()+1000;showSpeedMenu()}},true);
document.addEventListener('keydown',e=>{if(e.target.closest?.('[data-speed-control]')&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')||e.key==='ArrowDown')){e.preventDefault();showSpeedMenu()}},true);
window.addEventListener('blur',clearSpeedPress);
function sleepDialog(){modal(`<h2>Sleep timer</h2><p class="muted">${sleepEpisode?'End of episode':sleepEnd?fmt((sleepEnd-Date.now())/1000)+' remaining':'Not set'}</p><div class="settings section">${[15,30,45,60].map(n=>`<button onclick="setSleep(${n})">${n} minutes</button>`).join('')}<button onclick="setSleep(-1)">End of episode</button><button onclick="setSleep(0)">Cancel timer</button></div>`)}
function setSleep(n){sleepEpisode=n===-1;sleepEnd=n>0?Date.now()+n*60000:0;closeModal();toast(n===-1?'Sleep at end of episode':n?'Sleep timer set':'Sleep timer canceled')}
setInterval(()=>{if(sleepEnd&&Date.now()>=sleepEnd){sleepEnd=0;audio.pause();toast('Sleep timer finished')}},500);
function bookmark(){if(!S.current){toast('Choose an episode first');return}let id=S.current,t=audio.currentTime||0;modal(`<h2>Bookmark at ${fmt(t)}</h2><form class="settings section" onsubmit="event.preventDefault();saveBookmark('${id}',${t},this.note.value)"><input name="note" placeholder="Optional note"><button class="primary">Save bookmark</button></form>`)}
function saveBookmark(id,t,note){S.bookmarks.unshift({id,time:t,note,date:Date.now()});save();closeModal();render();toast('Bookmark saved')}
function drive(on){if(on&&document.body.classList.contains('now-expanded'))expandPlayer(false);document.body.classList.toggle('driving',on)}
function mediaMeta(e){if(!('mediaSession'in navigator)||!e)return;const ms=navigator.mediaSession;try{ms.metadata=new MediaMetadata({title:e.title,artist:S.shows[e.show]?.title||'PodFlow',album:'PodFlow',artwork:[{src:safeURL(e.art)||new URL('./podflow-icon.png',location.href).href}]})}catch{}const seek=t=>{if(!audio.src||!Number.isFinite(t))return;audio.currentTime=Math.max(0,Math.min(Number.isFinite(audio.duration)?audio.duration:Infinity,t));persistPosition()};const actions={play:()=>{if(audio.paused)togglePlay()},pause:()=>audio.pause(),stop:()=>{audio.pause();persistPosition()},seekbackward:d=>seek(audio.currentTime-(d?.seekOffset||S.settings.back)),seekforward:d=>seek(audio.currentTime+(d?.seekOffset||S.settings.forward)),seekto:d=>seek(d.seekTime),nexttrack:()=>{if(S.queue.length)playEpisode(S.queue[0]);else skip(1)},previoustrack:()=>skip(-1)};for(const [action,fn] of Object.entries(actions))try{ms.setActionHandler(action,fn)}catch{}syncMediaState()}
function syncMediaState(){if(!('mediaSession'in navigator))return;try{navigator.mediaSession.playbackState=!S.current||!audio.src?'none':audio.paused?'paused':'playing'}catch{}}
audio.addEventListener('playing',syncMediaState);audio.addEventListener('pause',syncMediaState);audio.addEventListener('ended',syncMediaState);audio.addEventListener('emptied',syncMediaState);
function sanitizedHTML(s){let doc=new DOMParser().parseFromString(s||'','text/html');let allowed=new Set(['P','BR','B','STRONG','I','EM','UL','OL','LI','A','H1','H2','H3','BLOCKQUOTE','DIV','SPAN']);function walk(n){if(n.nodeType===3){let text=n.textContent;return esc(text).replace(/\b(?:(\d+):)?(\d{1,2}):(\d{2})\b/g,(m,h,a,b)=>`<button class="small" onclick="jump(${Number(h||0)*3600+Number(a)*60+Number(b)})">${m}</button>`)}if(n.nodeType!==1)return '';if(['SCRIPT','STYLE','IFRAME','OBJECT'].includes(n.tagName))return '';let inner=Array.from(n.childNodes).map(walk).join('');if(!allowed.has(n.tagName))return inner;if(n.tagName==='A'){let u=safeURL(n.getAttribute('href'));return u?`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.textContent)}</a>`:inner}return `<${n.tagName.toLowerCase()}>${inner}</${n.tagName.toLowerCase()}>`}return Array.from(doc.body.childNodes).map(walk).join('')}

let transcriptJob=null,transcriptView=null,transcriptActive=null,transcriptFollow=true;
const transcriptKey=id=>'transcript:'+id;
async function storedTranscript(id){try{const rec=await getBlob(transcriptKey(id));if(rec?.lines?.length){const dict=knownNames(id);if(dict.length)rec.lines=rec.lines.map(l=>({...l,text:repairTranscriptText(l.text,dict)}))}return rec}catch{return null}}
function knownNames(id){
 const e=S.episodes[id];if(!e)return[];
 const showKey=(S.shows[e.show]?.title||'').toLowerCase();
 const found=new Map();
 const clean=w=>w.toLowerCase().replace(/[^a-z]/g,'');
 const addRun=raw=>{
  let words=raw.split(/[ \t]+/).map(w=>w.replace(/^[^A-Za-z]+|[^A-Za-z'’-]+$/g,'')).filter(Boolean);
  while(words.length&&MENTION_STOP.has(clean(words[0])))words.shift();
  while(words.length&&MENTION_STOP.has(clean(words[words.length-1])))words.pop();
  if(words.length<2)return;
  const variants=words.length>2?[words.slice(0,3),words.slice(-2)]:[words];
  for(const v of variants){
   const name=v.join(' '),key=v.map(clean).join(' ');
   if(!key||key===showKey||MENTION_PHRASES.has(name.toLowerCase()))continue;
   if(!found.has(key))found.set(key,{name,key});
  }
 };
 for(const text of [e.title||'',String(e.notes||'').replace(/<[^>]+>/g,' ').slice(0,20000)])
  for(const m of text.matchAll(/\b[A-Z][A-Za-z'’.-]*(?:[ \t]+[A-Z][A-Za-z'’.-]*)+/g)){
   // Same sentence-boundary split as extractMentions: "Decker. She" must not
   // become a dictionary entry.
   let cur=[];
   for(const w of m[0].split(/[ \t]+/)){cur.push(w);if(endsSentenceWord(w)){addRun(cur.join(' '));cur=[]}}
   if(cur.length)addRun(cur.join(' '));
  }
 return [...found.values()].slice(0,40);
}
function repairTranscriptText(text,dict){
 if(!dict?.length||!text)return text;
 const clean=w=>w.toLowerCase().replace(/[^a-z]/g,'');
 return text.replace(/\b[A-Z][A-Za-z'’.-]*(?:[ \t]+[A-Z][A-Za-z'’.-]*)+/g,run=>{
  const trail=run.match(/[.,;:!?]+$/)?.[0]||'';
  const words=(trail?run.slice(0,-trail.length):run).split(/[ \t]+/);
  const runKey=words.map(clean).join(' ');
  if(dict.some(c=>c.key===runKey))return run;
  for(const cand of dict){
   const cw=cand.key.split(' ');
   if(titleNameMatch(words.map(clean),cw))return cand.name+trail;
  }
  return run;
 });
}
function parseTranscript(raw){try{const j=JSON.parse(raw);const arr=Array.isArray(j)?j:j.segments||j.chunks||[];return arr.map(x=>({t:Number(x.startTime??x.start??x.timestamp?.[0])||0,text:String(x.body||x.text||'')})).filter(x=>x.text)}catch{return raw.replace(/\r/g,'').replace(/^WEBVTT[^\n]*\n/,'').split(/\n\s*\n/).filter(x=>x.trim()).map(x=>{const lines=x.split('\n'),i=lines.findIndex(l=>l.includes('-->'));return i<0?{t:null,text:x.trim()}:{t:seconds(lines[i].split('-->')[0].trim().replace(',','.')),text:lines.slice(i+1).join(' ').replace(/<[^>]*>/g,'')}}).filter(x=>x.text)}}
function transcriptStatus(id,msg){if(transcriptView===id&&$('txStatus'))$('txStatus').textContent=msg;if(S.current===id&&transcriptJob?.id===id){adAnalysisStatus=msg;adStatus()}}
// Transcript clips: pick a start and end line, preview the span, and share
// the actual audio — cut on-device from the downloaded episode file and
// encoded as 16-bit PCM WAV (about 2 MB per minute of speech).
function encodeWav(samples,rate){
 const n=samples.length,buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
 const wstr=(o,txt)=>{for(let i=0;i<txt.length;i++)v.setUint8(o+i,txt.charCodeAt(i))};
 wstr(0,'RIFF');v.setUint32(4,36+n*2,true);wstr(8,'WAVE');wstr(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);wstr(36,'data');v.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){const x=Math.max(-1,Math.min(1,samples[i]));v.setInt16(44+i*2,x<0?x*32768:x*32767,true)}
 return new Blob([buf],{type:'audio/wav'});
}
function lineEndTime(lines,t){
 const ts=(lines||[]).filter(l=>Number.isFinite(l.t)).map(l=>l.t).sort((a,b)=>a-b);
 for(const x of ts)if(x>t+0.001)return x;
 return t+10;
}
function clipRange(lines,aLine,bLine){
 if(!Number.isFinite(aLine)||!Number.isFinite(bLine))return null;
 const start=Math.min(aLine,bLine);let end=lineEndTime(lines,Math.max(aLine,bLine));
 if(end-start>300)end=start+300;
 return {start,end,dur:end-start};
}
let clipMode=false,clipSel=null,clipPreviewEnd=null,txRecordLines=[];
function redrawTx(){drawTranscript(transcriptView,{lines:txRecordLines})}
function transcriptLineTap(t){if(clipMode)clipTap(t);else playTranscriptTime(t)}
function clipTap(t){
 if(!clipSel||clipSel.id!==transcriptView)clipSel={id:transcriptView,a:t,b:t};
 else if(t<clipSel.a)clipSel.a=t;
 else clipSel.b=t;
 renderClipBar();redrawTx();
}
function toggleClipMode(){
 clipMode=!clipMode;
 if(!clipMode){clipSel=null;clipPreviewEnd=null}
 const q=$('txSearch');if(clipMode&&q&&q.value)q.value='';
 const b=$('txClipBtn');if(b)b.textContent=clipMode?'\u2702 Clip mode: on':'\u2702 Make a clip';
 renderClipBar();refreshTranscriptView();
}
function renderClipBar(){
 const bar=$('txClipBar');if(!bar)return;
 if(!clipMode){bar.hidden=true;bar.innerHTML='';return}
 bar.hidden=false;const id=transcriptView;
 if(!clipSel||clipSel.id!==id){bar.innerHTML='<p class="muted">Tap a line for the start of the clip, then another line for the end.</p>';return}
 const r=clipRange(txRecordLines,clipSel.a,clipSel.b);if(!r)return;
 const downloaded=!!S.downloads[id];
 bar.innerHTML='<p><strong>Clip '+fmt(r.start)+' \u2013 '+fmt(r.end)+'</strong> <span class="muted">('+Math.round(r.dur)+'s)</span></p><div class="toolbar"><button onclick="previewClip()">\u25b6 Preview</button>'+(downloaded?'<button class="primary" onclick="shareClip()">Share clip</button>':'<button class="primary" onclick="closeModal();downloadEpisode(\''+id+'\')">Download episode to clip</button>')+'<button onclick="clipSel=null;renderClipBar();redrawTx()">Clear</button></div>'+(downloaded?'':'<p class="muted">Audio clips are cut from the downloaded episode file, so this episode needs to be on the phone first.</p>');
}
function previewClip(){
 const r=clipSel&&clipSel.id===transcriptView?clipRange(txRecordLines,clipSel.a,clipSel.b):null;if(!r)return;
 clipPreviewEnd=r.end;
 if(transcriptView===S.current&&audio.src){audio.currentTime=r.start;audio.play().catch(()=>{})}
 else playEpisode(transcriptView,r.start);
}
async function shareClip(){
 const id=transcriptView;const r=clipSel&&clipSel.id===id?clipRange(txRecordLines,clipSel.a,clipSel.b):null;if(!r)return;
 let ctx;
 try{
  toast('Preparing clip\u2026');
  const blob=await getBlob(id);if(!blob?.size){toast('Download the episode first \u2014 the clip is cut from the local file.');return}
  const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC({sampleRate:16000});
  const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
  const rate=decoded.sampleRate,n=Math.max(0,Math.floor((r.end-r.start)*rate)),samples=new Float32Array(n);
  const chs=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  const off=Math.floor(r.start*rate);
  for(let i=0;i<n;i++){const pos=off+i;let v=0;for(const ch of chs)v+=ch[Math.min(pos,ch.length-1)]/chs.length;samples[i]=v}
  const wav=encodeWav(samples,rate);
  const fname=((S.episodes[id]?.title||'PodFlow clip').replace(/[^\w\- ]+/g,'').trim().slice(0,60)||'PodFlow clip')+' clip '+Math.round(r.start)+'s-'+Math.round(r.end)+'s.wav';
  const file=typeof File!=='undefined'?new File([wav],fname,{type:'audio/wav'}):null;
  if(file&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:fname});toast('Clip shared')}
  else{const u=URL.createObjectURL(wav);const a=document.createElement('a');a.href=u;a.download=fname;a.click();setTimeout(()=>URL.revokeObjectURL(u),4000);toast('Clip downloaded')}
 }catch(err){if(err?.name!=='AbortError')toast('Could not make the clip: '+(err.message||err))}
 finally{if(ctx)try{await ctx.close()}catch{}}
}
function followTranscript(){const box=$('txLines');if(!box||!$('modal').open||$('modal').dataset.kind!=='transcript')return;const current=transcriptView===S.current;$('txPlay').textContent=current&&!audio.paused?'Ⅱ':'▶';$('txPlay').setAttribute('aria-label',current&&!audio.paused?'Pause':'Play');$('txClock').textContent=fmt(current?audio.currentTime:0);$('txSeek').max=current&&Number.isFinite(audio.duration)?audio.duration:S.episodes[transcriptView]?.length||100;$('txSeek').value=current?audio.currentTime:0;if(!current||!transcriptFollow||$('txSearch').value)return;if(audio.seeking)return;const time=audio.currentTime,rows=Array.from(box.querySelectorAll('[data-time]'));let active=null;for(const row of rows){if(Number(row.dataset.time)<=time)active=row;else break}if(active&&transcriptJob?.id===transcriptView&&time-Number(active.dataset.time)>18)active=null;if(active!==transcriptActive){transcriptActive?.classList.remove('tx-active');transcriptActive=active;if(active){active.classList.add('tx-active');const y=box.scrollTop+active.getBoundingClientRect().top-box.getBoundingClientRect().top-(box.clientHeight-active.offsetHeight)*.4;box.scrollTo({top:Math.max(0,y),behavior:Math.abs((followTranscript.lastTime??time)-time)>3?'auto':'smooth'})}}followTranscript.lastTime=time}
function drawTranscript(id,record){if(transcriptView!==id||!$('txLines'))return;txRecordLines=record?.lines||[];const cr=clipSel&&clipSel.id===id?clipRange(txRecordLines,clipSel.a,clipSel.b):null;const q=$('txSearch').value.toLowerCase(),box=$('txLines'),previous=box.scrollTop;box.innerHTML=(record?.lines||[]).filter(l=>l.text.toLowerCase().includes(q)).map(l=>l.t===null?'<p>'+esc(l.text)+'</p>':'<button class="chapter'+(cr&&Number(l.t)>=cr.start&&Number(l.t)<cr.end?' tx-clip':'')+'" data-time="'+Number(l.t)+'" onclick="transcriptLineTap('+Number(l.t)+')"><small>'+fmt(l.t)+'</small> '+esc(l.text)+'</button>').join('')||'<p class="muted">No matching transcript text.</p>';$('txExport').disabled=!record?.lines?.length;$('txGenerate').disabled=!!transcriptJob;$('txCancel').hidden=transcriptJob?.id!==id;transcriptActive=null;if(!transcriptFollow||q)box.scrollTop=previous;followTranscript()}
async function openTranscript(id=S.current){if(!S.episodes[id]){toast('Choose an episode first');return}transcriptView=id;transcriptFollow=true;modal(`<div class="tx-header"><div><span class="tx-kicker">LIVE TRANSCRIPT</span><h2>${esc(S.episodes[id].title)}</h2></div></div><div class="tx-bar"><button id="txFollow" aria-pressed="true" onclick="toggleTranscriptFollow()">✓ Follow playback</button><button onclick="toggleTranscriptTools()">⋯</button></div><div id="txClipBar" hidden></div><div id="txTools" hidden><div class="toolbar"><button id="txGenerate" onclick="generateTranscript(transcriptView)">Generate transcript</button><button id="txCancel" hidden onclick="cancelTranscript()">Cancel transcription</button><button id="txClipBtn" onclick="toggleClipMode()">✂ Make a clip</button><button id="txExport" disabled onclick="exportTranscript(transcriptView)">Export text</button></div><input id="txSearch" placeholder="Search transcript" oninput="refreshTranscriptView()"></div><p id="txStatus" role="status">Looking for transcript…</p><div class="transcript" id="txLines" aria-label="Episode transcript"></div><div class="tx-footer"><input id="txSeek" type="range" aria-label="Playback position" min="0" max="100" step="0.1" oninput="if(transcriptView===S.current&&audio.src)audio.currentTime=Number(this.value)"><div class="tx-controls"><button onclick="if(transcriptView===S.current)skip(-1)" aria-label="Skip backward">↶ ${S.settings.back}</button><button id="txPlay" class="primary" aria-label="Play" onclick="if(transcriptView===S.current)togglePlay();else playEpisode(transcriptView)">▶</button><button onclick="if(transcriptView===S.current)skip(1)" aria-label="Skip forward">${S.settings.forward} ↷</button><span id="txClock">0:00</span></div></div>`);$('modal').dataset.kind='transcript';clipMode=false;clipSel=null;clipPreviewEnd=null;let rec=await storedTranscript(id);if(transcriptView!==id||!$('txLines'))return;if(id===S.current&&playbackAudioKey&&rec?.audioKey!==playbackAudioKey)rec=null;if(!rec&&!(id===S.current&&playbackAudioKey)&&S.episodes[id].transcript&&navigator.onLine!==false){try{const lines=parseTranscript(await fetchText(S.episodes[id].transcript));if(lines.some(l=>l.t!==null&&Number.isFinite(l.t))&&new Set(lines.map(l=>l.t)).size>1){rec={lines,source:'Publisher',complete:true};await putBlob(transcriptKey(id),rec)}}catch{}}if(transcriptJob?.id===id)rec=transcriptJob.record||rec;drawTranscript(id,rec);transcriptStatus(id,transcriptJob?.id===id?'Transcription running…':rec?rec.source+(rec.complete?' transcript':' — partial transcript'):'Preparing automatic transcription…');if(!rec?.complete&&!transcriptJob&&transcriptView===id&&$('txLines')&&$('modal').open){if(navigator.onLine===false){transcriptStatus(id,rec?'Saved partial transcript — reconnect to generate more.':'No saved transcript. Reconnect to generate one.')}else generateTranscript(id,true,rec)}}
function toggleTranscriptFollow(){transcriptFollow=!transcriptFollow;$('txFollow').textContent=transcriptFollow?'✓ Follow playback':'Follow playback';$('txFollow').setAttribute('aria-pressed',String(transcriptFollow));transcriptActive?.classList.remove('tx-active');transcriptActive=null;followTranscript()}
function toggleTranscriptTools(){$('txTools').hidden=!$('txTools').hidden;if($('txTools').hidden&&$('txSearch').value){$('txSearch').value='';refreshTranscriptView()}}
async function refreshTranscriptView(){const id=transcriptView,rec=transcriptJob?.id===id?transcriptJob.record:await storedTranscript(id);drawTranscript(id,rec)}
function playTranscriptTime(t){const id=transcriptView;if(id===S.current&&audio.src){audio.currentTime=t;audio.play().catch(()=>{})}else playEpisode(id,t)}
async function exportTranscript(id){const rec=transcriptJob?.id===id?transcriptJob.record:await storedTranscript(id);if(rec?.lines?.length)downloadFile('podflow-transcript.txt',rec.lines.map(l=>(l.t===null?'':fmt(l.t)+' ')+l.text).join('\n'),'text/plain')}
function cancelTranscript(){const j=transcriptJob;if(j){j.cancelled=true;j.worker?.terminate();j.reject?.(Error('Cancelled'));transcriptStatus(j.id,'Cancelling…')}}
// Transcription runs in 30-second chunks, but completedChunks records
// coverage on the older 15-second grid: every other reader (ad detection,
// diagnostics, older transcripts) treats it that way. A 30 s chunk counts
// as covered only when BOTH of its 15 s halves are marked, so resuming a
// transcript started by an older version never skips an untranscribed half.
// Apple Speech (iOS 26, native app only): when the native engine is
// available, a downloaded episode is transcribed by the system's
// SpeechAnalyzer instead of the bundled Whisper engine — much faster,
// and the model lives in a system process, so it cannot crowd the app
// out of memory. Any failure returns null and the caller falls back to
// the Whisper chunk loop unchanged.
let appleSpeechDead=false;
async function transcribeWithApple(id,blob){
 const ns=window.PodFlowNativeSpeech;
 if(!ns||!blob||appleSpeechDead)return null;
 const avail=await ns.available().catch(()=>null);
 if(!avail?.available)return null;
 transcriptStatus(id,'Transcribing with Apple Speech…');
 let url=null;
 try{
  url=await ns.writeFile(blob);
  const res=await ns.transcribe(url,sec=>{transcriptStatus(id,'Transcribing with Apple Speech… '+fmt(sec))});
  const lines=(res?.lines||[]).filter(l=>Number.isFinite(l?.t)&&l.text).map(l=>({t:Number(l.t),end:Number.isFinite(l.end)?Number(l.end):null,text:String(l.text)}));
  if(!lines.length){appleSpeechDead=true;return null}
  return {duration:Number(res.duration)||(lines.at(-1).end||lines.at(-1).t),lines};
 }catch{appleSpeechDead=true;transcriptStatus(id,'Apple Speech could not transcribe this episode — using the built-in engine.');return null}
 finally{if(url)ns.removeFile(url)}
}
function genChunkCovered(record,t,size,duration){
 const done=record.completedChunks||[];
 if(!done.includes(t))return false;
 return t+size/2>=duration||done.includes(t+size/2);
}
async function generateTranscript(id,automatic=false,existing=null){if(transcriptJob){transcriptStatus(id,'Another transcription is running.');return}const e=S.episodes[id];if(!e)return;if(automatic&&S.current===id&&audio.src&&!audio.paused){adScanPending=true;transcriptStatus(id,'Analysis waits for a pause in playback, so listening is never interrupted.');return}if(!automatic&&!confirm('Generate an English AI transcript on this device? The speech model is built into the app. Keep PodFlow open; long episodes may exceed phone memory.'))return;
const job={id,cancelled:false,record:existing?.source==='AI-generated'?existing:{source:'AI-generated',complete:false,lines:[],completedChunks:[]}};job.record.completedChunks??=[];transcriptJob=job;adStatus();drawTranscript(id,job.record);let ctx;
try{transcriptStatus(id,'Reading episode audio…');let blob=await getBlob(id);const sourceKey=blob&&S.downloads[id]?String(S.downloads[id].date)+':'+blob.size:null;if(job.record.audioKey!==sourceKey){job.record.lines=[];job.record.completedChunks=[];job.record.complete=false;delete job.record.repairAttempts;delete job.record.repairSuccess;delete job.record.repairRetryCounts;delete job.record.boundaryRepairAttempted;delete job.record.semantic}job.record.audioKey=sourceKey;const nameDict=knownNames(id);if(!blob){if(!e.url)throw Error('No audio available');const res=await fetch(e.url,{credentials:'omit'});if(!res.ok)throw Error('Audio unavailable');blob=await res.blob()}let appleDone=false;
try{const ar=await transcribeWithApple(id,blob);if(ar){job.record.duration=ar.duration;job.record.lines=ar.lines.map(l=>({...l,text:repairTranscriptText(l.text,nameDict)}));job.record.completedChunks=[];for(let t=0;t<ar.duration;t+=15)job.record.completedChunks.push(t);delete job.record.repairAttempts;delete job.record.repairSuccess;delete job.record.repairRetryCounts;delete job.record.boundaryRepairAttempted;delete job.record.semantic;appleDone=true;await putBlob(transcriptKey(id),job.record);transcriptStatus(id,'Transcribed with Apple Speech.')}}catch{}
if(!appleDone){if(job.cancelled)throw Error('Cancelled');const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Audio decoding is unsupported');ctx=new AC({sampleRate:16000});const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());blob=null;if(S.settings.adSkip&&S.current===id&&sourceKey===playbackAudioKey)await loadUniversalProfile(id,job.record,decoded);if(S.settings.silenceTrim){const quiet=scanSilence(decoded);await putBlob('silence:'+id,{audioKey:sourceKey,ranges:quiet});if(S.current===id&&sourceKey&&sourceKey===playbackAudioKey){silenceEpisode=id;silenceRanges=quiet;drawSmartTimeline()}}const rate=decoded.sampleRate;const duration=decoded.duration;job.record.duration=duration;const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));job.worker=new Worker('./transcribe-worker.js?v=16',{type:'module'});
const checkedClosings=new Set();
const chunkSize=30;let pending=Array.from({length:Math.ceil(duration/chunkSize)},(_,i)=>i*chunkSize).filter(t=>!genChunkCovered(job.record,t,chunkSize,duration));if(!job.record.completedChunks.length)job.record.lines=[];while(pending.length){if(job.cancelled)throw Error('Cancelled');while(!job.cancelled&&S.current===id&&audio.src&&!audio.paused){transcriptStatus(id,'Analysis paused while you listen — it resumes when playback pauses.');await new Promise(r=>setTimeout(r,2000))}if(job.cancelled)throw Error('Cancelled');const playhead=S.current===id?audio.currentTime:0;const target=Math.floor(playhead/chunkSize)*chunkSize;let index=pending.indexOf(target);if(index<0){index=pending.findIndex(t=>t>=target);if(index<0)index=0}if(adPreflight===id){index=0}else if(S.settings.adSkip&&S.current===id){const ahead=pending.findIndex(t=>t>=Math.max(0,target-30));if(ahead>=0)index=ahead}const start=pending.splice(index,1)[0];const end=Math.min(duration,start+chunkSize+3);const samples=new Float32Array(Math.ceil((end-start)*16000));for(let i=0;i<samples.length;i++){const pos=Math.min(decoded.length-1,Math.floor((start+i/16000)*rate));let v=0;for(const ch of channels)v+=ch[pos];samples[i]=v/channels.length}transcriptStatus(id,'Transcribing '+fmt(start)+' of '+fmt(duration)+'…');const lines=await new Promise((resolve,reject)=>{job.reject=reject;job.worker.onmessage=({data})=>{if(data.status)transcriptStatus(id,data.status);else if(data.error)reject(Error(data.error));else resolve(data.lines)};job.worker.onerror=()=>reject(Error('Speech model could not start'));job.worker.postMessage({samples,offset:start},[samples.buffer])});job.record.lines.push(...lines.filter(l=>l.text&&(start+chunkSize>=duration||l.t<start+chunkSize)).map(l=>({...l,text:repairTranscriptText(l.text,nameDict)})));job.record.lines.sort((a,b)=>a.t-b.t);job.record.completedChunks.push(start);const halfMark=start+chunkSize/2;if(halfMark<duration&&!job.record.completedChunks.includes(halfMark))job.record.completedChunks.push(halfMark);await putBlob(transcriptKey(id),job.record);if(S.settings.adSkip&&S.current===id){
 setAdRecord(id,job.record);
 // Revisit a damaged closing that is already on disk when resuming, too.
 if(sourceKey&&sourceKey===playbackAudioKey){
  const suspect=job.record.lines.find(l=>!checkedClosings.has(Math.floor(l.t/15)*15)&&
   suspiciousTranscriptDuration(l)&&adRanges.some(r=>Math.abs(r.end-l.t)<=2.5));
  if(suspect){
   const chunk=Math.floor(suspect.t/15)*15,limit=Math.min(chunk+15,duration);
   checkedClosings.add(chunk);
   let repaired=[];
   try{repaired=await transcribeRepairChunk(job,id,sourceKey,decoded,channels,chunk,limit,7.5)}
   catch(error){if(job.cancelled)throw error}
   if(repaired.length&&S.current===id&&sourceKey===playbackAudioKey){
    job.record.lines=job.record.lines.filter(l=>l.t<chunk||l.t>=limit).concat(repaired).sort((a,b)=>a.t-b.t);
    job.record.repairSuccess??=[];
    if(!job.record.repairSuccess.includes(chunk))job.record.repairSuccess.push(chunk);
    await putBlob(transcriptKey(id),job.record);
    setAdRecord(id,job.record);
   }
  }
 }
}
drawTranscript(id,job.record)}
}job.record.complete=true;invalidateMentions(id);await putBlob(transcriptKey(id),job.record);if(S.settings.adSkip)setAdRecord(id,job.record);checkOffline();transcriptStatus(id,'AI transcript complete. Review for accuracy.');toast('Transcript ready');
}catch(err){if(S.current===id){adAnalysisStatus=job.cancelled?'Analysis cancelled':'Analysis failed: '+(err.message||err);adStatus()}transcriptStatus(id,job.cancelled?'Cancelled. Completed portions are saved.':'Transcription failed: '+(err.message||err)+'. Try a downloaded episode or a computer.');toast(job.cancelled?'Transcription cancelled':'Transcription could not finish')}finally{job.worker?.terminate();if(ctx)try{await ctx.close()}catch{}transcriptJob=null;if(job.record.complete&&S.current===id&&S.settings.adSkip)analyzeCompletedRecord(id,job.record);if(adPreflight===id)adPreflight=null;drawTranscript(id,job.record);adStatus();if(adScanPending){adScanPending=false;if(S.settings.adSkip)autoPrepareAds(S.current)}prepQueue()}}

function playbackBusy(id){return S.current===id&&!!audio.src&&!audio.paused}
let boostPending=false,boostMeasuring=false,currentBoostDb=0;
function voiceBoostOn(){return S.settings.voiceBoost!==false}
async function storedBoost(id,keyCheck=true){try{const b=await getBlob('boost:'+id);if(!b)return null;return!keyCheck||b.audioKey===playbackAudioKey?b:null}catch{return null}}
function applyBoostDb(db){currentBoostDb=Number.isFinite(db)?db:0;const target=voiceBoostOn()?currentBoostDb:0;if(audio.nativeBoost)audio.nativeBoost(target);else if('volume' in audio)audio.volume=target<0?Math.pow(10,target/20):1}
async function prepareVoiceBoost(id){
 if(!id||S.current!==id)return;
 applyBoostDb(0);
 if(!voiceBoostOn()||!window.PodFlowUniversal?.loudness||!playbackAudioKey)return;
 const saved=await storedBoost(id);
 if(S.current!==id)return;
 if(saved){applyBoostDb(saved.db);boostPending=false;return}
 if(playbackBusy(id)){boostPending=true;return}
 if(boostMeasuring)return;boostMeasuring=true;
 try{
  await loadUniversalProfile(id,adRecord);
  if(S.current!==id||!playbackAudioKey)return;
  const L=window.PodFlowUniversal.loudness(universalProfile);
  if(L){await putBlob('boost:'+id,{audioKey:playbackAudioKey,db:L.gainDb,speechDb:L.speechDb,peakDb:L.peakDb});applyBoostDb(L.gainDb);boostPending=false}
 }catch{/* Voice Boost measurement is best-effort; playback is unaffected. */}
 finally{boostMeasuring=false}
}
// Smart rewind: after a real break, back up a few seconds so the last
// sentence replays and the listener re-orients. Longer break, bigger rewind.
function smartRewindSeconds(pauseSec){
 if(!Number.isFinite(pauseSec)||pauseSec<60)return 0;
 if(pauseSec<600)return 5;
 if(pauseSec<3600)return 10;
 if(pauseSec<21600)return 15;
 return 30;
}
let pauseStamp=null;
audio.addEventListener('pause',()=>{if(S.current&&audio.src&&!audio.ended&&Number.isFinite(audio.currentTime)&&(!Number.isFinite(audio.duration)||audio.currentTime<audio.duration))pauseStamp={id:S.current,at:Date.now(),pos:audio.currentTime}});
audio.addEventListener('play',()=>{const stamp=pauseStamp;pauseStamp=null;if(!stamp||S.settings.smartRewind===false||stamp.id!==S.current||!audio.src)return;if(Math.abs((audio.currentTime||0)-stamp.pos)>2)return;const back=smartRewindSeconds((Date.now()-stamp.at)/1000);if(back<=0)return;const dest=Math.max(0,audio.currentTime-back);if(dest<audio.currentTime){audio.currentTime=dest;toast('Rewound '+back+'s to catch you up')}});
audio.addEventListener('timeupdate',()=>{if(clipPreviewEnd!=null&&audio.currentTime>=clipPreviewEnd){clipPreviewEnd=null;audio.pause()}});
audio.addEventListener('seeking',()=>{clipPreviewEnd=null});
function resumeDeferredScan(){if(adScanPending&&S.settings.adSkip&&S.current&&audio.paused){adScanPending=false;autoPrepareAds(S.current)}}
let detailMentions=[];
function mentionInitials(name){return String(name).split(/\s+/).map(w=>w[0]||'').slice(0,2).join('').toUpperCase()}
function openDetailMention(i){
 const r=detailMentions[i];if(!r)return;
 const gUrl='https://www.google.com/search?tbm=isch&q='+encodeURIComponent(r.name);
 if(!r.images.length){window.open(gUrl,'_blank');return}
 modal(`<h2>${esc(r.name)}</h2><div class="mention-grid">${r.images.map(im=>`<a href="${esc(im.link||im.full)}" target="_blank" rel="noopener"><img src="${esc(im.src)}" alt="${esc(im.title||r.name)}" loading="lazy"></a>`).join('')}</div><p><a href="${gUrl}" target="_blank" rel="noopener">See photos on Google Images \u2197</a></p><button onclick="closeModal()">Close</button>`);
}
async function renderMentionList(id){
 const host=$('mentionList');if(!host)return;
 host.innerHTML='<h3>Mentioned in this episode</h3><p class="muted">Loading\u2026</p>';
 let items=null;const resolvedMap=mentionState.id===id?mentionState.resolved:null;
 if(resolvedMap&&mentionState.items.length)items=mentionState.items;
 else{
  let lines=null;try{const rec=await storedTranscript(id);if(rec?.lines?.length)lines=rec.lines}catch{}
  if(detailId!==id)return;
  if(!lines){host.innerHTML='<h3>Mentioned in this episode</h3><p class="muted">Needs a transcript \u2014 generate one in the Transcript section below and this list will fill in.</p>';return}
  items=anchoredMentions(lines,id);
  items=await resolveAssociations(items,id).catch(()=>items);
  if(detailId!==id)return;
 }
 const first=items.slice(0,40);
 const kinds=await Promise.all(first.map(it=>mentionKind(it.name).catch(()=> 'other')));
 if(detailId!==id)return;
 const picked=first.filter((it,i)=>mentionGateOk(kinds[i],it.name));
 const rows=[];
 for(let b=0;b<picked.length&&rows.length<30;b+=6){
  const batch=picked.slice(b,b+6);
  const datas=await Promise.all(batch.map(async it=>{
   const d=resolvedMap?.get(it.key);
   if(d&&!d.rejected)return d;
   try{return it.photos?.length?{images:it.photos}:await lookupMentionPhotos(it.name,await mentionKind(it.name),it.assoc?it.assoc.split(' ').pop():'',it.rawName||'')}catch{return null}
  }));
  if(detailId!==id)return;
  batch.forEach((it,i)=>{if(rows.length<30)rows.push({name:it.name,times:it.times,images:datas[i]?.images||[]})});
 }
 detailMentions=rows;
 if(detailId!==id||!$('mentionList'))return;
 host.innerHTML=rows.length?'<h3>Mentioned in this episode</h3><div class="section">'+rows.map((r,i)=>`<div class="mention-row"><button class="mention-thumb" onclick="openDetailMention(${i})" aria-label="Photos of ${esc(r.name)}"><span>${esc(mentionInitials(r.name))}</span>${r.images.length?`<img src="${esc(r.images[0].src)}" alt="" loading="lazy" onerror="this.remove()">`:''}</button><div class="mention-meta"><button class="mention-name" onclick="openDetailMention(${i})">${esc(r.name)}</button><span class="muted"><button class="mention-seek" onclick="jump(${r.times[0]})">\u25b6 ${fmt(r.times[0])}</button> \u00b7 mentioned ${r.times.length}\u00d7</span></div></div>`).join('')+'</div>':'<h3>Mentioned in this episode</h3><p class="muted">No people or places were mentioned by name.</p>';
}
let detailId=null;function jump(t){if(detailId&&detailId!==S.current)playEpisode(detailId,t);else if(audio.src)audio.currentTime=t}
async function openDetails(id=S.current){let e=S.episodes[id];if(!e){toast('Choose an episode first');return}detailId=id;modal(`<h2>${esc(e.title)}</h2><p id="boostLine" class="muted"></p><div id="aiSummary"></div><div id="mentionList"></div><div class="section">${sanitizedHTML(e.notes)||'<p class="muted">No show notes.</p>'}</div><h3>Chapters</h3><div id="chapters" class="section">${e.chapters?'Loading…':'No creator-provided JSON chapters.'}</div><h3>Transcript</h3><button onclick="openTranscript('${id}')">Open / Generate transcript</button><input placeholder="Search transcript" style="width:100%;margin:10px 0" oninput="document.querySelectorAll('#transcript > *').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(this.value.toLowerCase()))"><div id="transcript" class="transcript">${e.transcript?'Loading…':'No creator-provided transcript.'}</div>`);if(e.chapters)try{let j=JSON.parse(await fetchText(e.chapters));if(detailId===id&&$('chapters'))$('chapters').innerHTML=(j.chapters||[]).map(c=>`<button class="chapter" onclick="jump(${Number(c.startTime)||0})">${fmt(c.startTime)} • ${esc(c.title||'Chapter')}</button>`).join('')}catch{if($('chapters'))$('chapters').textContent='Chapters unavailable (network or CORS).'}renderMentionList(id);storedBoost(id,false).then(b=>{const el=$('boostLine');if(el&&b&&voiceBoostOn())el.textContent='Voice Boost '+(b.db>0?'+':'')+Number(b.db).toFixed(1)+' dB for this recording (speech '+Number(b.speechDb).toFixed(1)+' dB, peak '+Number(b.peakDb).toFixed(1)+' dB)'});
(async()=>{try{const rec=await storedTranscript(id);if(detailId!==id||!rec?.lines?.length)return;let ins=rec.aiInsights;if(!ins||ins.key!==(rec.audioKey||'')){ins=buildEpisodeInsights(rec,id===S.current?adRanges:[]);if(ins){rec.aiInsights=ins;try{await putBlob(transcriptKey(id),rec)}catch{}}}if(!ins||detailId!==id)return;const sum=$('aiSummary');if(sum)sum.innerHTML='<h3>✦ Episode summary</h3><div class="section">'+ins.bullets.map(b=>'<p>• '+esc(b)+'</p>').join('')+'</div>';if(!e.chapters){const ch=$('chapters');if(ch)ch.innerHTML=ins.chapters.map(c=>'<button class="chapter" onclick="jump('+c.t+')">'+fmt(c.t)+' • '+esc(c.title)+'</button>').join('')+'<p class="muted">Auto-generated from the transcript.</p>'}}catch{}})();if(e.transcript)try{let t=await fetchText(e.transcript);if(detailId!==id||!$('transcript'))return;let lines;try{let j=JSON.parse(t);lines=(j.segments||[]).map(x=>({t:Number(x.startTime??x.start)||0,text:x.body||x.text||''}))}catch{lines=t.replace(/\r/g,'').split(/\n\s*\n/).filter(Boolean).map(x=>{let m=x.match(/((?:\d+:)?\d+:\d+)[.,]\d+\s*-->/);return {t:m?seconds(m[1]):null,text:m?x.split('\n').filter(l=>!l.includes('-->')&&!/^\d+$/.test(l)).join(' '):x}})}$('transcript').innerHTML=lines.map(l=>l.t===null?`<p>${esc(l.text)}</p>`:`<button onclick="jump(${l.t})">${fmt(l.t)} • ${esc(l.text)}</button>`).join('')}catch{if($('transcript'))$('transcript').textContent='Transcript unavailable (network or CORS).'}}
let dbPromise;function db(){if(dbPromise)return dbPromise;dbPromise=new Promise((resolve,reject)=>{let r=indexedDB.open('podflow-audio',1);r.onupgradeneeded=()=>r.result.createObjectStore('audio');r.onsuccess=()=>{let conn=r.result;conn.onversionchange=()=>{try{conn.close()}catch{};dbPromise=null};conn.onclose=()=>{dbPromise=null};resolve(conn)};r.onerror=()=>{dbPromise=null;reject(r.error)}});return dbPromise}
async function dbOp(mode,fn){for(let attempt=0;;attempt++){let d=await db();try{return await new Promise((resolve,reject)=>{let tx=d.transaction('audio',mode),r=fn(tx.objectStore('audio'));tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}catch(e){let closed=e?.name==='InvalidStateError'||/closing|closed/i.test(e?.message||'');if(!closed||attempt>=1)throw e;dbPromise=null}}}const getBlob=id=>dbOp('readonly',s=>s.get(id));const putBlob=(id,b)=>dbOp('readwrite',s=>s.put(b,id));const delBlob=id=>dbOp('readwrite',s=>s.delete(id));let downloading=new Set(),downloadProgress={};
const downloadJobs=new Map(),downloadErrors=new Map();
function downloadEpisode(id,quiet=false){
 if(downloadJobs.has(id))return downloadJobs.get(id);
 const task=(async()=>{try{
 const existing=await getBlob(id);
 if(existing instanceof Blob&&existing.size){if(!S.downloads[id]){S.downloads[id]={date:Date.now(),size:existing.size};save()}downloadErrors.delete(id);return existing}
 if(S.downloads[id]){delete S.downloads[id];save()}
 const blob=await performDownload(id,quiet);downloadErrors.delete(id);return blob;
 }catch(e){const reason=e?.message||'Unknown download error';downloadErrors.set(id,reason);if(!quiet)toast('Download failed: '+reason);return null}
 })();downloadJobs.set(id,task);task.finally(()=>{if(downloadJobs.get(id)===task)downloadJobs.delete(id)});task.then(()=>prepQueue());return task
}

let audioDownloadTransport='Not used';
function nativeDownloadAvailable(){const c=window.Capacitor;return !!(c?.isNativePlatform?.()&&c.Plugins?.FileTransfer&&c.Plugins?.Filesystem)}
async function nativeEpisodeBlob(url,id){
 const c=window.Capacitor,fs=c.Plugins.Filesystem,transfer=c.Plugins.FileTransfer;
 const path='podflow-download-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.mp3';
 let listener;try{
 const dest=await fs.getUri({path,directory:'CACHE'});
 try{listener=await transfer.addListener('progress',p=>{if(p.url===url&&p.contentLength>0){downloadProgress[id]=Math.min(99,Math.floor(p.bytes/p.contentLength*100))+'%';if(S.current===id)adStatus()}})}catch{}
 await transfer.downloadFile({url,path:dest.uri,progress:true,connectTimeout:30000,readTimeout:120000});
 const stat=await fs.stat({path,directory:'CACHE'});if(!stat.size)throw Error('Native download returned empty audio');
 const res=await fetch(c.convertFileSrc(dest.uri));if(!res.ok)throw Error('Native recording could not be read');
 const blob=await res.blob();if(blob.size!==stat.size)throw Error('Native recording size mismatch');
 const head=new Uint8Array(await blob.slice(0,512).arrayBuffer());const prefix=new TextDecoder().decode(head).trimStart().toLowerCase();
 if(prefix.startsWith('<')||prefix.startsWith('{')||prefix.startsWith('['))throw Error('Host returned a document instead of audio');
 return new Blob([blob],{type:'audio/mpeg'});
 }finally{try{await listener?.remove()}catch{}try{await fs.deleteFile({path,directory:'CACHE'})}catch{}}
}

async function performDownload(id,quiet=false){
let e=S.episodes[id];if(!e?.url)throw Error('No downloadable audio URL');if(navigator.onLine===false)throw Error('Device is offline');
downloading.add(id);downloadProgress[id]='…';render();if(!quiet)toast('Downloading episode. Keep PodFlow open.');
try{
if(navigator.storage?.persist)try{await navigator.storage.persist()}catch{}
let b;try{audioDownloadTransport='Browser fetch';let r=await fetch(e.url,{credentials:'omit',cache:'no-store'});if(!r.ok||r.status===206)throw Error('Audio host returned HTTP '+r.status+(r.status===206?' (partial recording)':''));
let type=r.headers.get('content-type')||'application/octet-stream';if(/text\/html|application\/json|text\/xml/i.test(type))throw Error('Not an audio file');
if(r.body?.getReader){let reader=r.body.getReader(),chunks=[],received=0,total=Number(r.headers.get('content-length'))||0,last=0;while(true){let {done,value}=await reader.read();if(done)break;chunks.push(value);received+=value.byteLength;if(Date.now()-last>500){downloadProgress[id]=total?Math.min(99,Math.floor(received/total*100))+'%':(received/1048576).toFixed(1)+' MB';last=Date.now();if(!quiet)toast('Downloading '+downloadProgress[id]);render()}}b=new Blob(chunks,{type})}else b=await r.blob();
}catch(webError){if(!nativeDownloadAvailable())throw Error((webError.message||'Browser download failed')+'; native download '+(window.Capacitor?.isNativePlatform?.()?'plugin unavailable':'requires iPhone app'));audioDownloadTransport='Native file transfer';if(S.current===id){adAnalysisStatus='Browser download blocked · trying native download…';adStatus()}try{b=await nativeEpisodeBlob(e.url,id)}catch(nativeError){throw Error('Native transfer failed: '+(nativeError.message||String(nativeError)))}}
if(!b.size)throw Error('Empty audio');await putBlob(id,b);const verified=await getBlob(id);if(!(verified instanceof Blob)||verified.size!==b.size)throw Error('Saved audio could not be verified');S.downloads[id]={date:Date.now(),size:b.size};save();warmArtwork();await retention(e.show);if(!quiet)toast(S.downloads[id]?'Download complete — ready for offline listening':'Download removed by show retention settings');
return verified;}catch(e){throw Error(e?.name==='QuotaExceededError'?'Device storage is full':e?.message||'Audio download failed')}finally{downloading.delete(id);delete downloadProgress[id];render()}}
async function removeDownload(id){if(!S.episodes[id]?.url){toast('Local files cannot be removed through this action.');return}if(id===S.current){toast('Choose another episode before removing this download.');return}try{await delBlob(id);delete S.downloads[id];save();render()}catch{toast('Could not remove download')}}async function retention(show){let n=S.shows[show]?.settings?.keep;if(!n)return;let es=Object.values(S.episodes).filter(e=>e.show===show&&S.downloads[e.id]).sort((a,b)=>b.date-a.date);for(let e of es.slice(n))if(e.id!==S.current)await removeDownload(e.id)}async function cleanup(){if(!S.settings.cleanup)return;for(let id of Object.keys(S.downloads))if(id!==S.current&&S.played[id]&&Date.now()-S.played[id]>86400000)await removeDownload(id)}function prefetch(){if(S.settings.autoDownload&&navigator.connection?.type==='wifi'&&S.queue.length)downloadEpisode(S.queue[0],true)}setInterval(cleanup,60000);
function pick(accept,cb){let f=$('file');f.accept=accept;f.value='';f.onchange=()=>{if(f.files[0])cb(f.files[0])};f.click()}function localAudio(){pick('audio/*,.mp3,.m4a,.wav,.ogg',async f=>{let id=idFor(f.name+'|'+f.size+'|'+f.lastModified);try{await putBlob(id,f);S.episodes[id]={id,title:f.name,show:'local',date:Date.now(),length:0,notes:''};S.downloads[id]={date:Date.now(),size:f.size};save();render();playEpisode(id)}catch{toast('Local file storage failed')}})}function directAudio(){modal('<h2>Add audio URL</h2><form class="settings section" onsubmit="event.preventDefault();addDirect(this)"><input name="title" placeholder="Episode title" required><input name="url" type="url" placeholder="https://…/episode.mp3" required><button class="primary">Add episode</button></form>')}function addDirect(f){let url=safeURL(f.url.value);if(!url)return;let id=idFor(url);S.episodes[id]={id,title:f.title.value,url,show:'local',date:Date.now(),length:0,notes:''};save();closeModal();render();playEpisode(id)}function downloadFile(name,text,type){let u=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}function exportOPML(){downloadFile('podflow.opml','<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><head><title>PodFlow subscriptions</title></head><body>'+Object.values(S.shows).filter(s=>s.feed).map(s=>`<outline type="rss" text="${esc(s.title)}" title="${esc(s.title)}" xmlUrl="${esc(s.feed)}"/>`).join('')+'</body></opml>','text/xml')}function importOPML(){pick('.opml,.xml',async f=>{let x=new DOMParser().parseFromString(await f.text(),'application/xml'),urls=Array.from(x.querySelectorAll('outline[xmlUrl]')).map(n=>n.getAttribute('xmlUrl'));if(!urls.length){toast('No RSS subscriptions found');return}for(let url of urls)await subscribe(url);toast('OPML import completed. Check library for successful feeds.')})}function backup(){downloadFile('podflow-backup.json',JSON.stringify({...S,downloads:{}}),'application/json')}function restore(){pick('.json',async f=>{try{let j=JSON.parse(await f.text());if(!j.shows||!j.episodes||!Array.isArray(j.queue))throw Error();if(!confirm('Replace your library and playback history with this backup?'))return;audio.pause();audio.removeAttribute('src');audio.load();S={...structuredClone(defaults),...j,settings:{...defaults.settings,...j.settings},downloads:{}};save();location.reload()}catch{toast('Invalid backup')}})}
let pullStart=null,pullDistance=0,pullRunning=false;
const pullIndicator=$('pullIndicator');
function pullAllowed(){return !pullRunning&&!busy&&!$('modal').open&&!document.body.classList.contains('now-expanded')&&!document.body.classList.contains('driving')&&window.scrollY<=1}
function showPull(distance,message){pullIndicator.hidden=false;pullIndicator.style.transform='translate(-50%, '+Math.min(90,distance)+'px)';pullIndicator.textContent=message}
function resetPull(){pullStart=null;pullDistance=0;if(!pullRunning){pullIndicator.hidden=true;pullIndicator.style.transform='translate(-50%,0)'}}
async function pullRefresh(){if(pullRunning||busy)return;pullRunning=true;showPull(65,'↻ Refreshing…');try{if(navigator.onLine===false){render();toast('Offline — showing saved episodes');return}const ids=page==='Library'&&selectedShow?[selectedShow]:['Home','Library','Episodes'].includes(page)?Object.keys(S.shows):[];let ok=0,fail=0;for(const id of ids){const show=S.shows[id];if(show?.feed){if(await subscribe(show.feed,show,true,true))ok++;else fail++}}render();toast(fail?('Refreshed '+ok+' feeds; '+fail+' unavailable.'):ids.length?'Episodes refreshed':'Screen refreshed')}catch{toast('Refresh failed — saved episodes are unchanged')}finally{pullRunning=false;resetPull()}}
document.addEventListener('touchstart',e=>{if(e.touches.length!==1||!pullAllowed()||e.target.closest('button,input,select,textarea,a,dialog,.nav,.player')){resetPull();return}pullStart={x:e.touches[0].clientX,y:e.touches[0].clientY};pullDistance=0},{passive:true});
document.addEventListener('touchmove',e=>{if(!pullStart||pullRunning)return;if(e.touches.length!==1){resetPull();return}const t=e.touches[0],dy=t.clientY-pullStart.y,dx=t.clientX-pullStart.x;if(dy<0||Math.abs(dx)>Math.max(15,dy)||window.scrollY>1){resetPull();return}if(dy<12)return;if(e.cancelable)e.preventDefault();pullDistance=dy;showPull(dy*.55,dy>=100?'↑ Release to refresh':'↓ Pull to refresh')},{passive:false});
document.addEventListener('touchend',()=>{const trigger=pullStart&&pullDistance>=100;resetPull();if(trigger)pullRefresh()},{passive:true});
document.addEventListener('touchcancel',resetPull,{passive:true});



let silenceRanges=[],silenceEpisode=null,statLast=null,timelineKey='';
function stats(){S.listeningStats??={days:{},ads:0,adSeconds:0,silenceSeconds:0,completed:0};return S.listeningStats}
function localDay(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function recordListening(){const now=performance.now(),pos=audio.currentTime,id=S.current,prev=statLast;statLast={now,pos,id};if(!prev||prev.id!==id||audio.paused||audio.seeking)return;const wall=(now-prev.now)/1000,delta=pos-prev.pos;if(wall<=0||wall>5||delta<=0||Math.abs(delta-wall*audio.playbackRate)>1.5)return;const s=stats(),day=localDay();s.days[day]=(s.days[day]||0)+wall}
function resetListeningClock(){statLast=null}
function statSkip(kind,seconds){const s=stats();if(kind==='ad'){s.ads++;s.adSeconds+=Math.max(0,seconds)}else s.silenceSeconds+=Math.max(0,seconds);resetListeningClock();save()}
function statsDialog(){const s=stats(),total=Object.values(s.days).reduce((n,x)=>n+x,0);const rows=Object.entries(s.days).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,7);modal('<h2>Listening statistics</h2><p class="muted">Measured on this device since this update.</p><div class="stat-grid">'+[['Listening time',fmt(total)],['Commercial skips',s.ads],['Ad time skipped',fmt(s.adSeconds)],['Silence shortened',fmt(s.silenceSeconds)],['Episodes completed',s.completed]].map(([k,v])=>'<div><strong>'+esc(v)+'</strong><small>'+esc(k)+'</small></div>').join('')+'</div><h3>Recent listening days</h3>'+rows.map(([d,v])=>'<p>'+esc(d)+' · '+fmt(v)+'</p>').join('')+'')}
function scanSilence(decoded){const rate=decoded.sampleRate,channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),step=Math.max(1,Math.floor(rate*.05)),out=[];let start=-1;for(let p=0;p<decoded.length;p+=step){let sum=0,count=0;for(const ch of channels)for(let i=p;i<Math.min(p+step,ch.length);i+=4){sum+=ch[i]*ch[i];count++}const quiet=Math.sqrt(sum/Math.max(1,count))<.0032;if(quiet&&start<0)start=p/rate;if(!quiet&&start>=0){const end=p/rate;if(end-start>=.85)out.push({start:start+.18,end:end-.18});start=-1}}return out}
function maybeSkipSilence(){if(!playbackAudioKey||!S.settings.silenceTrim||audio.paused||audio.seeking||silenceEpisode!==S.current)return;const t=audio.currentTime,r=silenceRanges.find(x=>t>=x.start&&t<x.end-.15);if(r){audio.currentTime=r.end;statSkip('silence',r.end-t)}}
async function loadSilence(id){silenceEpisode=id;silenceRanges=[];try{const stored=await getBlob('silence:'+id);if(S.current===id&&playbackAudioKey&&stored?.audioKey===playbackAudioKey&&Array.isArray(stored.ranges)){silenceRanges=stored.ranges;drawSmartTimeline()}}catch{}}
async function toggleSilence(){S.settings.silenceTrim=!S.settings.silenceTrim;save();if(S.settings.silenceTrim){await loadSilence(S.current);if(!silenceRanges.length&&!transcriptJob&&S.current){const rec=await storedTranscript(S.current);generateTranscript(S.current,true,rec?.source==='AI-generated'&&!rec.complete?rec:null)}toast('Silence trimming on — analysis required for new episodes')}else toast('Silence trimming off');drawSmartTimeline()}
function commercialTrack(duration,position,ads,silence){
 const d=Number(duration);if(!Number.isFinite(d)||d<=0)return 'linear-gradient(to right,#e9e2f0,#e9e2f0)';
 const clamp=t=>Math.max(0,Math.min(d,Number(t)||0));const p=clamp(position);
 const valid=rs=>(rs||[]).filter(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start&&r.end>0&&r.start<d).map(r=>({start:clamp(r.start),end:clamp(r.end)}));
 const aa=valid(ads),ss=valid(silence);const stops=[...new Set([0,d,p,...aa.flatMap(r=>[r.start,r.end]),...ss.flatMap(r=>[r.start,r.end])])].sort((a,b)=>a-b);const parts=[];
 for(let i=1;i<stops.length;i++){const l=stops[i-1],r=stops[i],m=(l+r)/2;const color=aa.some(x=>m>=x.start&&m<x.end)?'#ed8a24':ss.some(x=>m>=x.start&&m<x.end)?'#119c95':m<p?'var(--accent)':'var(--line)';parts.push(color+' '+(l/d*100).toFixed(4)+'% '+(r/d*100).toFixed(4)+'%')}
 return 'linear-gradient(to right,'+parts.join(',')+')';
}
function drawSmartTimeline(){
 const d=Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:S.episodes[S.current]?.length||0;
 const ads=playbackAudioKey&&adEpisode===S.current?adRanges:[],sil=playbackAudioKey&&S.settings.silenceTrim&&silenceEpisode===S.current?silenceRanges:[];
 const valid=Number.isFinite(d)&&d>0;const ranges=valid?ads.filter(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start&&r.end>0&&r.start<d):[];
 const gradient=commercialTrack(d,audio.currentTime,ranges,sil);
 const info=ranges.length?ranges.length+' detected ad break'+(ranges.length===1?'':'s')+' · '+fmt(ranges.reduce((n,r)=>n+Math.max(0,Math.min(d,r.end)-Math.max(0,r.start)),0))+' total':'';
 const detail=ranges.map(r=>fmt(r.start)+'–'+fmt(r.end)).join(', ');
 for(const id of ['homeSeek','fullSeek','seek']){const el=$(id);if(!el)continue;el.style.setProperty('--podflow-track',gradient);el.setAttribute('aria-label','Playback position'+(detail?' · Detected commercials: '+detail:''))}
 for(const id of ['homeAdLegend','fullAdLegend']){const el=$(id);if(!el)continue;el.hidden=!ranges.length&&!sil.length;const count=el.querySelector('[data-ad-count]');if(count){count.textContent=info;count.hidden=!ranges.length;count.title=detail}const quiet=el.querySelector('[data-quiet-key]');if(quiet)quiet.hidden=!sil.length}
}


let adCandidates=[],adRepairBusy=false,playbackAudioKey=null,adRanges=[],adEpisode=null,adGeneration=0,adUndo=null,adBypass=null,adScanPending=false,adAnalysisStatus='Not analyzed',manualAdStart=null,adPreflight=null;
function detectCommercials(record){
const rows=(record?.lines||[]).filter(l=>l.t!==null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({t:Number(l.t),end:Number.isFinite(l.end)?l.end:null,text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
const groups=[/\b(?:sponsor(?:ed|ship|s)?|brought to you by|paid (?:ad|advertisement|promotion)|advertising partner|a message from)\b/,/\b(?:promo(?:tional)? code|coupon code|discount code|use (?:my|our|the) code|enter (?:my|our|the) code|code at checkout)\b/,/\b(?:percent off|% off|dollars off|free trial|free shipping|first (?:order|purchase|month)|limited.time offer|save up to|money.back guarantee|special offer|exclusive offer)\b/,/\b(?:sign up|subscribe today|shop now|order now|download the app|head over to|go to|visit|check out|learn more at)\b.{0,65}(?:\bdot (?:com|net|org|co)\b|\.(?:com|net|org|co)\b|\bslash\b|\bwebsite\b|\bapp store\b)/,/\b(?:terms (?:and conditions )?apply|offer expires|eligible customers|at checkout|restrictions apply|while supplies last)\b/,/\b(?:try (?:it|them|us) (?:today|free)|get started today|start your free|no obligation|cancel anytime|claim your|redeem your)\b/];
const opening=/\b(?:this (?:episode|podcast|show|program) (?:is|was) (?:brought to you|sponsored|supported|presented) by|(?:today's|our) sponsor|a word from our sponsors?|(?:we'll|we will) be right back|paid advertisement)\b/;
const ending=/\b(?:and (?:now )?we(?:'re| are) back|welcome back|back to (?:the|our) (?:show|story|episode|conversation|interview)|now back to (?:the|our)|let's get back to (?:the|our)|where were we|before the break)\b/;
const cues=rows.map(r=>groups.map(g=>g.test(r.text))),ranges=[],done=new Set(record?.completedChunks||[]);
const covered=(start,end)=>{if(record?.source!=='AI-generated'||record.complete)return true;for(let t=Math.floor(start/15)*15;t<end;t+=15)if(!done.has(t))return false;return true};
for(let i=0;i<rows.length;i++){
const explicit=opening.test(rows[i].text);if(!explicit&&!cues[i].slice(1).some(Boolean))continue;
let last=i,kind=new Set(),hits=0,resume=-1;
for(let j=i;j<rows.length;j++){if(rows[j].t-rows[i].t>210||(j>i&&rows[j].t-rows[j-1].t>24))break;if(j>i&&ending.test(rows[j].text)){resume=j;break}if(j>i&&rows[j].t-rows[last].t>22)break;if(cues[j].some(Boolean)){last=j;hits++;cues[j].forEach((v,k)=>{if(v)kind.add(k)})}}
const sales=[...kind].filter(k=>k!==0).length;if(!(explicit?sales>=1&&(hits>=2||sales>=2):sales>=2&&hits>=2))continue;
const start=rows[i].t,end=resume>=0?rows[resume].t:(rows[last].end??rows[last+1]?.t);
if(!Number.isFinite(end)||end-start<8||end-start>240||!covered(start,end))continue;
if(resume<0&&!rows[last].end&&(!rows[last+1]||rows[last+1].t-rows[last].t>24))continue;
const prev=ranges[ranges.length-1];if(prev&&start<prev.end)prev.end=Math.max(prev.end,end);else ranges.push({start,end,reason:resume>=0?'Sponsor and return cues':'Multiple advertising cues'});i=Math.max(i,last)
}return ranges;
}

function nonprofitAds(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({t:Number(l.t),text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const sponsor=/\b(?:sponsor(?:ed|ship|s)?|brought to you by|made possible by|a message from|partnered with)\b/;
 const mission=/\b(?:nonprofit|non.profit|charity|donat(?:e|ion|ions)|anonymous tip|tip line|crime stoppers|community organization|volunteer|fundrais(?:er|ing)|public service|call our|visit our|help support)\b/;
 const resume=/\b(?:welcome back|back to (?:the|our) (?:show|story|case|episode)|(?:today|this week) (?:we're|we are|i'm|i am) (?:going to|talking|covering|telling)|(?:our|today's) (?:case|story) (?:begins|starts|is about)|(?:let's|let us) (?:get into|get back to|start with) (?:the|our) (?:case|story)|(?:the|our) (?:story|case) (?:begins|starts) (?:in|on|with)|(?:i want to|i'm going to) (?:tell you|talk to you) about)\b/;
 const done=new Set(record?.completedChunks||[]),out=[];
 for(let i=0;i<rows.length;i++){if(!sponsor.test(rows[i].text))continue;let hits=0,last=i;for(let j=i;j<rows.length&&rows[j].t-rows[i].t<=180;j++){if(j>i&&rows[j].t-rows[j-1].t>24)break;if(j>i&&hits>=2&&rows[j].t-rows[i].t>=10&&resume.test(rows[j].text)){let start=rows[i].t,end=rows[j].t,covered=true;if(record.source==='AI-generated'&&!record.complete)for(let t=Math.floor(start/15)*15;t<end;t+=15)if(!done.has(t))covered=false;if(covered)out.push({start,end,reason:'Community sponsorship'});break}if(j>i&&hits>=2&&rows[j].t-rows[last].t>20)break;if(mission.test(rows[j].text)){hits++;last=j}}}return out
}
function manualRanges(id){return (S.adCorrections?.[id]||[]).filter(r=>r.audioKey===playbackAudioKey&&!!playbackAudioKey&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start)}
function mergeAdRanges(ranges){const out=[];for(const r of ranges.sort((a,b)=>a.start-b.start)){const prev=out[out.length-1];if(prev&&r.start<prev.end){prev.end=Math.max(prev.end,r.end);if(r.reason==='Marked by you')prev.reason=r.reason}else out.push({...r})}return out}
function markCommercialStart(){if(!playbackAudioKey){toast('Download and reopen this episode before marking commercials.');return}if(!S.current||!audio.src){toast('Choose an episode first');return}manualAdStart={id:S.current,start:audio.currentTime};closeModal();toast('Start marked. Mark the end when the show resumes.')}
function markCommercialEnd(){if(!manualAdStart||manualAdStart.id!==S.current||audio.currentTime<=manualAdStart.start){toast('Mark the start first, then seek or play to the end.');return}S.adCorrections??={};(S.adCorrections[S.current]??=[]).push({start:manualAdStart.start,end:audio.currentTime,audioKey:playbackAudioKey,reason:'Marked by you'});rememberAd(S.current,manualAdStart.start,audio.currentTime);rememberAudioAd(S.current,manualAdStart.start,audio.currentTime);manualAdStart=null;save();adEpisode=S.current;adRanges=mergeAdRanges([...adRanges,...manualRanges(S.current)]);syncNativeCommercials();adStatus();closeModal();toast('Commercial saved for this episode')}
let automaticAdJob=null,adDownloadRetry=null;
function clearAdDownloadRetry(){if(adDownloadRetry){clearTimeout(adDownloadRetry);adDownloadRetry=null}}
function autoPrepareAds(id,attempt=0){
 if(!id||S.current!==id||!S.settings.adSkip)return;
 if(playbackAudioKey){clearAdDownloadRetry();return prepareAdScan(id)}
 const token=loadToken;if(automaticAdJob?.id===id&&automaticAdJob.token===token)return automaticAdJob.promise;
 clearAdDownloadRetry();const job={id,token};automaticAdJob=job;
 const active=()=>S.current===id&&token===loadToken&&S.settings.adSkip;
 job.promise=(async()=>{try{
 adAnalysisStatus='Preparing matching audio'+(attempt?' · retry '+attempt+'/2':'')+'…';adStatus();
 const blob=await downloadEpisode(id,true);if(!active())return;
 if(!(blob instanceof Blob)||!blob.size){
 const reason=downloadErrors.get(id)||'Saved audio unavailable';
 if(navigator.onLine===false){adAnalysisStatus='Waiting for internet to prepare matching audio';adStatus();return}
 if(attempt<2){adAnalysisStatus='Download interrupted · retrying automatically ('+reason+')';adStatus();adDownloadRetry=setTimeout(()=>{adDownloadRetry=null;if(active())autoPrepareAds(id,attempt+1)},(attempt+1)*2500);return}
 adAnalysisStatus='Download failed: '+reason+' — tap Retry audio download';adStatus();return
 }
 const position=audio.currentTime||0,playing=!audio.paused,rate=audio.playbackRate;
 adAnalysisStatus='Opening verified recording…';adStatus();
 await playEpisode(id,position,playing,true);
 if(S.current!==id||loadToken!==token+1||!S.settings.adSkip)return;
 if(!playbackAudioKey){adAnalysisStatus='Could not open saved recording — tap Retry audio download';adStatus();return}
 applyRate(rate);await prepareAdScan(id)
 }catch(e){if(active()){adAnalysisStatus='Audio preparation failed: '+(e.message||e);adStatus()}}
 finally{if(automaticAdJob===job)automaticAdJob=null}})();return job.promise
}
async function preAnalyzeCommercials(force=false){const id=S.current;if(!id||adRepairBusy)return;adRepairBusy=true;const position=audio.currentTime||0;audio.pause();S.settings.adSkip=true;save();commercialOptions();try{adAnalysisStatus='Checking local recording…';adStatus();let blob=await getBlob(id);if(!(blob instanceof Blob)||!blob.size){if(S.downloads[id]){delete S.downloads[id];save()}adAnalysisStatus='Downloading matching recording…';adStatus();await downloadEpisode(id);blob=await getBlob(id)}if(S.current!==id)return;if(!(blob instanceof Blob)||!blob.size){adAnalysisStatus='Download failed: '+(downloadErrors.get(id)||'audio unavailable');return}if(!S.downloads[id]){S.downloads[id]={date:Date.now(),size:blob.size};save()}const key=String(S.downloads[id].date)+':'+blob.size;if(playbackAudioKey!==key){adAnalysisStatus='Opening matching recording…';adStatus();await playEpisode(id,position,false,true)}if(S.current!==id)return;if(playbackAudioKey!==key)throw Error('Playback source did not switch');adPreflight=id;if(transcriptJob&&transcriptJob.id!==id){adAnalysisStatus='Another episode is being transcribed; cancel it or finish it first';return}await prepareAdScan(id,force);if(S.current===id&&adRanges.length)toast(adRanges.length+' verified commercial breaks ready')}catch(e){adAnalysisStatus='Preparation failed: '+(e.message||e)}finally{adRepairBusy=false;adStatus()}}


let adRecord=null,adProgress=0;
function adTokens(text){return String(text).toLowerCase().match(/[a-z0-9]+/g)||[]}
function adFingerprint(text){const w=adTokens(text),out=new Set();for(let i=0;i+3<w.length;i++)out.add(w.slice(i,i+4).join(' '));return [...out]}
function rememberAd(id,start,end){if(adRecord?.source!=='AI-generated'||adEpisode!==id)return;const text=adRecord.lines.filter(l=>l.t>=start&&l.t<end).map(l=>l.text).join(' ');const fp=adFingerprint(text);if(fp.length<15)return;S.adPatterns??=[];S.adPatterns.push({episode:id,fp:fp.slice(0,500)});S.adPatterns=S.adPatterns.slice(-40);save()}
function contextualAds(record,id){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({t:Number(l.t),end:Number.isFinite(l.end)?l.end:null,text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const cues=[/\b(?:sponsor(?:ed|ship|s)?|brought to you by|made possible by|paid promotion|advertisement|partnered with)\b/,/\b(?:promo code|discount code|use (?:my|our|the) code|at checkout|percent off|% off|free trial|free shipping|limited time|special offer|terms apply)\b/,/\b(?:visit|go to|head over to|learn more at|sign up at|shop at)\b.{0,60}(?:dot com|dot org|dot net|\.com|\.org|\.net|website|slash)\b/,/\b(?:our customers|your first order|try it today|get started|cancel anytime|money back|you deserve|designed to help you|we make it easy|available now)\b/,/\b(?:nonprofit|charity|donate|community organization|anonymous tip|crime stoppers|help support|public service)\b/];
 const resume=/\b(?:welcome back|back to (?:the|our) (?:case|story|show|episode|conversation)|(?:today|this week) (?:we're|we are|i'm|i am) (?:going to|talking|covering|telling)|(?:our|today's) (?:case|story) (?:begins|starts|is about)|(?:let's|let us) (?:get into|get back to|start with) (?:the|our) (?:case|story))\b/;
 const done=new Set(record?.completedChunks||[]),out=[],patterns=(S.adPatterns||[]).filter(p=>p.episode!==id&&Array.isArray(p.fp)).map(p=>new Set(p.fp));
 const covered=(s,e)=>{if(record?.complete)return true;for(let t=Math.floor(s/15)*15;t<e;t+=15)if(!done.has(t))return false;return true};
 const mode=S.settings.adSensitivity||'balanced',threshold=mode==='conservative'?8:mode==='aggressive'?4:6;
 for(let i=0;i<rows.length;i++){
 const first=rows[i];if(!cues.some(c=>c.test(first.text))&&!patterns.length)continue;
 let text='',last=i,hit=new Set(),hits=0,best=null;
 for(let j=i;j<rows.length&&rows[j].t-first.t<=150;j++){
 if(j>i&&rows[j].t-rows[j-1].t>24)break;
 if(j>i&&resume.test(rows[j].text)){if(best&&best.score>=threshold){best.end=rows[j].t;best.score+=1}break}
 text+=' '+rows[j].text;let count=0;cues.forEach((c,k)=>{if(c.test(rows[j].text)){hit.add(k);count++}});if(count){hits++;last=j}
 const fp=patterns.length?adFingerprint(text):[];let match=0;if(fp.length>=15)for(const p of patterns){let n=0;for(const f of fp)if(p.has(f))n++;match=Math.max(match,n/Math.max(1,Math.max(fp.length,p.size)))}
 const score=(hit.has(0)?4:0)+(hit.has(1)?3:0)+(hit.has(2)?3:0)+(hit.has(3)?1:0)+(hit.has(4)&&hit.has(0)?2:0)+(hits>=3?1:0)+(match>=.65?9:0);
 const end=rows[j].end??rows[j+1]?.t;
 if(Number.isFinite(end)&&end-first.t>=8&&end-first.t<=150&&covered(first.t,end)&&((hit.size>=2&&hits>=2&&j===last)||match>=.65)&&score>=threshold){if(!best||score>=best.score)best={start:first.t,end,score,reason:match>=.65?'Recurring marked advertisement':'Contextual advertising signals',confidence:score>=8?'High':'Medium'}}
 if(j>last&&rows[j].t-rows[last].t>18&&!patterns.length)break;
 }
 if(best&&covered(best.start,best.end)){out.push(best);while(i+1<rows.length&&rows[i+1].t<best.end)i++}
 }return out;
}

// Detect unannounced retail reads and entertainment trailers by looking backwards
// from a strong call to action, rather than requiring an opening sponsor cue.
function promotionalAds(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({t:Number(l.t),end:Number.isFinite(l.end)?l.end:null,text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const retailCTA=/\b(?:head to|go to|visit|shop at|check out|learn more at|find us at)\s+([a-z0-9][a-z0-9 -]{1,35}?)(?:\s*\.com|\s+dot com|\s*\.org|\s+dot org)\b/;
 const trailerCTA=/\b(?:watch|stream|tune in|catch|don't miss)\b.{0,200}\b(?:premier(?:e|es|ing)|stream(?:ing)? (?:it )?on|only on|available (?:now )?on)\b/;
 const trailerEnd=/\b(?:premier(?:e|es|ing)|stream(?:ing)? (?:it )?on|only on|available (?:now )?on)\b/;
 const retailBenefits=/\b(?:shopping|shop|products|selection|customer(?:s| ratings)?|every style and budget|high quality|delivers|makes it easy|without the stress|exact right fit|your home|your kitchen|hosting|holiday season|upgrade|celebrate|furniture|free shipping|delivered|custom build|specific needs|ideal fit|comfortable|support|quiz|models|match you|unique)\b/;
 const retailOpen=/\b(?:with the holidays|holiday(?:s| season) right around|(?:many|people) are looking ahead|(?:are you|do you|have you ever) (?:looking|struggling|wondered|tired)|(?:when|if) you(?:'re| are) (?:looking|shopping|planning)|(?:we|you) all know how|imagine (?:this|a|your)|in my world|not negotiable|ever check|ever wonder)\b/;
 const trailerOpen=/\b(?:viewer discretion|this series contains|(?:four|three|two|five|six|[2-9])[- ]part (?:series|documentary)|(?:new|upcoming|shocking) (?:series|documentary)|required watching|(?:a|the) documentary (?:series|event))\b/;
 const story=/\b(?:back to (?:the|our) (?:case|story|show|episode)|welcome back|(?:the|our) case (?:begins|starts)|(?:the police|detectives|investigators) (?:then|just|had|asked|served|found)|search warrant|fingerprinting)\b/;
 const done=new Set(record?.completedChunks||[]),out=[];
 const covered=(s,e)=>{if(record?.complete)return true;for(let t=Math.floor(s/15)*15;t<e;t+=15)if(!done.has(t))return false;return true};
 for(let i=0;i<rows.length;i++){
  const line=rows[i],m=line.text.match(retailCTA),joint=rows.slice(Math.max(0,i-2),i+1).map(r=>r.text).join(' '),isTrailer=trailerCTA.test(joint)&&trailerEnd.test(line.text);
  if(!m&&!isTrailer)continue;
  const brand=m?m[1].trim().replace(/\s+/g,' '):null;const aliases=brand?[brand,brand.replace(/(?:sleep|shop|store|home|health|app)$/,'')].filter(b=>b.length>=4):[];
  let start=i,mentions=0,benefits=0,opening=-1,earliest=i;
  for(let j=i;j>=0&&line.t-rows[j].t<=100;j--){
   if(j<i&&rows[j+1].t-rows[j].t>20)break;
   if(j<i&&story.test(rows[j].text))break;
   if(j<i&&(retailCTA.test(rows[j].text)||trailerCTA.test(rows[j].text)))break;
   earliest=j;
   if(m){if(aliases.some(b=>new RegExp('\\b'+b+'\\b').test(rows[j].text))){mentions++;start=j}if(retailBenefits.test(rows[j].text))benefits++;if(retailOpen.test(rows[j].text)){opening=j;if(j>0&&rows[j].t-rows[j-1].t<=8&&retailOpen.test(rows[j-1].text)&&!story.test(rows[j-1].text))opening=j-1;break}}
   else{if(trailerOpen.test(rows[j].text)){opening=j;start=j}if(j<i&&retailBenefits.test(rows[j].text)&&!trailerOpen.test(rows[j].text)&&opening>=0)break}
  }
  if(m){if(mentions<3||benefits<3)continue;if(opening>=0&&rows[start].t-rows[opening].t<=25)start=opening}
  else{if(opening<0)continue;start=opening;if(start>earliest&&rows[start].t-rows[start-1].t<=8&&!retailCTA.test(rows[start-1].text)&&!story.test(rows[start-1].text))start--}
  let end=line.end??rows[i+1]?.t;
  if(m){for(let k=i+1;k<rows.length&&rows[k].t-line.t<=18;k++){if(!aliases.some(b=>rows[k].text.includes(b))&&!/^(?:that's|that is|again,? that's|spell(?:ed)?|w[a-z]\b)/.test(rows[k].text))break;end=rows[k].end??rows[k+1]?.t??end}}
  if(!Number.isFinite(end)||end-rows[start].t<12||end-rows[start].t>115||!covered(rows[start].t,end))continue;
  out.push({start:rows[start].t,end,reason:m?'Retail promotion with repeated brand and shopping link':'Entertainment trailer with release and viewing instructions',confidence:'High'});
 }
 return out;
}


function solutionPromotions(record,anchors=[]){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({t:Number(l.t),end:Number.isFinite(l.end)?l.end:null,text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const opening=/\b(?:ever (?:check|wonder|notice|find|feel|wish|struggle)|have you ever|do you ever|are you tired of|tired of|fed up with|if you're tired|if you are tired|imagine (?:this|a world)|(?:how|why) (?:much|often) (?:do you|are you))\b/;
 const problem=/\b(?:unwanted|waste|wasting|draining|too much|too easily|double payments|overpay|struggl|frustrat|hassle|tedious|stress|expensive|hard earned|hard-earned|costly|difficult|time consuming|time-consuming)\w*/;
 const solution=/\b(?:that(?:'s| is) where|that's why|which is why|introducing|meet your new|(?:comes|come) to the rescue|there's a better way|there is a better way|the solution is)\b/;
 const feature=/\b(?:identif(?:y|ies)|cancel|manag(?:e|ement)|consolidat(?:es|e)|customiz(?:able|e)|alerts|dashboard|track(?:s|ing)?|automatically|seamless(?:ly)?|in just a few|within the app|helps you|lets you|allows you|save(?:s)? (?:you|money|time)|real.time|no (?:more|long)|easy to|built.in|all in one|personalized)\b/;
 const direct=/\b(?:your|you|users|customers|the app)\b/;
 const action=/\b(?:stop (?:paying|wasting|spending|struggling)|regain (?:full )?control|take control|get started|try (?:it|our|the app)|download|sign up|start saving|make the switch|find out how|save money today|visit|head to|go to)\b/;
 const back=/\b(?:now,? (?:if you |let's |let us )?fast forward|(?:back|returning) to (?:the|our) (?:case|story|episode|interview|show)|welcome back|where were we|before the break|(?:the|our) case (?:begins|starts)|(?:the police|detectives|investigators) (?:then|just|had|asked|served|found)|search warrant|fingerprinting)\b/;
 const done=new Set(record?.completedChunks||[]),out=[];
 const covered=(s,e)=>{if(record?.complete)return true;for(let t=Math.floor(s/15)*15;t<e;t+=15)if(!done.has(t))return false;return true};
 for(let i=0;i<rows.length;i++){
  const first=rows[i],adjacent=anchors.some(r=>first.t>=r.end-1&&first.t<=r.end+8);
  if(!opening.test(first.text)||back.test(first.text))continue;
  let problems=0,pivot=-1,features=0,address=0,closing=-1,end=null;
  for(let j=i;j<rows.length&&rows[j].t-first.t<=105;j++){
   const row=rows[j];
   if(j>i&&back.test(row.text)){
    if(closing>=0&&row.t-rows[closing].t<=25)end=row.t;
    break;
   }
   if(j>i&&rows[j].t-rows[j-1].t>20)break;
   if(j>i&&opening.test(row.text)&&closing>=0){end=row.t;break}
   if(problem.test(row.text)&&pivot<0)problems++;
   if(solution.test(row.text)&&pivot<0&&row.t-first.t<=30)pivot=j;
   if(pivot>=0&&feature.test(row.text))features++;
   if(pivot>=0&&direct.test(row.text))address++;
   if(pivot>=0&&features>=3&&action.test(row.text)){
    closing=j;end=row.end??(rows[j+1]&&rows[j+1].t-row.t<=8?rows[j+1].t:null);
   }
  }
  if(pivot<0||problems<1||features<3||address<2||closing<0||!Number.isFinite(end)||end-first.t<15||end-first.t>105||!covered(first.t,end))continue;
  if(!adjacent&&features<4)continue;
  out.push({start:first.t,end,reason:'Problem–solution promotion with product features and call to action',confidence:'High'});
  while(i+1<rows.length&&rows[i+1].t<end)i++;
 }
 return out;
}

function extendAdDisclosures(ranges,record){
 const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
 const legal=/\b(?:individual results may vary|results may vary|featured products|compounded (?:drug )?products|fda (?:does not|has not)|prescription required|price varies|subscription plan|restrictions|safety information|see (?:our |the )?website for (?:full )?details|member fdic|offered through|terms (?:and conditions )?apply|eligibility requirements|not available in all states)\b/i;
 const stop=/\b(?:welcome back|back to (?:the|our) (?:case|story|show)|police (?:report|said|found|investigating)|the detectives|the investigation|the victim|was last seen|so once the .* called|today's sponsor|brought to you by)\b/i;
 return ranges.map(original=>{
  const r={...original};if(r.confidence==='Manual'||r.reason==='Marked by you')return r;
  let last=r.end,seen=false;
  for(let i=0;i<rows.length;i++){
   const l=rows[i];if(l.t<r.end-5)continue;if(l.t>r.end+45||l.t>last+5)break;
   if(stop.test(l.text)||corruptAdText(l.text))break;
   const previous=rows[i-1];
   const contiguous=previous&&Number.isFinite(previous.end)&&Math.abs(previous.end-l.t)<=0.5;
   const splitLegal=contiguous&&(
    (/\b(?:verify|evaluate)(?: for)?\s*$/i.test(previous.text)&&/^\s*(?:safety|effectiveness|quality)\b/i.test(l.text))||
    (/\bmember\s+f\s*$/i.test(previous.text)&&/^\s*d\s*i\s*c[.\s]*$/i.test(l.text))
   );
   if(!legal.test(l.text)&&!splitLegal){if(l.t<r.end&&!seen)continue;break}
   seen=true;const next=rows[i+1]?.t??Infinity;
   const end=Number.isFinite(l.end)&&l.end>l.t?Math.min(l.end,next):Math.min(l.t+4,next);
   last=Math.max(last,end);
  }
  if(last>r.end){r.end=last;r.reason=(r.reason||'Advertisement')+' + closing disclosure'}
  return r;
 });
}



function brandAwarenessAds(record,mode){
 if(!record?.complete||mode==='conservative')return [];
 const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text&&!corruptAdText(l.text)).sort((a,b)=>a.t-b.t);
 const benefit=/\b(?:designed (?:so|to)|built.in (?:security |safety )?features|helps? (?:protect|prevent|reduce|save)|reduces? (?:our |your |the )?risk|never get access|only you can|protect you|secure way|peace of mind|easy to use|makes? it (?:easy|simple)|saves? you time)\b/i;
 const problem=/\b(?:fraud|risk|worrying|worry|customer service|cancel my|security|privacy|hassle|stress|expensive|wasting time)\b/i;
 const endorse=/\b(?:make .* (?:go.to|choice)|we use|i use|i recommend|we recommend|my go.to|our go.to|that is why|that's why)\b/i;
 const close=/\b(?:so spend more time|less time worrying|by (?:shopping|paying|using|choosing)|the secure way|make the switch|try it for yourself|choose the .* way)\b/i;
 const story=/\b(?:police|detectives|custody|investigation|the victim|was last seen|the suspect|welcome back|back to (?:the|our) (?:case|story|show))\b/i;
 const opener=/^(?:is your|are you|do you|have you|does your|ever wonder|one of the|imagine|if you're looking)\b/i;
 const out=[];
 for(let i=0;i<rows.length;i++){
  if(!close.test(rows[i].text))continue;
  let j=i,benefits=0,problems=0,endorsements=0;const names=new Map();
  for(;j>=0&&rows[i].t-rows[j].t<=95;j--){
   const x=rows[j];if(story.test(x.text)||j<i&&rows[j+1].t-x.t>19||j<i&&opener.test(x.text))break;
   if(benefit.test(x.text))benefits++;if(problem.test(x.text))problems++;if(endorse.test(x.text))endorsements++;
   for(const m of x.text.matchAll(/\b[A-Z][a-zA-Z0-9]+\s+[A-Z][a-zA-Z0-9]+\b/g)){const k=m[0].toLowerCase();names.set(k,(names.get(k)||0)+1)}
  }
  const brand=[...names].sort((a,b)=>b[1]-a[1])[0];if(benefits<3||problems<3||endorsements<1||!brand||brand[1]<3)continue;
  const first=rows[j+1];if(!first)continue;let last=i;
  while(last+1<rows.length&&rows[last+1].t-rows[i].t<=12&&!story.test(rows[last+1].text)&&!opener.test(rows[last+1].text)&& (close.test(rows[last+1].text)||rows[last+1].text.toLowerCase().includes(brand[0])||problem.test(rows[last+1].text)||/^(?:focused on|and less|and more)/i.test(rows[last+1].text)))last++;
  const next=rows[last+1],end=Number.isFinite(rows[last].end)?Math.min(rows[last].end,next?.t??Infinity):Math.min(rows[last].t+5,next?.t??Infinity);
  if(end-first.t<22||end-first.t>100)continue;
  out.push({start:first.t,end,confidence:'Medium',reason:'Brand endorsement with repeated product name, benefits and closing recommendation'});i=last;
 }
 return out;
}
// Join a disclosed ad to a second sponsor only when timed speech accounts for the gap.
function joinSponsorIntroductions(ranges,record){
 if(!record?.complete||ranges.length<2)return ranges;
 const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
 const unresolved=(record.repairAttempts||[]).filter(t=>!(record.repairSuccess||[]).includes(t));
 const hook=/^(?:one of the (?:simplest|easiest|best|most)|are you looking for|have you ever wanted|imagine being able to)\b/i;
 const pitch=/\b(?:build wealth|earn(?:ing)? interest|your savings|most banks|your money|save (?:money|time)|your budget)\b/i;
 const sponsor=/\b(?:today['’]s sponsor|sponsored by|brought to you by)\b/i;
 const out=[];
 for(const range of ranges){
  const last=out.at(-1);
  if(last&&last.reason?.includes('closing disclosure')&&range.start>=last.end-0.25&&range.start-last.end<=30&&
     !unresolved.some(t=>t<range.start&&t+15>last.end)){
   const gap=rows.filter(l=>l.t>=last.end-0.25&&l.t<range.start-0.25);
   const anchor=rows.find(l=>Math.abs(l.t-range.start)<=0.5&&sponsor.test((gap.at(-1)?.text||'')+' '+l.text));
   let covered=last.end;
   const verified=anchor&&gap.length&&hook.test(gap[0].text)&&gap.every(l=>{
    if(l.t>covered+0.5||!Number.isFinite(l.end)||l.end<=l.t||corruptAdText(l.text))return false;
    covered=Math.max(covered,l.end);
    return pitch.test(l.text)||/^(?:actually|in fact)[,.! ]*$/i.test(l.text);
   });
   if(verified&&covered>=anchor.t-0.5){
    last.end=range.end;
    last.reason='Consecutive promotions with verified sponsor introduction';
    continue;
   }
  }
  out.push({...range});
 }
 return out;
}

function adjacentBrandBreaks(ranges,record){
 const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t),out=[];
 for(const r of ranges){const p=out.at(-1),gap=p?r.start-p.end:Infinity;
  if(p&&gap>=0&&gap<=5&&p.reason?.includes('Brand endorsement')&&/^(?:is your|are you|do you|have you)/i.test(rows.find(l=>Math.abs(l.t-r.start)<=2)?.text||'')&&!rows.some(l=>l.t>=p.end&&l.t<r.start-1&&/\b(?:police|detectives|back to|welcome back|victim)\b/i.test(l.text))){p.end=r.end;p.reason='Brand endorsement followed by adjacent promotion';continue}
  out.push({...r});
 }return out;
}

function repeatAdBlocks(record,known,mode){
 if(!record?.complete||mode==='conservative')return [];
 const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text&&!corruptAdText(l.text)).sort((a,b)=>a.t-b.t);
 const legal=/\b(?:member fdic|fdic|safety information|results may vary|prescription required|terms apply)\b/i;
 const sales=/\b(?:prescription treatment|intake form|direct deposit|cash bonus|account fees|savings rate|subscription plan|safety information|personalized care|promo code|free trial)\b/i;
 const normalize=s=>s.toLowerCase().match(/[a-z0-9]+/g)||[];
 const tokens=[];for(const row of rows)for(const w of normalize(row.text))tokens.push({w,t:row.t,row});
 const index=new Map();for(let i=0;i+5<tokens.length;i++){if(tokens[i+5].t-tokens[i].t>14)continue;const k=tokens.slice(i,i+6).map(x=>x.w).join(' ');if(!index.has(k))index.set(k,[]);index.get(k).push(i)}
 const out=[];
 for(const seed of known){
  if(!['High','Medium','Manual'].includes(seed.confidence)||seed.end-seed.start<24||seed.end-seed.start>210)continue;
  const bins=new Map();
  for(const [phrase,positions] of index){if(positions.length>12)continue;
   for(const i of positions){const t=tokens[i].t;if(t<seed.start||t>seed.end-2)continue;
    for(const j of positions){const u=tokens[j].t;if(Math.abs(u-t)<seed.end-seed.start+10)continue;const d=u-t,b=Math.round(d/4);for(const key of [b-1,b,b+1]){if(!bins.has(key))bins.set(key,[]);bins.get(key).push({t,u,d,phrase})}}
   }
  }
  const ranked=[...bins.values()].sort((x,y)=>y.length-x.length);const accepted=[];
  for(const hits of ranked){const unique=new Set(hits.map(h=>h.phrase));if(unique.size<6)continue;
   const ds=hits.map(h=>h.d).sort((x,y)=>x-y),d=ds[Math.floor(ds.length/2)],matched=hits.filter(h=>Math.abs(h.d-d)<=5);
   if(new Set(matched.map(h=>h.phrase)).size<6||accepted.some(v=>Math.abs(v-d)<12))continue;
   const first=Math.min(...matched.map(h=>h.u)),last=Math.max(...matched.map(h=>h.u)),span=last-first;
   if(span<Math.max(20,(seed.end-seed.start)*.45))continue;
   let start=seed.start+d,end=seed.end+d;
   const near=rows.filter(l=>l.t>=start-5&&l.t<=end+7);
   if(near.filter(l=>sales.test(l.text)).length<3)continue;
   const opening=near.find(l=>Math.abs(l.t-start)<=5&&/^(?:is your|are you|do you|have you|does your|ever wonder|one of the|imagine|if you're)/i.test(l.text));
   if(opening)start=opening.t;else start=Math.max(start,first-4);
   const closing=near.filter(l=>l.t>=end-9&&legal.test(l.text)).at(-1);
   if(closing){const next=rows.find(l=>l.t>closing.t);end=Number.isFinite(closing.end)?closing.end:Math.min(closing.t+4,next?.t??Infinity)}else end=Math.min(end,last+6);
   if(end-start<20||end>record.duration||start<0||known.some(r=>Math.min(r.end,end)-Math.max(r.start,start)>5)||out.some(r=>Math.min(r.end,end)-Math.max(r.start,start)>5))continue;
   if(!closing||!opening)continue;
   accepted.push(d);out.push({start,end,confidence:'Medium',reason:'Repeated advertising transcript with matching opening and disclosure',repeatEvidence:unique.size});
  }
 }
 return out;
}

function inferredAdBridges(ranges,record,mode){
 if(!record?.complete||mode==='conservative')return ranges;
 const rows=(record.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
 const legal=/\b(?:results may vary|prescription required|safety information|restrictions|see website for full details|member fdic|terms apply)\b/i;
 const sponsor=/\b(?:today's sponsor|brought to you by|this episode is sponsored|a message from our sponsor)\b/i;
 const editorial=/\b(?:welcome back|back to (?:the|our) (?:case|story|show)|police|detectives|investigation|victim|was last seen)\b/i;
 const unresolved=(record.repairAttempts||[]).filter(t=>!(record.repairSuccess||[]).includes(t));
 const out=[];
 for(const original of ranges){const r={...original},p=out.at(-1),gap=p?r.start-p.end:Infinity;
  if(p&&p.confidence==='High'&&['High','Medium'].includes(r.confidence)&&gap>0&&gap<=16&&p.confidence!=='Manual'&&r.confidence!=='Manual'){
   const left=rows.filter(l=>l.t>=p.end-12&&l.t<p.end),right=rows.filter(l=>l.t>=r.start-1&&l.t<=r.start+5),between=rows.filter(l=>l.t>=p.end&&l.t<r.start);
   const damaged=unresolved.some(t=>t<=p.end+1&&t+15>=r.start-1);
   if(damaged&&left.some(l=>legal.test(l.text))&&right.some(l=>sponsor.test(l.text))&&between.every(l=>legal.test(l.text)&&!editorial.test(l.text))&&!left.concat(right).some(l=>editorial.test(l.text))){
    p.end=r.end;p.reason='Inferred continuous commercial break (disclosure, missing audio, explicit sponsor)';p.confidence='Medium';p.inferredGap=true;continue;
   }
  }
  out.push(r);
 }return out;
}

function continuityAdRanges(ranges,record){
 const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t);
 const commercial=/\b(?:results may vary|prescription required|compounded (?:drug )?products|fda does not|price varies|subscription plan|restrictions|safety information|today's sponsor|brought to you by|free trial|promo code|direct deposit|member fdic|terms apply|cash bonus|account fees|see website for full details)\b/i;
 const editorial=/\b(?:welcome back|back to (?:the|our) (?:case|story|show)|police (?:report|said|found|investigating)|the detectives|the victim|the investigation|was last seen|so once the .* called)\b/i;
 const unresolved=new Set((record?.repairAttempts||[]).filter(t=>!(record?.repairSuccess||[]).includes(t)));
 const out=[];for(const r of mergeAdRanges(ranges)){
  const p=out.at(-1),gap=p?r.start-p.end:Infinity;
  if(p&&gap>=0&&gap<=20&&p.confidence==='High'&&r.confidence==='High'&&record?.complete){
   const between=rows.filter(l=>l.t>=p.end-.01&&l.t<r.start);
   const missing=[...unresolved].some(t=>t<r.start&&t+15>p.end);
   if(!missing&&between.length&&between.every(l=>commercial.test(l.text)&&!editorial.test(l.text)&&!corruptAdText(l.text))&&between[0].t-p.end<=4&&r.start-between.at(-1).t<=5){
    p.end=r.end;p.reason='Consecutive promotions with verified advertising disclosure';continue;
   }
  }
  out.push({...r});
 }return out;
}

function joinCommercialBreaks(ranges,record){
 const merged=mergeAdRanges(ranges),out=[];
 for(const r of merged){
  const prev=out[out.length-1];
  const gap=prev?r.start-prev.end:Infinity;
  const speech=(record?.lines||[]).some(l=>l.t!=null&&l.t>=prev?.end&&l.t<r.start&&String(l.text||'').trim().length>0);
  if(prev&&gap>=0&&gap<=1&&!speech&&prev.confidence==='High'&&r.confidence==='High'){prev.end=Math.max(prev.end,r.end);prev.reason='Consecutive verified promotions'}else out.push({...r});
 }
 return out;
}


let semanticJob=null,semanticPending=null,semanticStatus='Waiting for transcript';
function semanticWindows(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&String(l.text||'').trim()).sort((a,b)=>a.t-b.t),windows=[];
 const done=new Set(record?.completedChunks||[]);
 for(let i=0;i<rows.length;){
  const start=Number(rows[i].t);let j=i+1;
  while(j<rows.length&&Number(rows[j].t)-start<24&&Number(rows[j].t)-Number(rows[j-1].t)<=18)j++;
  const group=rows.slice(i,j),last=group[group.length-1],end=Number.isFinite(last.end)?last.end:(rows[j]&&rows[j].t-last.t<=8?Number(rows[j].t):Number(last.t));
  let covered=!!record?.complete; if(!covered){covered=true;for(let t=Math.floor(start/15)*15;t<end;t+=15)if(!done.has(t))covered=false}
  const text=group.filter(x=>!corruptAdText(x.text)).map(x=>x.text).join(' ');
  if(covered&&end-start>=8&&text.split(/\s+/).length>=22)windows.push({start,end,text});
  i=j;
 }return windows;
}
function semanticRanges(record){
 if(!record)return [];const windows=semanticWindows(record),scores=record?.semantic?.scores||{},mode=S.settings.adSensitivity||'balanced',threshold=mode==='conservative'?.94:mode==='aggressive'?.72:.82,out=[];
 let run=[];
 const flush=()=>{if(run.length>=2||(run.length===1&&run[0].end-run[0].start>=15&&scores[run[0].start+':'+run[0].end]>=.97)){const start=run[0].start,end=run[run.length-1].end;out.push({start,end,reason:'AI language classification — adjacent promotional passages',confidence:'High'})}run=[]};
 for(const w of windows){const score=scores[w.start+':'+w.end];if(Number.isFinite(score)&&score>=threshold){if(run.length&&w.start-run[run.length-1].end>6)flush();run.push(w)}else flush()}flush();return out;
}
function stopSemantic(){if(semanticJob){semanticJob.cancelled=true;semanticJob.worker?.terminate();semanticJob.reject?.(Error('Cancelled'));semanticJob=null}semanticPending=null}
async function analyzeSemantic(id,record){
 if(!record?.lines?.length||record.source!=='AI-generated'||!record.audioKey||record.audioKey!==playbackAudioKey||id!==S.current||!S.settings.adSkip)return;
 if(semanticJob){if(semanticJob.id!==id||semanticJob.record!==record)semanticPending={id,record};return}
 if(record.semantic?.version!==2)record.semantic={version:2,scores:{}};
 const windows=semanticWindows(record),validKeys=new Set(windows.map(w=>w.start+':'+w.end));for(const k of Object.keys(record.semantic.scores))if(!validKeys.has(k))delete record.semantic.scores[k];const todo=windows.filter(w=>!Number.isFinite(record.semantic.scores[w.start+':'+w.end])).sort((a,b)=>Math.abs(a.start-audio.currentTime)-Math.abs(b.start-audio.currentTime));
 if(!todo.length){await putBlob(transcriptKey(id),record);semanticStatus=(record.complete?'AI analysis complete':'AI analysis awaiting more transcript')+' · '+windows.length+' passages';setAdRecord(id,record);return}
 const job={id,record,cancelled:false,worker:null};semanticJob=job;
 try{
 semanticStatus='Loading advertising language model…';adStatus();
 job.worker=new Worker('./ad-worker.js?v=3',{type:'module'});
 for(const w of todo){
 while(!job.cancelled&&playbackBusy(id)){semanticStatus='AI classification paused while you listen — resumes on pause';adStatus();await new Promise(r=>setTimeout(r,2000))}
 if(job.cancelled||S.current!==id||!S.settings.adSkip||playbackAudioKey!==record.audioKey)break;
 const score=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('AI model timed out')),120000);const ok=v=>{clearTimeout(timer);resolve(v)};const fail=e=>{clearTimeout(timer);reject(e)};job.reject=fail;job.worker.onmessage=({data})=>{if(data.status){semanticStatus=data.status;adStatus()}else if(data.error)fail(Error(data.error));else if(Number.isFinite(data.score))ok(data.score);else fail(Error('Invalid classifier result'))};job.worker.onerror=e=>fail(Error(e.message||'Advertising model could not start'));job.worker.postMessage({text:w.text})});
 if(job.cancelled)break;
 record.semantic.scores[w.start+':'+w.end]=score;
 semanticStatus='AI classification '+Object.keys(record.semantic.scores).length+'/'+windows.length+' passages';setAdRecord(id,record);
 if(Object.keys(record.semantic.scores).length%5===0)await putBlob(transcriptKey(id),record);
 }
 if(!job.cancelled){await putBlob(transcriptKey(id),record);if(S.current===id){semanticStatus='AI analysis complete · '+Object.keys(record.semantic.scores).length+'/'+windows.length+' passages';setAdRecord(id,record)}}
 }catch(e){if(!job.cancelled&&S.current===id){semanticStatus='AI classifier unavailable: '+(e.message||e)+' — using existing detector';adStatus()}}
 finally{job.worker?.terminate();if(semanticJob===job){semanticJob=null;const next=semanticPending;semanticPending=null;if(next)analyzeSemantic(next.id,next.record)}}
}




function corruptAdText(text){
 const s=String(text||'').trim();if(s.length<65)return false;
 return /(.{1,12})\1{12,}/i.test(s)||s.split(/\s+/).some(w=>w.length>100);
}


function suspiciousTranscriptDuration(l){
 const d=Number(l.end)-Number(l.t),words=String(l.text||'').trim().split(/\s+/).filter(Boolean).length;
 return Number.isFinite(d)&&d>=10&&words>=2&&words/d<1.15;
}

function adBoundaryRepairChunks(record,ranges){
 const rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t),out=new Set();
 for(const r of ranges||[]){
  if(r.confidence==='Manual'||r.reason==='Marked by you')continue;
  const prior=rows.filter(l=>l.t<r.start).at(-1);
  if(!prior)continue;
  const end= suspiciousTranscriptDuration(prior)?prior.t+Math.min(5,String(prior.text).trim().split(/\s+/).length/2.5):Number.isFinite(prior.end)&&prior.end>prior.t?prior.end:prior.t+3;
  if(r.start-end>=6&&r.start-end<=30){
   for(let t=Math.floor(end/15)*15;t<r.start;t+=15)if(Math.min(r.start,t+15)-Math.max(end,t)>=5)out.add(t);
  }
 }
 return [...out].sort((a,b)=>a-b);
}

function transcriptRepairChunks(record){
 const duration=Number(record?.duration)||0,rows=(record?.lines||[]).filter(l=>Number.isFinite(l.t)&&l.text).sort((a,b)=>a.t-b.t),out=new Set();
 for(let i=0;i<rows.length;i++){
  if(!corruptAdText(rows[i].text)&&!suspiciousTranscriptDuration(rows[i]))continue;
  const t=rows[i].t, start=Math.max(0,Math.floor(t/15)*15),end=Math.min(duration,Math.max(start+15,Math.min(t+45,rows[i+1]?.t??t+15)));
  for(let p=start;p<end;p+=15)out.add(p);
 }
 for(let i=1;i<rows.length;i++){const prev=rows[i-1],next=rows[i],end=Number.isFinite(prev.end)?prev.end:prev.t+5;if(next.t-end>=9&&next.t-end<=180){for(let t=Math.floor(end/15)*15;t<next.t;t+=15)if(Math.min(t+15,next.t)-Math.max(t,end)>=7&&!(record?.repairSuccess||[]).includes(t))out.add(t)}}
 for(const t of record?.repairAttempts||[])if(Number.isFinite(t)&&t>=0&&t<duration&&!(record?.repairSuccess||[]).includes(t))out.add(t);
 return [...out].sort((a,b)=>a-b);
}
function validRepairRows(rows,start,end){return (rows||[]).filter(l=>Number.isFinite(l.t)&&l.t>=start&&l.t<end&&String(l.text||'').trim()&&!corruptAdText(l.text)).map(l=>({...l,end:Number.isFinite(l.end)?Math.min(end,l.end):null}));}
function mergeRepairLines(lines,replacements,start,end){
 const spanStart=Math.min(start,...replacements.map(l=>l.t)),spanEnd=Math.max(end,...replacements.map(l=>Number.isFinite(l.end)?l.end:l.t+5));
 return lines.filter(l=>{const le=Number.isFinite(l.end)?l.end:l.t+5;return l.t>=spanEnd||le<=spanStart}).concat(replacements).sort((a,b)=>a.t-b.t);
}
async function transcribeRepairChunk(job,id,key,decoded,channels,start,end,step){
 const rate=decoded.sampleRate,replacements=[],dict=knownNames(id);
   for(let p=start;p<end;p+=step){
    const q=Math.min(end,p+step),offset=p,limit=q,samples=new Float32Array(Math.ceil((limit-offset)*16000));
    for(let k=0;k<samples.length;k++){const pos=Math.min(decoded.length-1,Math.floor((offset+k/16000)*rate));for(const ch of channels)samples[k]+=ch[pos]/channels.length;}
    transcriptStatus(id,'Repairing transcript '+fmt(p)+'…');
    const lines=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Repair model timed out')),120000);const finish=(fn,v)=>{clearTimeout(timer);fn(v)};job.reject=e=>finish(reject,e);job.worker.onmessage=({data})=>{if(data.status)transcriptStatus(id,data.status);else if(data.error)finish(reject,Error(data.error));else finish(resolve,data.lines)};job.worker.onerror=()=>finish(reject,Error('Repair worker failed'));job.worker.postMessage({samples,offset},[samples.buffer])});
    if(job.cancelled||S.current!==id||key!==playbackAudioKey)throw Error('Repair cancelled');
    const valid=validRepairRows(lines,p,q);if(!valid.length||lines.some(l=>corruptAdText(l.text)||suspiciousTranscriptDuration(l))){return []}replacements.push(...valid);
   }
 return replacements.map(l=>l.text).join(' ').trim().split(/\s+/).length>=8?replacements.map(l=>({...l,text:repairTranscriptText(l.text,dict)})):[];
}
// Wide repair for damaged chunks: short slices come back blank from the
// speech model on speech-over-music sections (verified on the Amber Tuccaro
// episode: 15s/18s/22.5s windows return nothing, 30s windows transcribe), so
// each damaged 15s chunk is retried as ONE 30s window starting before the
// chunk (15s before for the first chunk of a run, 7.5s otherwise), keeping
// the lines that overlap the chunk.
async function transcribeRepairWide(job,id,key,decoded,channels,start,end,windowStart){
 const rate=decoded.sampleRate,dict=knownNames(id);
 const w0=Math.max(0,Math.min(windowStart,end-5)),w1=Math.min(decoded.duration,w0+30);
 const samples=new Float32Array(Math.ceil((w1-w0)*16000));
 for(let k=0;k<samples.length;k++){const pos=Math.min(decoded.length-1,Math.floor((w0+k/16000)*rate));for(const ch of channels)samples[k]+=ch[pos]/channels.length}
 transcriptStatus(id,'Repairing transcript '+fmt(start)+'…');
 const lines=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Repair model timed out')),120000);const finish=(fn,v)=>{clearTimeout(timer);fn(v)};job.reject=e=>finish(reject,e);job.worker.onmessage=({data})=>{if(data.status)transcriptStatus(id,data.status);else if(data.error)finish(reject,Error(data.error));else finish(resolve,data.lines)};job.worker.onerror=()=>finish(reject,Error('Repair worker failed'));job.worker.postMessage({samples,offset:w0},[samples.buffer])});
 if(job.cancelled||S.current!==id||key!==playbackAudioKey)throw Error('Repair cancelled');
 const kept=(lines||[]).filter(l=>Number.isFinite(l.t)&&String(l.text||'').trim()&&l.t<end&&(Number.isFinite(l.end)?l.end:l.t+5)>start&&!corruptAdText(l.text)&&!suspiciousTranscriptDuration(l));
 return kept.map(l=>l.text).join(' ').trim().split(/\s+/).filter(Boolean).length>=8?kept.map(l=>({...l,text:repairTranscriptText(l.text,dict)})):[];
}
async function repairTranscript(id,record,force=false){
 if(!record?.complete||record.audioKey!==playbackAudioKey||id!==S.current||!S.settings.adSkip)return false;
 const boundary=adBoundaryRepairChunks(record,adRanges);const chunks=[...new Set([...boundary,...transcriptRepairChunks(record)])].filter(t=>force||(record.repairRetryCounts?.[t]||0)<2||boundary.includes(t)&&!record.boundaryRepairAttempted?.includes(t));
 if(!chunks.length||transcriptJob||semanticJob)return false;
 const key=record.audioKey,job={id,record,cancelled:false};transcriptJob=job;let ctx;let mergedAny=false;
 while(!job.cancelled&&playbackBusy(id))await new Promise(r=>setTimeout(r,2000));
 try{
  transcriptStatus(id,'Repairing '+chunks.length+' damaged transcript sections…');
  const blob=await getBlob(id);if(!blob?.size||key!==String(S.downloads[id]?.date)+':'+blob.size)throw Error('Matching audio unavailable');
  const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC({sampleRate:16000});const decoded=await ctx.decodeAudioData(await blob.arrayBuffer()),rate=decoded.sampleRate,channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  job.worker=new Worker('./transcribe-worker.js?v=16',{type:'module'});
  record.repairAttempts??=[];record.repairSuccess??=[];record.repairRetryCounts??={};record.boundaryRepairAttempted??=[];
  let prevRepairStart=null;
  for(const start of chunks){
   while(!job.cancelled&&playbackBusy(id))await new Promise(r=>setTimeout(r,2000));
   if(job.cancelled||S.current!==id||key!==playbackAudioKey||!S.settings.adSkip)break;
   const end=Math.min(decoded.duration,start+15);let replacements=[];
   if(boundary.includes(start)){replacements=await transcribeRepairChunk(job,id,key,decoded,channels,start,end,5);prevRepairStart=null}
   else{const runStart=prevRepairStart==null||start!==prevRepairStart+15;replacements=await transcribeRepairWide(job,id,key,decoded,channels,start,end,runStart?start-15:start-7.5);prevRepairStart=start}
   if(!record.repairAttempts.includes(start))record.repairAttempts.push(start);record.repairRetryCounts[start]=(record.repairRetryCounts[start]||0)+1;if(boundary.includes(start)&&!record.boundaryRepairAttempted.includes(start))record.boundaryRepairAttempted.push(start);
   if(replacements.length&&replacements.map(l=>l.text).join(' ').split(/\s+/).length>=8){
    record.lines=mergeRepairLines(record.lines,replacements,start,end);mergedAny=true;if(!record.repairSuccess.includes(start))record.repairSuccess.push(start);
    if(record.semantic?.scores)for(const k of Object.keys(record.semantic.scores)){const [s,e]=k.split(':').map(Number);if(s<end+25&&e>start-25)delete record.semantic.scores[k]}
   }
   await putBlob(transcriptKey(id),record);setAdRecord(id,record);drawTranscript(id,record);
  }
 }catch(e){if(!job.cancelled&&S.current===id){adAnalysisStatus='Transcript repair incomplete: '+(e.message||e);adStatus()}}
 finally{if(mergedAny)invalidateMentions(id);job.worker?.terminate();if(ctx)try{await ctx.close()}catch{}if(transcriptJob===job)transcriptJob=null;if(S.current===id&&key===playbackAudioKey&&S.settings.adSkip){setAdRecord(id,record);analyzeSemantic(id,record)}if(adScanPending){adScanPending=false;if(S.settings.adSkip)autoPrepareAds(S.current)}prepQueue()}
 return true;
}
async function analyzeCompletedRecord(id,record,forceRepair=false){
 await loadUniversalProfile(id,record);
 if(S.current!==id||record.audioKey!==playbackAudioKey||!S.settings.adSkip)return;
 // The ad classifier goes first: Skip Ads becomes usable as soon as it
 // finishes, instead of waiting behind the whole repair queue. Repair
 // runs afterwards as a background chore; when it merges a section it
 // invalidates the classifier windows around the merge, and its own
 // completion pass re-scores just those — repaired text still ends up
 // fully classified, it just never blocks first availability. If either
 // engine is busy, the existing deferred-scan path retries the pipeline.
 const force=forceRepair||!!record.forceRepairOnce;delete record.forceRepairOnce;
 analyzeSemantic(id,record);
 if(semanticJob||transcriptJob){if(force)record.forceRepairOnce=true;adScanPending=true;return}
 repairTranscript(id,record,force);
}
// Auto-prepare: with the setting on, downloaded episodes are transcribed
// ahead of time — Up Next first, then newest — so opening one no longer
// starts a long wait. The runner only works while nothing is playing
// (the same memory-safety rule the rest of the analysis follows), one
// episode at a time; pressing play cancels the episode being prepared
// (finished chunks are saved, so it resumes later), and a prep that
// fails to complete stops the run instead of burning through the list.
// Exception, added after Ronald hit it: the NEXT episode (Up Next head,
// else next in the show) is also prepared DURING playback — otherwise
// it could never be ready in time. That job is anchored to the episode
// being listened to: resuming the same episode keeps it running,
// switching to a different episode cancels it, and if the playing
// episode's own deferred scan is waiting at a pause, prep yields.
let prepRunning=false,prepJobId=null,prepAnchorId=null;
function prepCandidates(){
 const seen=new Set(),out=[];
 const push=id=>{const e=S.episodes[id];if(e&&e.url&&S.downloads[id]&&!S.played[id]&&!seen.has(id)){seen.add(id);out.push(id)}};
 S.queue.forEach(push);
 Object.values(S.episodes).sort((a,b)=>(b.date||0)-(a.date||0)).forEach(e=>push(e.id));
 return out;
}
async function prepQueue(){
 if(prepRunning||!S.settings.autoPrepare)return;
 if(audio.src&&!audio.paused){prepNextDuringPlayback();return}
 prepRunning=true;
 try{
  for(const id of prepCandidates()){
   if(!S.settings.autoPrepare||(audio.src&&!audio.paused)||transcriptJob)break;
   const rec=await storedTranscript(id).catch(()=>null);
   if(rec?.complete&&rec.source==='AI-generated')continue;
   prepJobId=id;
   try{await generateTranscript(id,true,rec?.source==='AI-generated'?rec:null)}finally{prepJobId=null}
   const after=await storedTranscript(id).catch(()=>null);
   if(!after?.complete)break;
  }
 }finally{prepRunning=false}
}
function nextPrepTarget(){
 const ok=id=>{const e=S.episodes[id];return e&&e.url&&S.downloads[id]&&!S.played[id]&&id!==S.current?id:null};
 for(const id of S.queue){const hit=ok(id);if(hit)return hit}
 const cur=S.episodes[S.current];if(!cur)return null;
 const sibs=Object.values(S.episodes).filter(e=>e.show===cur.show).sort((a,b)=>(a.date||0)-(b.date||0));
 const idx=sibs.findIndex(e=>e.id===cur.id);
 for(let i=idx+1;i<sibs.length;i++){const hit=ok(sibs[i].id);if(hit)return hit}
 return null;
}
async function prepNextDuringPlayback(){
 if(prepRunning||!S.settings.autoPrepare||!audio.src||audio.paused)return;
 const id=nextPrepTarget();if(!id)return;
 const rec=await storedTranscript(id).catch(()=>null);
 if(rec?.complete&&rec.source==='AI-generated')return;
 if(prepRunning||transcriptJob||!audio.src||audio.paused)return;
 prepRunning=true;prepJobId=id;prepAnchorId=S.current;
 try{await generateTranscript(id,true,rec?.source==='AI-generated'?rec:null)}
 finally{prepRunning=false;prepJobId=null;prepAnchorId=null}
}
audio.addEventListener('pause',()=>{if(adScanPending&&prepJobId&&transcriptJob&&transcriptJob.id===prepJobId)cancelTranscript();prepQueue()});
audio.addEventListener('play',()=>{if(prepJobId&&transcriptJob&&transcriptJob.id===prepJobId&&transcriptJob.id!==S.current&&S.current!==prepAnchorId)cancelTranscript();prepNextDuringPlayback()});
async function retryTranscriptRepair(){const id=S.current,record=adRecord||await storedTranscript(id);if(!record?.complete||record.audioKey!==playbackAudioKey){toast('Prepare matching audio first');return}if(transcriptJob||semanticJob){toast('Finish current analysis before retrying');return}if(!transcriptRepairChunks(record).length&&!adBoundaryRepairChunks(record,adRanges).length){toast('No damaged transcript sections or ad boundary gaps found');return}closeModal();await analyzeCompletedRecord(id,record,true)}

function robustAdNarratives(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({...l,t:Number(l.t),text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const domain=/\b[a-z0-9-]+(?:\s*\.\s*|\s+dot\s+)(?:com|org|edu|net|co|io|fit|app|shop|store|health|me|tv|ai|biz|online|site|us|uk|ca)\b/;
 const action=/\b(?:start|begin|book|schedule|get started|go to|head to|visit|join|sign up|apply|learn more|download|use my link)\b/;
 const value=/\b(?:free (?:online |initial |virtual |personalized )?(?:visit|trial|consultation|assessment)|(?:just |only |starting at )?\$\s*\d+|no (?:credit card|insurance|account fees)|terms apply|percent off|cash bonus|free shipping)\b/;
 const benefit=/\b(?:prescription treatment|personalized care|licensed? provider|intake form|delivered (?:right )?to your door|makes it simple|access to|treatment is right for you|insurance necessary|without needing|save towards your goals|track your spending|direct deposit|account fees|savings rate|cash bonus|additional insurance|helps? you|designed to help|online consultation|online visit|career development|free trial|online store|workout plan)\b/;
 const question=/\b(?:is your|are you|do you|have you|does your|ready for|looking for|tired of|ever wonder|ever check|what if you)\b/;
 const continuation=/^(?:looking |feeling |getting |thinning |then in |having |struggling |a little |more |less )/;
 const sponsor=/\b(?:today's sponsor|this episode is sponsored|brought to you by|a message from our sponsor)\b/;
 const disclaimer=/\b(?:member fdic|terms (?:and conditions )?apply|offered through|not available in all states|results may vary|consult your provider|see website for details|eligibility requirements)\b/;
 const editorial=/\b(?:back to (?:the|our) (?:case|story|show)|welcome back|so once the .* called|police (?:report|said|found|investigating)|searched the|the detectives|the investigation|the victim|was actually murdered|was last seen)\b/;
 const bad=rows.map(x=>corruptAdText(x.text)),done=new Set(record?.completedChunks||[]),out=[];
 const endOf=i=>Number.isFinite(rows[i].end)&&rows[i].end>rows[i].t?Math.min(rows[i].end,rows[i+1]?.t??Infinity):rows[i+1]?.t;
 const covered=(s,e)=>{if(record?.complete)return true;for(let t=Math.floor(s/15)*15;t<e;t+=15)if(!done.has(t))return false;return true};
 for(let i=0;i<rows.length;i++){
  if(bad[i])continue;const x=rows[i].text;
  if(domain.test(x)&&action.test(x)){
   let hits=0,addresses=0,offer=value.test(x),start=-1,opening=-1;
   for(let j=i-1;j>=0&&rows[i].t-rows[j].t<=100;j--){
    const y=rows[j].text;if(bad[j]||domain.test(y)||sponsor.test(y)||rows[j+1].t-rows[j].t>18)break;
    if(editorial.test(y)){if(question.test(y)&&continuation.test(rows[j+1].text))opening=j+1;break}
    if(benefit.test(y)){hits++;start=j}if(/\b(?:you|your|my|our)\b/.test(y))addresses++;
    offer=offer||value.test(y);
    if(question.test(y)&&j<i-2&&hits>=3){opening=j;break}
   }
   if(opening>=0)start=opening;
   if(start<0||hits<3||addresses<2||!offer)continue;
   let last=i;
   for(let j=i+1;j<rows.length&&rows[j].t-rows[i].t<=18;j++){
    const y=rows[j].text;if(bad[j]||editorial.test(y)||sponsor.test(y))break;
    if(!(domain.test(y)||/^(?:for personalized|from .* to |that's|that is|again|visit|learn more)/.test(y)||disclaimer.test(y)))break;last=j;
   }
   const end=endOf(last);if(Number.isFinite(end)&&end-rows[start].t>=20&&end-rows[start].t<=120&&covered(rows[start].t,end))out.push({start:rows[start].t,end,reason:'Promotional benefits and offer with destination (transcript-tolerant)',confidence:'High'});
   i=last;
  }else if(sponsor.test(x)){
   let last=i,hits=0,disclosed=false;
   for(let j=i+1;j<rows.length&&rows[j].t-rows[i].t<=110;j++){
    const y=rows[j].text;if(bad[j]||editorial.test(y)||sponsor.test(y)||rows[j].t-rows[j-1].t>20)break;
    if(benefit.test(y)||value.test(y))hits++;
    if(disclaimer.test(y)){disclosed=true;last=j}
    else if(benefit.test(y)||action.test(y)||value.test(y)||domain.test(y))last=j;
   }
   const end=endOf(last);if(hits>=3&&disclosed&&Number.isFinite(end)&&end-rows[i].t>=15&&end-rows[i].t<=120&&covered(rows[i].t,end))out.push({start:rows[i].t,end,reason:'Explicit sponsorship with benefits and closing disclosure',confidence:'High'});
  }
 }
 return out;
}

function offerNarratives(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({...l,t:Number(l.t),text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const link=/\b([a-z0-9-]+)(?:\s*\.\s*|\s+dot\s+)(?:com|org|edu|net|co|io|fit|app|shop|store|health|me|tv|ai|biz|online|site|us|uk|ca)\b/;
 const action=/\b(?:go to|head to|visit|join at|sign up|use (?:my|our|the|this) link|get started|learn more|download|shop at|try)\b/;
 const offer=/\b(?:free (?:\w+ ){0,3}trial|no credit card|(?:\$|dollars? )[0-9]+|[0-9]+ (?:dollars?|percent) (?:a day|off)|first month|promo code|discount|limited.time|start your free)\b/;
 const benefits=/\b(?:launch|start selling|online store|storefront|business tasks|helps? (?:you|me|with)|coach|workout plan|planned for you|guesswork|quick quiz|perfect plan|time saving|save time|without needing|personalized|easier|simple steps|your business|your goals|your savings|products|customers|subscription|support|assistant|financial goals)\b/;
 const opener=/^(?:when (?:the )?holiday shopping season|when (?:the )?holidays|do me a favor|put (?:all )?(?:five|ten) fingers up|ever (?:check|wonder|feel|notice)|have you ever|are you tired|imagine|if you're looking|in my world)\b/;
 const editorial=/\b(?:there(?:'s| are) (?:\w+ )?major theories|search the (?:cave|area)|call off the search|back to (?:the|our) (?:case|story|show)|welcome back|the detectives (?:found|said|went)|the police (?:found|said|went))\b/;
 const out=[],done=new Set(record?.completedChunks||[]);
 for(let i=0;i<rows.length;i++){
  const row=rows[i],m=row.text.match(link);if(!m||!action.test(row.text))continue;
  const brand=m[1];let close=i,offerSeen=offer.test(row.text);
  for(let k=i+1;k<rows.length&&rows[k].t-row.t<=18;k++){const x=rows[k];if(editorial.test(x.text)||opener.test(x.text))break;const lm=x.text.match(link);if(lm&&lm[1]!==brand)break;if(!((lm&&lm[1]===brand)||offer.test(x.text)||/^(?:that's|that is|plan[.!]?$|use (?:my|our|this) link)/.test(x.text)))break;close=k;offerSeen=offerSeen||offer.test(x.text)}
  let start=-1,hits=0,addresses=0,mentions=0,opening=-1;
  for(let j=i-1;j>=0&&row.t-rows[j].t<=110;j--){const x=rows[j];if(editorial.test(x.text)||rows[j+1].t-x.t>22||link.test(x.text))break;if(benefits.test(x.text)){hits++;start=j}if(x.text.includes(brand)){mentions++;start=j}if(/\b(?:you|your|my|our|i|we)\b/.test(x.text))addresses++;if(opener.test(x.text)){opening=j;if(/^put (?:all )?(?:five|ten) fingers/.test(x.text)&&j>0&&/^do me a favor/.test(rows[j-1].text)&&x.t-rows[j-1].t<=3)opening=j-1;break}}
  if(opening<0||hits<3||addresses<2||(!offerSeen&&mentions<3))continue;
  start=opening;const next=rows[close+1],last=rows[close];let end=Number.isFinite(last.end)?last.end:next?.t;if(next&&(editorial.test(next.text)||opener.test(next.text))&&next.t-last.t<=9)end=next.t;
  if(!Number.isFinite(end)||end-rows[start].t<20||end-rows[start].t>130)continue;
  let covered=!!record?.complete;if(!covered){covered=true;for(let t=Math.floor(rows[start].t/15)*15;t<end;t+=15)if(!done.has(t))covered=false}
  if(covered)out.push({start:rows[start].t,end,reason:'Promotional narrative with offer and destination',confidence:'High'});i=close;
 }return out;
}

function serviceAdBlocks(record){
 const rows=(record?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t))&&l.text).map(l=>({...l,t:Number(l.t),text:l.text.toLowerCase().replace(/[’‘]/g,"'")})).sort((a,b)=>a.t-b.t);
 const url=/\b[a-z0-9-]+(?:\s*\.\s*|\s+dot\s+)(?:com|org|edu|net|co|io)\b/;
 const cta=/\b(?:get started|join|sign up|enroll|apply|learn more|visit|head to|go to|download|try|find out more|start today)\b/;
 const benefit=/\b(?:degree programs?|online education|student support|financial aid|tutoring|career development|reach your goals|set yourself up|practical career|designed to help|customiz\w*|dashboard|alerts|subscription management|cancel|consolidat\w*|helps? (?:you|find|lower)|save money|financial goals|free shipping|customers|products|offers?|delivered|no long phone calls|regain full control|ideal fit|your savings)\b/;
 const opener=/^(?:knowledge is power|ever (?:check|wonder|notice|feel|find)|have you ever|in my world|with the holidays|are you tired|imagine|do you ever)\b/;
 const back=/\b(?:when the (?:woman|man) comes out|back to (?:the|our) (?:case|story|show)|welcome back|fast forward|search warrant|the police (?:then|had|asked|found)|detectives (?:then|had|found))\b/;
 const editorial=/\b(?:walks? into a bar|orders? a drink|fireplace|draw (?:any )?attention|you know what i'm saying)\b/;
 const out=[],done=new Set(record?.completedChunks||[]),scores=Object.entries(record?.semantic?.scores||{}).map(([k,v])=>({start:Number(k.split(':')[0]),end:Number(k.split(':')[1]),v}));
 for(let i=0;i<rows.length;i++){
  const line=rows[i];if(!url.test(line.text)||!cta.test(line.text))continue;
  let start=i,hits=0,addresses=0,opening=-1;
  for(let j=i-1;j>=0&&line.t-rows[j].t<=90;j--){
   const row=rows[j];if(back.test(row.text)||editorial.test(row.text)||url.test(row.text)||rows[j+1].t-row.t>22)break;
   if(benefit.test(row.text)){hits++;start=j}
   if(/\b(?:you|your|users|students|customers)\b/.test(row.text))addresses++;
   if(opener.test(row.text)){opening=j;break}
  }
  if(opening>=0)start=opening;
  const ai=scores.filter(s=>s.end>rows[start].t&&s.start<line.t).map(s=>s.v);
  const corroborated=ai.some(s=>s>=.70);
  if(hits<3||addresses<2||(!corroborated&&hits<5))continue;
  let end=Number.isFinite(line.end)?line.end:rows[i+1]?.t;
  for(let k=i+1;k<rows.length&&rows[k].t-line.t<=12;k++){
   const row=rows[k];if(back.test(row.text)||opener.test(row.text)||!(/^(?:that's|that is|\(gentle music\)|\[music\])/.test(row.text)||url.test(row.text)))break;
   end=Number.isFinite(row.end)?row.end:rows[k+1]?.t??end;
  }
  if(!Number.isFinite(end)||end-rows[start].t<15||end-rows[start].t>115)continue;
  let covered=!!record?.complete;if(!covered){covered=true;for(let t=Math.floor(rows[start].t/15)*15;t<end;t+=15)if(!done.has(t))covered=false}
  if(covered)out.push({start:rows[start].t,end,reason:'Service promotion: benefits, direct call to action'+(corroborated?' and AI evidence':''),confidence:'High'});
 }
 return out;
}


let metadataAdTask=null;
function metadataRanges(id){return metadataRanges.cache?.id===id?metadataRanges.cache.ranges:[]}
async function loadMetadataAds(id){
 const e=S.episodes[id],U=window.PodFlowUniversal;if(!e||!U?.chapterAds)return metadataRanges(id);
 if(metadataRanges.cache?.id===id&&metadataRanges.cache.complete)return metadataRanges.cache.ranges;
 if(metadataAdTask?.id===id)return metadataAdTask.promise;
 const task={id};metadataAdTask=task;
 task.promise=(async()=>{let ranges=[];
  try{ranges=[...U.notesAds(e.notes,e.length||0)]}catch{}
  metadataRanges.cache={id,ranges,complete:!e.chapters};
  if(e.chapters){try{const j=JSON.parse(await fetchText(e.chapters));const list=Array.isArray(j)?j:j.chapters||[];ranges=[...ranges,...U.chapterAds(list,e.length||0)].sort((a,b)=>a.start-b.start)}catch{}metadataRanges.cache={id,ranges,complete:true}}
  if(metadataAdTask===task)metadataAdTask=null;
  if(S.current===id&&S.settings.adSkip&&adRecord)setAdRecord(id,adRecord);
  return metadataRanges.cache?.id===id?metadataRanges.cache.ranges:[];
 })();
 return task.promise;
}
let universalProfile=null,universalMatches=[],universalStatus='Waiting for audio',universalTask=null;
async function loadUniversalProfile(id,record,decoded=null){
 const key=playbackAudioKey;if(!key||id!==S.current||!window.PodFlowUniversal)return;
 if(universalProfile?.audioKey===key&&universalProfile?.id===id&&universalProfile?.version===2)return;
 if(universalTask?.id===id&&universalTask.key===key)return universalTask.promise;
 const task={id,key};universalTask=task;
 task.promise=(async()=>{let ctx;try{
 universalStatus='Reading acoustic profile…';adStatus();
 let profile=await getBlob('acoustic:'+id);
 if(profile?.audioKey!==key||profile?.version!==2||!profile?.fine?.length){while(playbackBusy(id)&&universalTask===task)await new Promise(r=>setTimeout(r,2000));if(S.current!==id||playbackAudioKey!==key||universalTask!==task)return;if(!decoded){const blob=await getBlob(id);if(!blob?.size)throw Error('Matching audio unavailable');const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC({sampleRate:16000});decoded=await ctx.decodeAudioData(await blob.arrayBuffer())}profile={...PodFlowUniversal.acousticProfile(decoded),audioKey:key,id};await putBlob('acoustic:'+id,profile)}
 if(S.current!==id||playbackAudioKey!==key||universalTask!==task)return;
 universalProfile=profile;universalMatches=PodFlowUniversal.fingerprints(profile,(S.audioAdLibrary||[]).filter(x=>x.audioKey!==key));universalStatus='Acoustic analysis complete · 100ms boundary profile · '+universalMatches.length+' recurring matches';
 if(S.settings.adSkip)setAdRecord(id,adRecord||record);
 }catch(e){if(S.current===id&&playbackAudioKey===key){universalStatus='Acoustic analysis unavailable: '+(e.message||e);adStatus()}}finally{if(ctx)try{await ctx.close()}catch{}if(universalTask===task)universalTask=null}})();return task.promise;
}
function rememberAudioAd(id,start,end){if(id!==S.current||universalProfile?.audioKey!==playbackAudioKey||!window.PodFlowUniversal)return;const frames=PodFlowUniversal.signature(universalProfile,start,end);if(frames.length<24||frames.length>360)return;S.audioAdLibrary??=[];S.audioAdLibrary.push({audioKey:playbackAudioKey,frames});S.audioAdLibrary=S.audioAdLibrary.slice(-20);save()}
function feedbackFor(id){return (S.adRejected?.[id]||[]).filter(x=>x.audioKey===playbackAudioKey)}
function reportFalseAd(){if(!adUndo||adUndo.id!==S.current||!playbackAudioKey){toast('No recent skip to correct');return}const r={...adUndo,audioKey:playbackAudioKey};S.adRejected??={};(S.adRejected[S.current]??=[]).push(r);save();undoCommercial();setAdRecord(S.current,adRecord);closeModal();toast('Saved as podcast content for this recording')}
function editAdBoundary(start,end){if(!playbackAudioKey)return;modal('<h2>Correct commercial boundaries</h2><p>Enter exact playback times in seconds or mm:ss. This replaces the detected range for this recording.</p><label>Start <input id="adEditStart" value="'+start.toFixed(2)+'"></label><label>End <input id="adEditEnd" value="'+end.toFixed(2)+'"></label><button class="primary" onclick="saveAdBoundary('+start+','+end+')">Save correction and learn audio</button><button onclick="commercialOptions()">Cancel</button>')}
function saveAdBoundary(oldStart,oldEnd){const parse=v=>{const parts=v.trim().split(':');return parts.every(x=>x.trim()&&Number.isFinite(Number(x))&&Number(x)>=0)?parts.reduce((n,p)=>n*60+Number(p),0):NaN};const start=parse($('adEditStart').value),end=parse($('adEditEnd').value),id=S.current;if(!playbackAudioKey||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>(audio.duration||S.episodes[id]?.length||0)){toast('Enter valid start and end times');return}S.adCorrections??={};S.adCorrections[id]=(S.adCorrections[id]||[]).filter(x=>x.audioKey!==playbackAudioKey||x.end<=oldStart||x.start>=oldEnd);S.adCorrections[id].push({start,end,audioKey:playbackAudioKey,reason:'Marked by you'});S.adRejected??={};(S.adRejected[id]??=[]).push({start:oldStart,end:oldEnd,audioKey:playbackAudioKey});rememberAd(id,start,end);rememberAudioAd(id,start,end);save();setAdRecord(id,adRecord);commercialOptions()}
function confirmAdRange(start,end){if(!playbackAudioKey)return;rememberAd(S.current,start,end);rememberAudioAd(S.current,start,end);toast('Confirmed advertisement saved to learning library');commercialOptions()}

function changeAdSensitivity(value){S.settings.adSensitivity=value;save();if(adRecord&&adEpisode===S.current)setAdRecord(S.current,adRecord);commercialOptions()}
function syncNativeCommercials(){if(!audio.nativeSkips)return;const ranges=[...(S.settings.adSkip&&adEpisode===S.current?adRanges.filter(r=>!(adBypass?.id===S.current&&r.start===adBypass.start)).map(r=>({...r,kind:'ad'})):[]),...(S.settings.silenceTrim&&silenceEpisode===S.current?silenceRanges.map(r=>({...r,kind:'silence'})):[])];audio.nativeSkips(ranges)}

function adStatus(){const live=$('adLiveStatus');if(live)live.textContent=adAnalysisStatus+' · '+universalStatus+' · '+semanticStatus+' · '+adProgress+'% · '+adRanges.length+' verified / '+adCandidates.length+' candidate breaks';const list=$('adLiveRanges');if(list)list.innerHTML=adRanges.length?adRanges.map(r=>'<p>'+fmt(r.start)+'–'+fmt(r.end)+' · '+esc(r.reason||'Commercial')+'</p>').join(''):adCandidates.length?'<p>Candidate breaks exist, but the recording is not verified. Automatic skipping is blocked.</p>':'<p>No verified breaks yet.</p>';const el=$('adStatus');if(!el)return;el.hidden=!S.settings.adSkip||!S.current;el.textContent=transcriptJob?.id===S.current?'✦ Analyzing '+adProgress+'% · '+adRanges.length+' breaks':adEpisode===S.current&&adRanges.length?'✦ Ad skip on · '+adRanges.length+' detected break'+(adRanges.length===1?'':'s'):'✦ Ad skip on · '+(semanticJob?.id===S.current?semanticStatus:semanticStatus.startsWith('AI classifier unavailable')?semanticStatus:adAnalysisStatus);const undo=$('adUndo');if(undo)undo.hidden=!(adUndo?.id===S.current);drawSmartTimeline()}
function setAdRecord(id,record){if(id!==S.current)return;adEpisode=id;adRecord=record;adProgress=record?.complete?100:Math.min(99,Math.floor((record?.completedChunks?.length||0)*15/Math.max(1,record?.duration||S.episodes[id]?.length||Infinity)*100));const legacy=[...detectCommercials(record),...nonprofitAds(record)].map(r=>({...r,confidence:r.reason==='Sponsor and return cues'?'High':'Medium'}));const base=[...legacy.filter(r=>S.settings.adSensitivity!=='conservative'||r.confidence==='High'),...contextualAds(record,id),...promotionalAds(record),...metadataRanges(id),...manualRanges(id).map(r=>({...r,confidence:'Manual'}))];const U=window.PodFlowUniversal;const fused=U&&record?U.fuse(record,semanticWindows(record),universalProfile,S.settings.adSensitivity||'balanced'):[];let combined=continuityAdRanges(extendAdDisclosures(joinCommercialBreaks([...base,...solutionPromotions(record,base),...semanticRanges(record),...serviceAdBlocks(record),...offerNarratives(record),...robustAdNarratives(record),...brandAwarenessAds(record,S.settings.adSensitivity||'balanced'),...fused,...universalMatches],record),record),record);const refined=U?U.refine(combined.filter(r=>r.confidence!=='Manual'&&r.reason!=='Marked by you'),record,universalProfile):combined;const connected=inferredAdBridges(refined,record,S.settings.adSensitivity||'balanced');const repeated=repeatAdBlocks(record,[...connected,...manualRanges(id).map(r=>({...r,confidence:'Manual'}))],S.settings.adSensitivity||'balanced');const joined=joinSponsorIntroductions(adjacentBrandBreaks(mergeAdRanges([...connected,...repeated]),record),record);const precise=U?.refineStarts?U.refineStarts(joined,record,universalProfile,S.settings.adSensitivity||'balanced'):joined;adCandidates=U?U.applyFeedback(U.reconcileRetail(U.wholeBreaks(precise,record,universalProfile,S.settings.adSensitivity),record),manualRanges(id),feedbackFor(id)):precise;adRanges=record&&playbackAudioKey&&record.audioKey===playbackAudioKey?adCandidates:manualRanges(id);syncNativeCommercials();if(record&&(!playbackAudioKey||record.audioKey!==playbackAudioKey)){adAnalysisStatus='Transcript audio not verified — regenerate from download';adStatus();drawSmartTimeline();return;}adAnalysisStatus=record?.complete?(adRanges.length?'Analysis complete':'Analysis complete — no ads detected'):record?.completedChunks?.length?'Analyzed '+fmt(record.completedChunks.length*15)+' of audio':'Waiting for timed transcript';adStatus();drawSmartTimeline()}
async function prepareAdScan(id=S.current,force=false){if(!S.settings.adSkip||!id||!S.episodes[id])return;if(!playbackAudioKey){adGeneration++;adEpisode=id;adRecord=null;adRanges=[];adCandidates=[];adProgress=0;adAnalysisStatus='Waiting for matching audio — tap Prepare matching audio and analyze';syncNativeCommercials();adStatus();drawSmartTimeline();return;}const token=++adGeneration;adEpisode=id;adRecord=null;adProgress=0;adRanges=manualRanges(id);adAnalysisStatus='Checking actual audio transcript…';adStatus();let rec=transcriptJob?.id===id?transcriptJob.record:await storedTranscript(id);if(token!==adGeneration||S.current!==id||!S.settings.adSkip)return;
if(rec?.source!=='AI-generated'||rec.audioKey!==playbackAudioKey)rec=null;// Matching recording identity is authoritative; feed/player duration estimates can differ.
if(force&&transcriptJob?.id!==id)rec=null;if(rec?.complete&&new Set((rec.lines||[]).filter(l=>l.t!=null).map(l=>l.t)).size<2)rec=null;
loadMetadataAds(id);setAdRecord(id,rec);if(rec?.complete){if(playbackBusy(id)){adScanPending=true;adAnalysisStatus='Ad analysis waits for a pause in playback, so listening is never interrupted.';adStatus()}else await analyzeCompletedRecord(id,rec)}else if(navigator.onLine!==false||S.downloads[id]){adAnalysisStatus='Analyzing actual audio…';if(!transcriptJob)await generateTranscript(id,true,rec);else if(transcriptJob.id!==id)adScanPending=true}else if(!rec?.complete)adAnalysisStatus='Offline — audio or speech model required';adStatus()}
function toggleAdSkip(){S.settings.adSkip=!S.settings.adSkip;save();adGeneration++;adBypass=null;if(S.settings.adSkip){toast('AI-assisted commercial skipping enabled.');autoPrepareAds(S.current)}else{clearAdDownloadRetry();stopSemantic();adRanges=[];syncNativeCommercials();adStatus();toast('Commercial skipping disabled.')}render()}
// Bounded history stored with the episode and the specific audio recording.
function logCommercialSeek(engine,status,start,end,from,landed=null){
 const history=S.commercialSeekHistory||[];
 history.push({id:S.current,audioKey:playbackAudioKey,at:Date.now(),engine,status,start,end,from,landed});
 S.commercialSeekHistory=history.slice(-60);
 save();
}
let pendingCommercialSeek=null;
audio.addEventListener('seeked',()=>{
 const p=pendingCommercialSeek;
 pendingCommercialSeek=null;
 if(!p||p.id!==S.current||p.src!==audio.src)return;
 const actual=audio.currentTime;
 logCommercialSeek('web',Math.abs(actual-p.end)<=1?'landed':'different landing',p.start,p.end,p.from,actual);
});
function maybeSkipCommercial(){if(!S.settings.adSkip||audio.paused||audio.seeking||adEpisode!==S.current||!Number.isFinite(audio.duration))return;const t=audio.currentTime;if(adBypass&&adBypass.id===S.current){if(t>=adBypass.start-1&&t<adBypass.end)return;adBypass=null}const r=adRanges.find(r=>t>=r.start&&t<r.end-1&&r.end<audio.duration);if(!r)return;adUndo={id:S.current,start:r.start,end:r.end};pendingCommercialSeek={...r,id:S.current,src:audio.src,from:t};logCommercialSeek('web','requested',r.start,r.end,t);audio.currentTime=r.end;statSkip('ad',r.end-t);persistPosition();adStatus();toast('Skipped likely commercial · '+fmt(r.end-r.start))}
function undoCommercial(){if(!adUndo||adUndo.id!==S.current)return;adBypass={...adUndo};syncNativeCommercials();audio.currentTime=adUndo.start;adUndo=null;resetListeningClock();adStatus();persistPosition();toast('Commercial restored. This break will play normally.')}
let diagnosticRecord=null,diagnosticEpisode=null;
async function exportAdDiagnostics(){const id=S.current;if(!id)return;diagnosticEpisode=id;diagnosticRecord=adEpisode===id&&adRecord?adRecord:await storedTranscript(id);if(S.current!==id)return;const t=Math.floor(audio.currentTime||0);modal('<h2>Commercial analysis report</h2><p class="muted">Choose a timestamp to inspect the actual transcript around a missed commercial. Copy the report into ChatGPT, or select its text manually.</p><label>Commercial timestamp (minutes:seconds)<input id="adDiagTime" value="'+esc(fmt(t))+'" onchange="refreshAdDiagnostics()"></label><div class="toolbar"><button class="primary" onclick="refreshAdDiagnostics()">Show transcript</button><button onclick="copyAdDiagnostics()">Copy report</button></div><textarea id="adDiagText" readonly rows="14" style="width:100%;box-sizing:border-box;font-size:14px;user-select:text;-webkit-user-select:text"></textarea><p id="adDiagFeedback" role="status"></p><button onclick="commercialOptions()">Back to commercial settings</button>');refreshAdDiagnostics()}
function refreshAdDiagnostics(){const input=$('adDiagTime'),box=$('adDiagText');if(!input||!box)return;const parts=input.value.trim().split(':');if(parts.some(p=>!p.trim()||!Number.isFinite(Number(p))||Number(p)<0)||parts.length>3){$('adDiagFeedback').textContent='Enter a timestamp such as 18:15.';return}const t=parts.reduce((n,p)=>n*60+Number(p),0),id=diagnosticEpisode,r=diagnosticRecord;const lines=(r?.lines||[]).filter(l=>l.t!=null&&Number.isFinite(Number(l.t)));const windowLines=lines.filter(l=>Number(l.t)>=Math.max(0,t-60)&&Number(l.t)<=t+150);const done=new Set(r?.completedChunks||[]);let missing=[];for(let p=Math.floor(Math.max(0,t-60)/15)*15;p<=t+150&&p<(r?.duration||Infinity);p+=15)if(!done.has(p))missing.push(fmt(p));box.value=['PodFlow commercial analysis','Detection engine: '+APP_VERSION,'Brand-awareness candidates: '+JSON.stringify(brandAwarenessAds(r,S.settings.adSensitivity||'balanced')),'Episode: '+(S.episodes[id]?.title||''),'Podcast: '+(S.shows[S.episodes[id]?.show]?.title||''),'Target: '+fmt(t),'Audio duration: '+fmt(S.episodes[id]?.length),'Downloaded: '+!!S.downloads[id],'Playback source: '+(playbackAudioKey?'Downloaded audio':'Stream / not verified'),'Download error: '+(downloadErrors.get(id)||'None'),'Download transport: '+audioDownloadTransport,'Native download available: '+nativeDownloadAvailable(),'Download in progress: '+downloadJobs.has(id),'Transcript matches playback: '+!!(playbackAudioKey&&r?.audioKey===playbackAudioKey),'Ad skip enabled: '+S.settings.adSkip,'Sensitivity: '+(S.settings.adSensitivity||'balanced'),'Status: '+adAnalysisStatus,'Progress: '+adProgress+'%','Transcript source: '+(r?.source||'None'),'Transcript marked complete: '+!!r?.complete,'Transcript duration: '+fmt(r?.duration),'Total timestamped lines: '+lines.length,'Corrupted transcript lines: '+lines.filter(x=>corruptAdText(x.text)).length,'Transcript repair attempted chunks: '+JSON.stringify(r?.repairAttempts||[]),'Transcript repair successful chunks: '+JSON.stringify(r?.repairSuccess||[]),'Unresolved repair chunks: '+JSON.stringify(transcriptRepairChunks(r)),'Ad boundary repair chunks: '+JSON.stringify(adBoundaryRepairChunks(r,adRanges)),'Ad boundary repair attempted: '+JSON.stringify(r?.boundaryRepairAttempted||[]),'Suspicious transcript durations: '+JSON.stringify(lines.filter(suspiciousTranscriptDuration).map(l=>({t:l.t,end:l.end,text:l.text}))),'Exact nearby timestamps: '+JSON.stringify(windowLines.map(l=>({t:l.t,end:l.end}))),'Completed audio chunks: '+done.size,'Missing chunk markers near target: '+(missing.join(', ')||'None'),'Detected ranges: '+JSON.stringify(adRanges),'Candidate ranges: '+JSON.stringify(adCandidates),'Creator metadata ranges: '+JSON.stringify(metadataRanges(id)),'AI classifier: '+semanticStatus,'Acoustic analysis: '+universalStatus,'Acoustic profile version: '+(universalProfile?.version||0),'Acoustic boundary adjustments: '+JSON.stringify(adRanges.filter(x=>x.acousticBoundary).map(x=>({start:x.start,end:x.end,...x.acousticBoundary}))),'Learned audio signatures: '+(S.audioAdLibrary||[]).length,'AI passages scored: '+Object.keys(r?.semantic?.scores||{}).length,'AI highest scores: '+JSON.stringify(Object.entries(r?.semantic?.scores||{}).sort((a,b)=>b[1]-a[1]).slice(0,12)),'Verified skip range at target: '+JSON.stringify(adRanges.find(x=>t>=x.start&&t<x.end)||null),'Recorded skip attempts and landings: '+JSON.stringify((S.commercialSeekHistory||[]).filter(x=>x.id===id&&x.audioKey===playbackAudioKey)),'Native engine: '+!!audio.nativeSkips,'Playback position: '+fmt(audio.currentTime),'','Transcript around '+fmt(t)+':',...windowLines.map(l=>'['+fmt(l.t)+'] '+l.text),...(windowLines.length?[]:['NO TRANSCRIPT LINES IN THIS WINDOW'])].join('\n');$('adDiagFeedback').textContent=windowLines.length+' transcript lines found near '+fmt(t)+'.'}
async function copyAdDiagnostics(){const box=$('adDiagText');if(!box)return;try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(box.value);$('adDiagFeedback').textContent='Copied. Paste the report into ChatGPT.';return}}catch{}box.focus();box.select();box.setSelectionRange(0,box.value.length);try{if(document.execCommand('copy')){$('adDiagFeedback').textContent='Copied. Paste the report into ChatGPT.';return}}catch{}$('adDiagFeedback').textContent='Report selected. Use the iPhone Copy menu, or take screenshots.'}

function addCommercialByTime(){
 if(!S.current||!playbackAudioKey){toast('Download and open matching audio first');return}
 const id=S.current,key=playbackAudioKey;
 modal('<h2>Add missed commercial</h2><p>Enter the exact start and end from listening. Only this recording will be corrected.</p><label>Start (mm:ss)<input id="missedStart" value="'+fmt(audio.currentTime)+'"></label><label>End (mm:ss)<input id="missedEnd" value="'+fmt(Math.min(audio.duration||Infinity,audio.currentTime+60))+'"></label><button class="primary" onclick="saveMissedCommercial()">Save commercial and learn</button>');
 missedCommercialContext={id,key};
}
let missedCommercialContext=null;
function saveMissedCommercial(){
 const ctx=missedCommercialContext,id=S.current;
 if(!ctx||ctx.id!==id||ctx.key!==playbackAudioKey){toast('Recording changed; reopen commercial settings');return}
 const parse=s=>{const p=s.trim().split(':');return p.length<=3&&p.every(x=>x.trim()&&Number.isFinite(Number(x))&&Number(x)>=0)?p.reduce((n,x)=>n*60+Number(x),0):NaN};
 const start=parse($('missedStart').value),end=parse($('missedEnd').value);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>audio.duration){toast('Enter valid start and end times');return}
 S.adCorrections??={};const old=(S.adCorrections[id]||[]).filter(x=>x.audioKey===playbackAudioKey&&x.end>=start&&x.start<=end);const s=Math.min(start,...old.map(x=>x.start)),e=Math.max(end,...old.map(x=>x.end));
 S.adCorrections[id]=(S.adCorrections[id]||[]).filter(x=>!old.includes(x));S.adCorrections[id].push({start:s,end:e,audioKey:playbackAudioKey,reason:'Marked by you'});rememberAd(id,s,e);rememberAudioAd(id,s,e);save();setAdRecord(id,adRecord);closeModal();toast('Missed commercial saved');
}

function commercialOptions(){modal('<h2>AI commercial skipping</h2><p class="muted">Uses actual episode audio, AI speech recognition, a local language classification model and advertising cues. New episodes are automatically prepared for analysis when skipping is enabled. Download and reopen the episode for verified ad timing. Streaming and saved transcripts may contain different ads. Uses contextual cue scoring and recurring transcript fingerprints from your manual marks. Confidence is a heuristic, not a calibrated probability.</p><div class="settings section episode-options"><button class="primary" onclick="closeModal();toggleAdSkip()">'+(S.settings.adSkip?'Turn commercial skipping off':'Turn commercial skipping on')+'</button><label><input type="checkbox" onchange="S.settings.prepareBeforePlay=this.checked;save()" '+(S.settings.prepareBeforePlay!==false?'checked':'')+'> Check the full episode for commercials before playback</label><button onclick="preAnalyzeCommercials(false)">Analyze / rescan episode</button><button onclick="closeModal();openTranscript()">View transcript and analysis progress</button><button onclick="retryTranscriptRepair()">Retry corrupted transcript sections</button><button onclick="preAnalyzeCommercials(true)">Regenerate transcript from matching audio</button><button onclick="exportAdDiagnostics()">View / copy ad analysis report</button><label>Detection sensitivity <select onchange="changeAdSensitivity(this.value)">'+['conservative','balanced','aggressive'].map(v=>'<option value="'+v+'" '+((S.settings.adSensitivity||'balanced')===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><p id="adLiveStatus" role="status" class="muted">'+esc(adAnalysisStatus)+' · '+esc(universalStatus)+' · '+esc(semanticStatus)+' · '+adProgress+'% · '+adRanges.length+' verified / '+adCandidates.length+' candidate breaks</p><div id="adLiveRanges"></div><button onclick="autoPrepareAds(S.current)">Retry audio download / prepare matching audio</button><button onclick="reportFalseAd()">Last skip was not a commercial</button><button onclick="addCommercialByTime()">Add missed commercial by time</button><button onclick="markCommercialStart()">Mark commercial start</button><button onclick="markCommercialEnd()">Mark commercial end</button><p class="muted">'+(manualAdStart?.id===S.current?'Start marked at '+fmt(manualAdStart.start):'No commercial start marked')+'</p>'+((adEpisode===S.current&&adRanges.length)?adRanges.map(r=>'<div class="section"><p>'+esc(r.confidence||'Manual')+' · '+esc(r.reason||'Likely ad')+' · '+fmt(r.start)+'–'+fmt(r.end)+'</p><button onclick="closeModal();audio.currentTime='+r.start+'">Preview start</button><button onclick="editAdBoundary('+r.start+','+r.end+')">Correct boundaries</button><button onclick="confirmAdRange('+r.start+','+r.end+')">Confirm ad / learn</button></div>').join(''):'<p class="muted">No detected breaks yet. '+esc(adAnalysisStatus)+'</p>')+'</div>')}

let offlineReady=false,offlineChecking=false,offlineRefreshPending=false,offlineRefreshRunning=false,offlineStats={transcripts:null,protected:null,usage:null};
function offlineDashboard(){const ids=Object.keys(S.downloads),seconds=ids.reduce((n,id)=>n+Math.max(0,(S.episodes[id]?.length||0)-(S.positions[id]||0)),0),bytes=ids.reduce((n,id)=>n+(S.downloads[id]?.size||0),0);return '<section class="offline-panel"><div class="offline-heading"><div><span class="offline-kicker">✈ TAKE YOUR PODCASTS ANYWHERE</span><h2>'+(navigator.onLine===false?'Offline mode':'Offline listening')+'</h2></div><span class="offline-state">'+(offlineReady?'✓ App saved':'App cache '+(offlineChecking?'checking…':'not verified'))+'</span></div><div class="offline-metrics"><div><strong>'+ids.length+'</strong><small>Downloads</small></div><div><strong>'+Math.floor(seconds/3600)+'h '+Math.floor(seconds/60%60)+'m</strong><small>Remaining audio*</small></div><div><strong>'+(bytes/1048576).toFixed(0)+' MB</strong><small>Audio storage</small></div><div><strong>'+(offlineStats.transcripts??'—')+'</strong><small>Saved transcripts</small></div></div><p class="offline-note">'+(navigator.onLine===false?'No internet needed for saved episodes.':'Download episodes before leaving coverage.')+' *Based on known episode durations.</p><div class="offline-actions"><button onclick="goDownloads()">↓ Downloads</button><button onclick="prepareOffline()">Prepare offline</button></div><small id="offlineProtection">'+(offlineStats.protected===true?'Persistent storage granted.':offlineStats.protected===false?'Storage protection not granted; iOS may reclaim files.':'Storage protection not checked.')+'</small></section>'}
function renderOffline(){const banner=$('networkBanner');if(banner){banner.hidden=navigator.onLine!==false;banner.innerHTML='✈ Offline · Saved podcasts are available <button class="small" onclick="goDownloads()">Downloads</button>'}const el=$('offlineDashboard');if(el)el.innerHTML=offlineDashboard()}
async function checkOffline(){if(offlineChecking)return;offlineChecking=true;renderOffline();try{const shellNames='caches'in window?await caches.keys():[];if('caches'in window){const c=await caches.open(shellNames.find(n=>n.startsWith('podflow-shell-'))||'podflow-shell');const appSrc=document.querySelector('script[src*="app.js"]')?.getAttribute('src')||'./app.js',uniSrc=document.querySelector('script[src*="universal-ads.js"]')?.getAttribute('src')||'./universal-ads.js';const matches=await Promise.all(['./','./index.html',appSrc,uniSrc,'./manifest.json','./icon.svg','./podflow-icon.png'].map(x=>c.match(x)));offlineReady=!!navigator.serviceWorker?.controller&&shellNames.some(n=>n.startsWith('podflow-shell-'))&&matches.every(Boolean)}if(navigator.storage?.persisted)offlineStats.protected=await navigator.storage.persisted();const keys=await dbOp('readonly',s=>s.getAllKeys());offlineStats.transcripts=keys.filter(k=>typeof k==='string'&&k.startsWith('transcript:')).length;let present=new Set(keys),changed=false;for(const id of Object.keys(S.downloads))if(!present.has(id)&&!downloading.has(id)){delete S.downloads[id];changed=true}if(changed){save();render()}}catch{}finally{offlineChecking=false;renderOffline()}}
function warmArtwork(){if(navigator.onLine===false||!navigator.serviceWorker?.controller)return;const urls=[...new Set([...Object.values(S.shows),...Object.keys(S.downloads).map(id=>S.episodes[id])].map(x=>x?.art?safeURL(x.art):'').filter(Boolean))].slice(0,300);navigator.serviceWorker.controller.postMessage({type:'CACHE_ART',urls})}
async function prepareOffline(){if(navigator.onLine===false){await checkOffline();toast(offlineReady?'App cached. Use Downloads to listen offline.':'Connect once to finish preparing PodFlow.');return}try{if(navigator.storage?.persist)offlineStats.protected=await navigator.storage.persist();const registration=await navigator.serviceWorker?.getRegistration();if(registration)await registration.update().catch(()=>{});warmArtwork();await checkOffline();toast(offlineReady?'App ready offline. Download any remaining episodes before traveling.':'Offline setup is not yet verified. Reopen PodFlow while online.')}catch{toast('Offline setup could not finish. Reopen while online.')}renderOffline()}
async function reconnectOffline(){if(navigator.onLine===false)return;offlineRefreshPending=true;if(offlineRefreshRunning||busy||pullRunning)return;offlineRefreshRunning=true;offlineRefreshPending=false;let ok=0,failed=0;try{for(const id of Object.keys(S.shows)){if(navigator.onLine===false){offlineRefreshPending=true;break}const show=S.shows[id];if(show?.feed){if(await subscribe(show.feed,show,true,true))ok++;else failed++}}if(page==='Discover'||page==='Home')loadRecommendations(true);if(S.settings.adSkip)autoPrepareAds(S.current);warmArtwork();toast(failed?'Back online: '+ok+' feeds refreshed, '+failed+' unavailable.':'Back online — '+ok+' feeds refreshed.')}finally{offlineRefreshRunning=false;renderOffline();checkOffline()}}
function networkChanged(){renderOffline();if(navigator.onLine===false){persistPosition();toast('Offline — downloaded episodes are ready.')}else{toast('Back online. Refreshing your library…');reconnectOffline()}}
window.addEventListener('online',networkChanged);window.addEventListener('offline',networkChanged);document.addEventListener('visibilitychange',()=>{if(document.hidden)persistPosition();else{renderOffline();checkOffline();if(offlineRefreshPending)reconnectOffline()}});

render();if(S.current&&S.episodes[S.current])playEpisode(S.current,undefined,false);cleanup();prepQueue();
if('serviceWorker'in navigator&&location.protocol.startsWith('http')){navigator.serviceWorker.addEventListener('controllerchange',()=>{checkOffline();warmArtwork()});navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{checkOffline();warmArtwork()}).catch(()=>{renderOffline()})}
checkOffline();loadRecommendations();setInterval(()=>{if(offlineRefreshPending&&navigator.onLine!==false)reconnectOffline()},5000);

