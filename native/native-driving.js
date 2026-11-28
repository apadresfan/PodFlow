
(function(){
const cap=window.Capacitor;if(!cap?.isNativePlatform?.())return;
const plugins=cap.Plugins||{},device=plugins.Device,geo=plugins.Geolocation,awake=plugins.KeepAwake,app=plugins.App;
let enabled=localStorage.getItem('podflow-auto-drive')==='true',active=false,charging=false,watch=null,starting=false,lastMotion=0,above=0,speed=0,suppressed=false,lock=false,polling=false,epoch=0,awakeChain=Promise.resolve(),manual=false;
const originalDrive=window.drive;
function screen(on){awakeChain=awakeChain.catch(()=>{}).then(async()=>{if(lock===on)return;try{if(on)await awake.keepAwake();else await awake.allowSleep();lock=on}catch{if(on)toast('Screen-awake permission unavailable.')}})}
function mode(on){originalDrive(on);if(on&&$('modal').open)closeModal();screen(on&&!document.hidden);updateDrive()}
window.drive=function(on){manual=!!on;if(!on){suppressed=true;active=false}else suppressed=false;mode(on)};
function updateDrive(){const el=$('nativeDriveStatus');if(el)el.textContent=(active?'Automatic driving mode':'Driving mode')+' · '+(charging?'Connected to power':'Not charging');const s=$('nativeDriveSetting');if(s)s.checked=enabled}
function stopAuto(){if(active){active=false;if(!manual)mode(false)}}
async function stopWatch(){epoch++;above=0;lastMotion=0;if(watch!==null){const id=watch;watch=null;try{await geo.clearWatch({id})}catch{}}}
function position(pos,err){if(err||!pos||!enabled||!charging||document.hidden)return;const c=pos.coords;const valid=typeof c.speed==='number'&&c.speed>=0&&c.accuracy<=65&&Date.now()-pos.timestamp<20000;speed=valid?c.speed*2.236936:0;if(!valid){above=0;return}if(speed>2){lastMotion=Date.now();above++;if(above>=2&&!active&&!manual&&!suppressed){active=true;mode(true)}}else{above=0;if(speed<1&&Date.now()-lastMotion>90000){suppressed=false;stopAuto()}}}
async function startWatch(){if(watch!==null||starting||!geo)return;starting=true;const generation=epoch;try{const permission=await geo.checkPermissions();if(permission.location!=='granted')return;const id=await geo.watchPosition({enableHighAccuracy:true,maximumAge:0,timeout:15000,minimumUpdateInterval:2000},position);if(generation!==epoch||!enabled||!charging||document.hidden){await geo.clearWatch({id});return}watch=id}catch{}finally{starting=false}}
async function tick(){if(polling)return;polling=true;try{if(!enabled||document.hidden){await stopWatch();stopAuto();return}const b=await device.getBatteryInfo();charging=b.isCharging===true;if(!charging){suppressed=false;await stopWatch();stopAuto()}else{await startWatch();if(active&&Date.now()-lastMotion>90000)stopAuto()}updateDrive()}catch{charging=false;await stopWatch();stopAuto()}finally{polling=false}}
window.setAutoDrive=async function(on){if(on){try{if(!geo||!device||!awake)throw Error('Native plugins unavailable');const permission=await geo.requestPermissions({permissions:['location']});if(permission.location!=='granted')throw Error('Location permission not granted')}catch(e){toast(e.message||'Location permission required');updateDrive();return}}enabled=on;localStorage.setItem('podflow-auto-drive',String(on));suppressed=false;await tick();updateDrive();toast(on?'Automatic driving mode enabled':'Automatic driving mode disabled')};
function addSettings(){if(page!=='Settings'||$('nativeDriveSetting'))return;const area=$('view');if(!area)return;const box=document.createElement('section');box.className='section settings';box.innerHTML='<h2>Automatic driving mode</h2><label class="setting">Activate while charging and moving over 2 mph<input id="nativeDriveSetting" type="checkbox" onchange="setAutoDrive(this.checked)"></label><p class="muted">Uses location speed only while PodFlow is open and charging. Keeps the screen awake in driving mode. No location history is saved or uploaded. Enable while parked.</p>';area.appendChild(box);updateDrive()}
new MutationObserver(addSettings).observe($('view'),{childList:true});addSettings();
document.addEventListener('visibilitychange',()=>{if(document.hidden){screen(false);stopWatch();stopAuto()}else{if(manual)screen(true);tick()}});
app?.addListener?.('appStateChange',({isActive})=>{if(!isActive){screen(false);stopWatch();stopAuto()}else{if(manual)screen(true);tick()}});
setInterval(tick,3000);tick();
})();
