// Device Sync and Storage Manager UI. The application supplies local storage hooks.
(function(global){
'use strict';
function install(app){
  const core=global.FlashcardSyncCore;
  if(!core)return;
  const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const prefix='flashcard-studio:sync:', lsGet=k=>{try{return localStorage.getItem(prefix+k)}catch{return null}},lsSet=(k,v)=>{try{localStorage.setItem(prefix+k,v)}catch{}};
  let store=null,busy=false,auto=lsGet('auto')!=='off',paused=lsGet('paused')==='yes',message='Not connected. Local saving still works.',state='idle',progress=null,lastCache={},planCache=null,throttleUntil=0;
  const key=()=>store?'last:'+store.repo.toLowerCase()+':'+store.branch:'';
  function last(){if(!store)return null;const k=key();try{return lastCache[k]||JSON.parse(lsGet(k)||'null')}catch{return null}}
  function remember(hash){const record={hash,at:new Date().toISOString()};lastCache[key()]=record;lsSet(key(),JSON.stringify(record));paused=false;lsSet('paused','no')}
  function say(msg,nextState=state){message=msg;state=nextState;drawStatus()}
  function setProgress(done,total,label){progress={done,total,label};drawStatus()}
  function drawStatus(){
    const tag=$('#syncSidebarStatus');if(tag){tag.textContent=store?(state==='conflict'?'Conflict — choose a copy':state==='synced'?'Connected · synced':busy?'Syncing…':'Connected'):'Not connected';tag.dataset.state=state}
    const box=$('#ds-status');if(!box)return;
    box.textContent=message;box.dataset.state=state;
    const account=$('#ds-account');if(account)account.textContent=store?'Connected to '+store.repo:'';
    const setup=$('#ds-setup'),connected=$('#ds-connected');if(setup)setup.hidden=!!store;if(connected)connected.hidden=!store;
    const c=$('#ds-conflict');if(c)c.hidden=state!=='conflict';
    const autoBox=$('#ds-auto');if(autoBox){autoBox.checked=auto;autoBox.disabled=busy||paused}
    const l=last(),lastEl=$('#ds-last');if(lastEl)lastEl.textContent=l?'Last successful sync: '+new Date(l.at).toLocaleString():'No successful sync with this repository yet.';
    const meter=$('#ds-progress');if(meter){meter.hidden=!progress;if(progress){meter.max=Math.max(1,progress.total);meter.value=progress.done;meter.setAttribute('aria-label',progress.label);$('#ds-progress-text').textContent=progress.label+' '+progress.done+' / '+progress.total}else $('#ds-progress-text').textContent=''}
    document.querySelectorAll('#ds-panel button[data-sync-op]').forEach(b=>b.disabled=busy);
    const repo=$('#ds-repo'),token=$('#ds-token');if(repo)repo.disabled=busy;if(token)token.disabled=busy;
  }
  function begin(){busy=true;progress=null;drawStatus()}
  function end(){busy=false;progress=null;drawStatus()}
  async function getPlan(){
    const revision=app.revision();
    if(planCache?.revision===revision)return planCache;
    const snapshot=app.snapshot();
    const plan=await core.plan(snapshot);
    planCache={revision,plan};return planCache;
  }
  function pauseAfterRestore(){
    paused=true;lsSet('paused','yes');planCache=null;
    say('Backup restore requested. Automatic sync is paused until you choose Upload This Device or Download GitHub Copy.','conflict');
  }
  function blocked(){return app.blocked()||document.hidden}
  async function sync(mode='auto'){
    if(!store||busy||!app.ready())return;
    if(mode==='auto'&&(!auto||paused||blocked()||state==='conflict'||Date.now()<throttleUntil||navigator.onLine===false))return;
    if(mode==='manual'&&paused){say('A backup was restored. Choose Upload This Device or Download GitHub Copy first.','conflict');return}
    begin();say('Checking private GitHub repository…','working');
    try{
      await store.verify();
      const remote=await store.remote(), cached=await getPlan(), snap=cached.plan, previous=last()?.hash, choice=core.decision(snap.hash,remote?.hash,previous);
      if(app.revision()!==cached.revision){say('Local cards changed during the check. Sync again.','idle');return}
      if(choice==='equal'){remember(snap.hash);say('Up to date — this device matches GitHub.','synced');return}
      let direction=mode==='upload'||mode==='download'?mode:choice;
      if(mode==='check'){
        if(choice==='empty')say('Connected. No cloud copy yet. Upload This Device from the device with the correct flashcards.','idle');
        else if(choice==='conflict'||paused)say('Two different copies exist. Back up both devices, then choose which copy to keep.','conflict');
        else say(choice==='upload'?'Connected. Local changes are ready to upload.':'Connected. A newer GitHub copy is available. Tap Sync Now or leave automatic sync enabled.','idle');
        return;
      }
      if(direction==='empty'){say('No cloud copy yet. Click Upload This Device on your correct device.','idle');return}
      if(direction==='conflict'){say('Both copies differ or have not been paired. No data was replaced. Back up both and choose which version to keep.','conflict');return}
      if(direction==='upload'){
        say('Uploading flashcards to private GitHub…','working');
        await store.upload(snap,remote,setProgress);
        remember(snap.hash);
        say(app.revision()===cached.revision?'Synced to GitHub.':'Uploaded saved snapshot. New local changes will sync next.','synced');
      }else if(direction==='download'){
        if(!remote){say('No cloud copy yet. Upload the correct device first.','idle');return}
        if(app.blocked()){say('Finish or exit the active game, test, or editor before downloading. Your data is unchanged.','idle');return}
        say('Downloading and verifying GitHub copy…','working');
        const incoming=await store.download(remote,snap,setProgress);
        if(app.revision()!==cached.revision||app.blocked()){
          say('Local data or activity changed while downloading. Nothing was replaced. Sync again.','idle');return;
        }
        // Validate and normalize using the same rules as local backups before writing.
        const validated=app.validate(incoming);const check=await core.plan(validated);
        if(check.hash!==remote.hash)throw Error('The downloaded collection does not match the validated flashcards. Local data unchanged.');
        if(app.revision()!==cached.revision||app.blocked()){say('Local data changed while verifying. Nothing was replaced.','idle');return}
        say('Saving verified flashcards on this device…','working');
        await app.apply(validated,cached.revision,()=>!app.blocked());
        planCache=null;remember(remote.hash);say('Synced from GitHub. Flashcards restored on this device.','synced');app.toast('Flashcards synced from GitHub');
      }
    }catch(e){throttleUntil=Date.now()+60000;say(e.message||'Sync could not finish. Local data was not replaced.','error')}
    finally{end()}
  }
  async function connect(){
    if(busy||!app.ready())return;
    if(!global.isSecureContext||!global.crypto?.subtle||location.protocol!=='https:'&&location.hostname!=='localhost'){say('Open the deployed HTTPS website to use Device Sync. Local storage and backups still work.','error');return}
    const repo=$('#ds-repo').value,token=$('#ds-token').value;
    begin();say('Connecting to private GitHub…','working');
    try{
      const candidate=new core.GitHubStore(repo,token);
      await candidate.verify();store=candidate;lsSet('repo',candidate.repo);
      const field=$('#ds-token');if(field)field.value='';
      throttleUntil=0;say('Connected. Checking shared copy…','idle');
    }catch(e){store=null;say(e.message,'error');return}
    finally{end()}
    await sync('check');
  }
  function disconnect(){
    if(busy)return;store=null;planCache=null;state='idle';message='Disconnected. Local saving still works.';progress=null;
    const token=$('#ds-token');if(token)token.value='';drawStatus();
  }
  function explicit(mode){
    if(busy)return;
    if(confirm(mode==='upload'?'Use this device as the shared version? This replaces the GitHub copy. Back up both devices first.':'Replace this device with the GitHub copy? Unsaved activities and local changes can be lost. Back up this device first.'))sync(mode);
  }
  function showSync(){
    if(!app.ready())return;app.closeMenu();
    app.modal('Device Synchronization',
      '<section id="ds-panel" class="management-panel">'+
      '<p>Use the same private GitHub data repository on your laptop and phone.</p>'+
      '<div id="ds-setup"><div class="field"><label for="ds-repo">Private GitHub repository</label><input id="ds-repo" placeholder="username/flashcard-studio-data" autocomplete="off" autocapitalize="none" spellcheck="false"></div>'+
      '<div class="field"><label for="ds-token">GitHub access token</label><input id="ds-token" type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="none" spellcheck="false"></div>'+
      '<button id="ds-connect" class="btn primary" data-sync-op>Connect</button></div>'+
      '<div id="ds-connected" hidden><p id="ds-account"></p><label class="sync-check"><input type="checkbox" id="ds-auto"> Automatic sync (15 seconds while open)</label><div class="management-grid"><button class="btn primary" id="ds-now" data-sync-op>Sync Now</button><button class="btn secondary" id="ds-disconnect" data-sync-op>Disconnect</button></div>'+
      '<div class="management-grid"><button class="btn secondary" id="ds-upload" data-sync-op>Upload This Device</button><button class="btn secondary" id="ds-download" data-sync-op>Download GitHub Copy</button></div>'+
      '<div id="ds-conflict" class="sync-warning" hidden>Two versions exist or automatic sync is paused. Back up both devices and choose one of the upload/download buttons above. They replace the other copy.</div></div>'+
      '<div class="management-grid"><button class="btn secondary" id="ds-backup" data-sync-op>Download Local Backup</button><button class="btn secondary" id="ds-restore" data-sync-op>Restore Backup</button></div>'+
      '<input type="file" accept=".json,application/json" id="ds-file" hidden>'+
      '<progress id="ds-progress" value="0" max="1" hidden></progress><p id="ds-progress-text" class="muted"></p><div id="ds-status" class="sync-status" role="status" aria-live="polite"></div><p id="ds-last" class="muted"></p>'+
      '<p class="muted">Token stays in memory only; reconnect after reloading. Keep the data repository private. On first sync, upload from your correct device, then download on the other. Both devices must use the updated website. Connection version 5. <a class="sync-link" href="SYNC-SETUP.md" target="_blank" rel="noopener">Setup instructions</a></p></section>',
      el=>{
        el.querySelector('#ds-repo').value=store?.repo||lsGet('repo')||'';
        el.querySelector('#ds-connect').onclick=connect;el.querySelector('#ds-disconnect').onclick=disconnect;
        el.querySelector('#ds-now').onclick=()=>sync('manual');el.querySelector('#ds-upload').onclick=()=>explicit('upload');
        el.querySelector('#ds-download').onclick=()=>explicit('download');
        el.querySelector('#ds-auto').onchange=e=>{auto=e.target.checked;lsSet('auto',auto?'on':'off');if(auto)sync('auto')};
        el.querySelector('#ds-backup').onclick=app.backup;el.querySelector('#ds-restore').onclick=()=>el.querySelector('#ds-file').click();
        el.querySelector('#ds-file').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;begin();try{const ok=await app.restore(f);if(ok)say('Backup restored. Choose Upload This Device to sync this copy.','conflict')}finally{end()}};
        drawStatus();
      }
    );
  }
  function human(bytes){if(!Number.isFinite(bytes))return 'Unknown';if(bytes<1024)return bytes+' B';if(bytes<1024**2)return (bytes/1024).toFixed(2)+' KiB';if(bytes<1024**3)return (bytes/1024**2).toFixed(2)+' MiB';return (bytes/1024**3).toFixed(2)+' GiB'}
  async function usage(el){
    const snapshot=app.snapshot(),n=snapshot.decks.reduce((sum,d)=>sum+d.cards.length,0),imgs=snapshot.decks.reduce((sum,d)=>sum+d.cards.reduce((a,c)=>a+c.front.images.length+c.back.images.length,0),0);
    el.querySelector('#sm-type').textContent=app.storage()==='idb'?'IndexedDB':app.storage()==='local'?'Local storage':'Unavailable';
    el.querySelector('#sm-collection').textContent=snapshot.decks.length+' decks · '+n+' flashcards · '+imgs+' images · '+human(new Blob([JSON.stringify(snapshot)]).size)+' serialized content';
    try{const est=await navigator.storage?.estimate?.();if(est&&Number.isFinite(est.quota)&&Number.isFinite(est.usage)&&est.quota>0){
      el.querySelector('#sm-estimate').textContent='Browser estimate: '+human(est.usage)+' used / '+human(est.quota)+' quota ('+human(Math.max(0,est.quota-est.usage))+' estimated available)';
      el.querySelector('#sm-meter').hidden=false;el.querySelector('#sm-meter').value=Math.min(1,est.usage/est.quota);
    }else{el.querySelector('#sm-estimate').textContent='Browser storage quota estimate unavailable.';el.querySelector('#sm-meter').hidden=true}}catch(e){el.querySelector('#sm-estimate').textContent='Browser storage quota estimate unavailable.';el.querySelector('#sm-meter').hidden=true}
    try{const granted=await navigator.storage?.persisted?.();el.querySelector('#sm-protection').textContent=granted?'Persistent storage: granted':'Persistent storage: not granted or unsupported'}catch{el.querySelector('#sm-protection').textContent='Persistent storage: unavailable'}
  }
  function showStorage(){
    if(!app.ready())return;app.closeMenu();
    app.modal('Storage Manager','<section class="management-panel"><p><strong>Flashcard storage:</strong> <span id="sm-type">Checking…</span></p><p id="sm-collection"></p><p id="sm-estimate"></p><progress id="sm-meter" max="1" value="0" hidden aria-label="Browser storage use"></progress><p id="sm-protection"></p><div class="management-grid"><button class="btn secondary" id="sm-refresh">Refresh usage</button><button class="btn secondary" id="sm-protect">Protect storage</button><button class="btn secondary" id="sm-backup">Download all flashcards</button><button class="btn secondary" id="sm-retry">Retry local save</button></div><div class="sync-status" id="sm-status" role="status" aria-live="polite">Local saving is available without GitHub.</div><p class="muted">Usage and quota are browser estimates for this website origin and may include other apps. Browser storage can still be cleared; keep private JSON backups. Device Sync has a 250 MiB collection limit; GitHub and browser limits also apply.</p></section>',el=>{
      const status=el.querySelector('#sm-status');
      el.querySelector('#sm-refresh').onclick=async()=>{await usage(el);status.textContent='Usage refreshed.'};
      el.querySelector('#sm-protect').onclick=async()=>{try{const granted=await navigator.storage?.persist?.();status.textContent=granted?'Persistent storage granted.':'Your browser did not grant persistence or does not support it.'}catch{status.textContent='Could not request persistent storage.'}await usage(el)};
      el.querySelector('#sm-backup').onclick=app.backup;
      el.querySelector('#sm-retry').onclick=async()=>{status.textContent='Saving…';const ok=await app.save();status.textContent=ok?'Local save completed.':'Local save failed. Download a backup to protect your flashcards.';await usage(el)};
      usage(el);
    });
  }
  $('#deviceSyncBtn').onclick=showSync;$('#storageManagerBtn').onclick=showStorage;
  setInterval(()=>sync('auto'),15000);
  global.addEventListener('online',()=>sync('auto'));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto')});
  drawStatus();
  return {pauseAfterRestore,connected:()=>!!store,busy:()=>busy};
}
global.FlashcardDeviceSync={install};
})(globalThis);
