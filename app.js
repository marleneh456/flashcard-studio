'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const palette=['#5366bd','#a76fc7','#db7d9a','#d39545','#46978c','#6887c6','#67965a','#656d83'];
// Only validated hex colors reach inline CSS, local storage, backups, or sync.
const parseDeckColor=value=>{const hex=String(value??'').trim().replace(/^#/,'');return /^[0-9a-f]{6}$/i.test(hex)?'#'+hex.toLowerCase():null};
const deckColor=value=>parseDeckColor(value)||palette[0];
function deckInk(value){
  const color=deckColor(value);
  const channels=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  const luminance=channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
  return luminance>0.179?'#000000':'#ffffff';
}

const sample=[['What does DNS stand for?','Domain Name System. It translates domain names into IP addresses.'],['What does DHCP do?','Dynamic Host Configuration Protocol automatically assigns IP addresses and other network settings.'],['Which port is commonly used by HTTPS?','443 — Hypertext Transfer Protocol Secure.'],['What is TCP?','Transmission Control Protocol. It provides reliable, ordered delivery of data.'],['What is UDP?','User Datagram Protocol. It sends datagrams without guaranteed delivery or ordering.'],['What is the purpose of a router?','It forwards packets between different networks.'],['What does LAN stand for?','Local Area Network — connects devices in a limited area.'],['What does an IP address identify?','A network interface so data can be addressed and routed across a network.']];
const freshCard=(front='',back='')=>({id:uid(),front:{text:front,images:[]},back:{text:back,images:[]},mastered:false,favorite:false});
const freshData=()=>{const id=uid();return {version:1,active:id,decks:[{id,name:'Networking basics',description:'Sample deck · CompTIA A+ review',color:palette[0],cards:sample.map(([a,b])=>freshCard(a,b))}],history:[]}};
let data,db,storage='idb',saveQueue=Promise.resolve(),view='study',order=[],position=0,flipped=false,studyFilter='all',shuffled=false,cardFilter='all',search='',game=null,test=null,toastTimer,modalClose=null,sequence=0,syncApplying=false,deviceSync=null;
function getDeck(){return data.decks.find(d=>d.id===data.active)||data.decks[0]}
function activeCard(){return getDeck()?.cards.find(c=>c.id===order[position])}
const safeImage=s=>typeof s==='string'&&/^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64,[a-z0-9+/=\s]+$/i.test(s);
const images=s=>Array.isArray(s?.images)?s.images.filter(safeImage):[];
function cleanSide(s){return {text:String(s?.text??'').slice(0,100000),images:images(s)}}
function validate(raw){if(!raw||!Array.isArray(raw.decks))throw Error('This is not a Flashcard Studio backup.');let seen=new Set();const decks=raw.decks.map(d=>{if(!d||typeof d.name!=='string'||!Array.isArray(d.cards))throw Error('Invalid deck.');let id=String(d.id||uid());if(seen.has(id))id=uid();seen.add(id);const cardIds=new Set();return {id,name:d.name.slice(0,150)||'Untitled deck',description:String(d.description||'').slice(0,1000),color:deckColor(d.color),cards:d.cards.map(c=>{if(!c||!c.front||!c.back)throw Error('Invalid card.');let id=String(c.id||uid());if(cardIds.has(id))id=uid();cardIds.add(id);return {id,front:cleanSide(c.front),back:cleanSide(c.back),mastered:!!c.mastered,favorite:!!c.favorite}})}});if(!decks.length){const id=uid();decks.push({id,name:'My flashcards',description:'',color:palette[0],cards:[]})}return {version:1,active:decks.some(d=>d.id===raw.active)?raw.active:decks[0].id,decks,history:Array.isArray(raw.history)?raw.history.filter(h=>h&&typeof h.deck==='string'&&Number.isFinite(h.correct)&&Number.isFinite(h.total)&&h.total>0).map(h=>({deck:h.deck,date:String(h.date||''),correct:Math.min(h.total,Math.max(0,h.correct)),total:h.total,mode:String(h.mode||'')})).slice(0,200):[]}}
function openDB(){return new Promise((resolve,reject)=>{try{let req=indexedDB.open('FlashcardStudioDB',1);req.onupgradeneeded=()=>req.result.createObjectStore('data');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Storage blocked'))}catch(e){reject(e)}})}
function dbRead(){return new Promise((resolve,reject)=>{const tx=db.transaction('data','readonly'),req=tx.objectStore('data').get('workspace');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
function dbWrite(payload){return new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(payload,'workspace');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}
function status(s){$('#saveStatus').textContent=s}
function persist(){if(syncApplying)return Promise.resolve(false);const payload=JSON.stringify(data),ticket=++sequence;status('Saving…');saveQueue=saveQueue.catch(()=>{}).then(async()=>{if(storage==='idb')await dbWrite(payload);else if(storage==='local')localStorage.setItem('flashcard-studio-v1',payload);else throw Error('Storage unavailable')}).then(()=>{if(ticket===sequence)status('✓ Saved');return true}).catch(()=>{if(ticket===sequence){status('Not saved — export backup');toast('Could not save on this device. Please export a backup.')}return false});return saveQueue}
async function init(){let raw,migrate=false;try{db=await openDB();raw=await dbRead();if(!raw){try{raw=localStorage.getItem('flashcard-studio-v1');migrate=!!raw}catch{}}}catch(e){storage='local';try{raw=localStorage.getItem('flashcard-studio-v1')}catch(e){storage='none'}}try{data=raw?validate(typeof raw==='string'?JSON.parse(raw):raw):freshData()}catch(e){data=freshData();migrate=false;toast('Saved data could not be opened. A new sample deck was loaded.')}resetStudy();render();if(!raw||migrate)persist();else status(storage==='none'?'Storage unavailable':'✓ Saved')}
function toast(msg){clearTimeout(toastTimer);$('#toast').innerHTML='<div class="toast">'+esc(msg)+'</div>';toastTimer=setTimeout(()=>$('#toast').textContent='',3600)}
function shuffle(arr){const a=arr.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function resetStudy(keepId){let cards=getDeck().cards.filter(c=>studyFilter==='all'||(studyFilter==='learning'&&!c.mastered)||(studyFilter==='favorite'&&c.favorite));order=cards.map(c=>c.id);if(shuffled)order=shuffle(order);position=Math.max(0,order.indexOf(keepId));flipped=false}
function setMenu(open){$('#sidebar').classList.toggle('open',open);$('#scrim').hidden=!open;$('#menuToggle').setAttribute('aria-expanded',String(open))}
function selectDeck(id){if(!data.decks.some(d=>d.id===id))return;if((game&&!game.done)||(test&&!test.done)){if(!confirm('Leave this activity? Your unfinished progress will be lost.'))return}data.active=id;view='study';game=test=null;studyFilter=cardFilter='all';search='';shuffled=false;resetStudy();setMenu(false);persist();render()}
function setView(next){if(next===view)return;if((game&&!game.done)||(test&&!test.done)){if(!confirm('Leave this activity? Your unfinished progress will be lost.'))return}view=next;game=test=null;render()}
function render(){let d=getDeck();$('#deckTitle').textContent=d.name;$('#deckDot').style.background=d.color;$('#deckSubtitle').textContent=(d.description?d.description+' · ':'')+d.cards.length+' '+(d.cards.length===1?'card':'cards');$('#deckList').innerHTML=data.decks.map(x=>'<button class="deck-item '+(x.id===d.id?'active':'')+'" data-deck="'+esc(x.id)+'" style="--deck:'+deckColor(x.color)+';--deck-ink:'+deckInk(x.color)+'"><span class="deck-icon">▤</span><span class="deck-label"><strong>'+esc(x.name)+'</strong><small>'+x.cards.length+' cards</small></span></button>').join('');$$('.tab').forEach(t=>{t.classList.toggle('active',t.dataset.view===view);t.setAttribute('aria-current',t.dataset.view===view?'page':'false')});renderView()}
function renderView(){if(view==='study')renderStudy();if(view==='cards')renderCards();if(view==='games')renderGames();if(view==='test')renderTest()}
function sideHTML(s,short=false){return images(s).map(src=>'<img src="'+esc(src)+'" alt="Flashcard attachment" loading="lazy">').join('')+(s.text?'<'+(short?'span':'div')+' class="text">'+esc(s.text)+'</'+(short?'span':'div')+'>':'')}
function empty(message,action='add-card',label='＋ Add flashcard'){return '<div class="panel empty"><div class="empty-mark">▤</div><h2>'+esc(message)+'</h2><p>'+ (action==='add-card'?'Create cards with text and images on the front and back.':'Try a different filter or add more flashcards.')+'</p><button class="btn primary" data-action="'+action+'">'+esc(label)+'</button></div>'}
function statHTML(){const cards=getDeck().cards,m=cards.filter(c=>c.mastered).length;return '<div class="study-summary"><div class="stat"><strong>'+cards.length+'</strong><small>Total cards</small></div><div class="stat"><strong style="color:var(--green)">'+m+'</strong><small>Mastered</small></div><div class="stat"><strong>'+ (cards.length-m)+'</strong><small>Still learning</small></div></div>'}
function renderStudy(){let d=getDeck(),c=activeCard(),f='<select class="filter" id="studyFilter" aria-label="Study filter"><option value="all">All cards</option><option value="learning">Still learning</option><option value="favorite">Starred cards</option></select>';$('#view').innerHTML='<div class="study-wrap"><div class="study-top"><div class="toolbar"><span class="count">'+(order.length?position+1:0)+' / '+order.length+' cards</span>'+f+'</div><div class="toolbar"><button class="btn secondary" data-action="shuffle">'+(shuffled?'↝ Shuffled':'↝ Shuffle')+'</button>'+(c?'<button class="btn secondary" data-action="favorite" aria-label="'+(c.favorite?'Remove star':'Star card')+'">'+(c.favorite?'★ Starred':'☆ Star')+'</button><button class="btn secondary" data-action="edit-active">✎ Edit</button>':'')+'</div></div><div class="progress study-progress"><span style="width:'+(order.length?(position+1)/order.length*100:0)+'%"></span></div>'+(c?'<article class="flashcard '+(flipped?'back':'front')+'" id="studyCard" tabindex="0" aria-label="Flashcard '+(flipped?'answer':'question')+'"><div class="card-top"><span>'+(flipped?'BACK · ANSWER':'FRONT · QUESTION')+'</span><span>'+(c.mastered?'✓ MASTERED':'')+'</span></div><div class="card-content">'+sideHTML(flipped?c.back:c.front)+'</div></article><div class="card-footnote">Click or tap the card, or press Space to flip</div><div class="study-controls"><button class="btn secondary" data-action="previous" '+(position===0?'disabled':'')+'>← Previous</button><button class="btn primary" data-action="flip">↻ Flip '+(flipped?'to question':'to answer')+'</button><button class="btn secondary" data-action="next" '+(position>=order.length-1?'disabled':'')+'>Next →</button></div><div class="assessment"><button class="btn warn" data-action="learning">↺ Still learning</button><button class="btn success" data-action="mastered">✓ I know this</button></div>':empty(d.cards.length?'No cards in this filter':'Your first flashcard',d.cards.length?'clear-study':'add-card',d.cards.length?'Show all cards':'＋ Add flashcard'))+statHTML()+'</div>';$('#studyFilter').value=studyFilter;$('#studyFilter').onchange=e=>{studyFilter=e.target.value;resetStudy();renderStudy()};$('#studyCard')?.addEventListener('click',()=>act('flip'));$('#studyCard')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();act('flip')}});observeStudyRuling()}
function renderCards(){let d=getDeck();$('#view').innerHTML='<div class="section-row"><h2>All flashcards <span class="chip">'+d.cards.length+'</span></h2><div class="toolbar"><input class="search" id="cardSearch" placeholder="Search cards…" aria-label="Search flashcards" value="'+esc(search)+'"><select class="filter" id="cardFilter" aria-label="Filter flashcards"><option value="all">All</option><option value="favorite">Starred</option><option value="learning">Learning</option><option value="mastered">Mastered</option></select><button class="btn primary" data-action="add-card">＋ Add card</button></div></div><div id="cardGrid"></div>';$('#cardFilter').value=cardFilter;$('#cardFilter').onchange=e=>{cardFilter=e.target.value;drawGrid()};$('#cardSearch').oninput=e=>{search=e.target.value;drawGrid()};drawGrid()}
function drawGrid(){let d=getDeck(),q=search.toLowerCase().trim(),cs=d.cards.filter(c=>(cardFilter==='all'||(cardFilter==='favorite'&&c.favorite)||(cardFilter==='learning'&&!c.mastered)||(cardFilter==='mastered'&&c.mastered))&&(!q||(c.front.text+' '+c.back.text).toLowerCase().includes(q)));$('#cardGrid').innerHTML=cs.length?'<div class="card-grid">'+cs.map(c=>'<article class="card-tile"><div class="tile-face"><small class="face-label">Front</small>'+sideHTML(c.front,true)+'</div><div class="tile-face back"><small class="face-label">Back</small>'+sideHTML(c.back,true)+'</div><div class="tile-buttons"><span class="chip '+(c.mastered?'good':'')+'">'+(c.mastered?'Mastered':'Learning')+'</span><button class="btn quiet" data-action="star-card" data-id="'+esc(c.id)+'" aria-label="Toggle star">'+(c.favorite?'★':'☆')+'</button><button class="btn secondary" data-action="study-card" data-id="'+esc(c.id)+'">Study</button><button class="btn secondary" data-action="edit-card" data-id="'+esc(c.id)+'">Edit</button><button class="btn quiet" data-action="duplicate-card" data-id="'+esc(c.id)+'">Copy</button><button class="btn quiet danger" data-action="delete-card" data-id="'+esc(c.id)+'">Delete</button></div></article>').join('')+'</div>':empty(d.cards.length?'No matching cards':'Your first flashcard')}
function showModal(title,body,after){closeModal();const el=document.createElement('div');el.className='modal-backdrop';el.innerHTML='<section class="modal" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><div class="modal-head"><h2>'+esc(title)+'</h2><button class="icon-btn modal-close" aria-label="Close">×</button></div>'+body+'</section>';$('#modalRoot').append(el);let prev=document.activeElement;document.body.style.overflow='hidden';modalClose=()=>{el.remove();document.body.style.overflow='';modalClose=null;prev?.focus?.()};el.querySelector('.modal-close').onclick=closeModal;el.addEventListener('keydown',e=>{if(e.key==='Tab'){let items=[...el.querySelectorAll('button:not(:disabled),input:not([hidden]):not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(x=>x.offsetParent!==null);if(!items.length)return;const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}});after?.(el);(el.querySelector('input:not([type=file]),textarea')||el.querySelector('.modal-close')).focus()}
function closeModal(){modalClose?.()}
function deckEditor(edit){
  let d=edit?getDeck():null,color=deckColor(d?.color||palette[data.decks.length%palette.length]);
  const custom=!palette.includes(color);
  showModal(edit?'Edit deck':'Create a deck',
    '<form id="deckForm"><div class="field"><label for="deckName">Deck name</label><input id="deckName" maxlength="150" required value="'+esc(d?.name||'')+'" placeholder="e.g. CompTIA A+ Ports"></div>'+
    '<div class="field" style="margin-top:14px"><label for="deckDescription">Description (optional)</label><textarea id="deckDescription" maxlength="1000" placeholder="What are you studying?">'+esc(d?.description||'')+'</textarea></div>'+
    '<div class="field" style="margin-top:14px"><label>Deck color</label><div class="color-options">'+
    palette.map((x,i)=>'<button type="button" class="color-option '+(x===color?'selected':'')+'" style="--color:'+x+'" data-color="'+x+'" aria-label="Preset color '+x+'" aria-pressed="'+(x===color)+'"></button>').join('')+
    '<label id="customSwatch" class="custom-color-option '+(custom?'selected':'')+'" style="--custom-color:'+color+';--custom-ink:'+deckInk(color)+'" title="Choose a custom color"><input id="deckColorPicker" type="color" value="'+color+'" aria-label="Choose custom deck color"><span aria-hidden="true">+</span></label></div>'+
    '<div class="custom-color-row"><label for="deckColorHex">Custom color</label><input id="deckColorHex" type="text" value="'+color+'" maxlength="7" pattern="#?[0-9a-fA-F]{6}" placeholder="#RRGGBB" aria-label="Custom color hexadecimal value" autocomplete="off" autocapitalize="none" spellcheck="false" required><span id="colorPreview" class="color-preview" style="--preview-color:'+color+'" aria-hidden="true"></span></div>'+
    '<p class="muted color-hint">Tap the rainbow swatch or enter a hex color.</p></div>'+
    '<div class="modal-actions"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn primary" type="submit">'+(edit?'Save changes':'Create deck')+'</button></div></form>',el=>{
      const picker=el.querySelector('#deckColorPicker'),hex=el.querySelector('#deckColorHex'),swatch=el.querySelector('#customSwatch'),preview=el.querySelector('#colorPreview'),presets=[...el.querySelectorAll('[data-color]')];
      function selectColor(value,updateHex=true){
        const next=parseDeckColor(value);if(!next)return;
        color=next;picker.value=color;if(updateHex)hex.value=color;
        presets.forEach(b=>{const selected=b.dataset.color===color;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected))});
        swatch.classList.toggle('selected',!palette.includes(color));
        swatch.style.setProperty('--custom-color',color);swatch.style.setProperty('--custom-ink',deckInk(color));
        preview.style.setProperty('--preview-color',color);
      }
      el.querySelector('[data-close]').onclick=closeModal;
      presets.forEach(b=>b.onclick=()=>selectColor(b.dataset.color));
      picker.addEventListener('input',()=>selectColor(picker.value));
      picker.addEventListener('change',()=>selectColor(picker.value));
      hex.addEventListener('input',()=>{if(parseDeckColor(hex.value))selectColor(hex.value,false)});
      hex.addEventListener('blur',()=>{const parsed=parseDeckColor(hex.value);if(parsed)selectColor(parsed)});
      el.querySelector('form').onsubmit=e=>{
        e.preventDefault();const name=$('#deckName').value.trim(),description=$('#deckDescription').value.trim(),chosen=parseDeckColor(hex.value);
        if(!name||!chosen)return;
        color=chosen;
        if(d){Object.assign(d,{name,description,color})}
        else{const id=uid();data.decks.push({id,name,description,color,cards:[]});data.active=id;view='study';game=test=null;studyFilter=cardFilter='all';search='';shuffled=false;resetStudy()}
        closeModal();persist();render();toast(edit?'Deck updated':'Deck created');
      };
    });
}
function fileData(file){return new Promise((resolve,reject)=>{if(!/^image\/(png|jpeg|gif|webp|bmp|avif)$/i.test(file.type)){reject(Error('Choose a PNG, JPG, GIF, WebP, BMP or AVIF image.'));return}if(file.size>15*1024*1024){reject(Error('Please use images smaller than 15 MB.'));return}let r=new FileReader();r.onerror=reject;r.onload=()=>{let src=r.result;if(file.size<850000||file.type==='image/gif'){resolve(src);return}let img=new Image();img.onload=()=>{let scale=Math.min(1,1400/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);let next=canvas.toDataURL('image/webp',.86);resolve(safeImage(next)&&next.length<src.length?next:src)};img.onerror=()=>reject(Error('Could not open this image.'));img.src=src};r.readAsDataURL(file)})}
function cardEditor(id){let d=getDeck(),existing=d.cards.find(c=>c.id===id),draft=existing?JSON.parse(JSON.stringify(existing)):freshCard(),pending=0;let paper=(key,label)=>'<section class="paper '+(key==='back'?'lined':'')+'" data-paper="'+key+'"><h3>'+label+'</h3><div class="field"><label for="'+key+'Text">Text</label><textarea id="'+key+'Text" placeholder="'+(key==='front'?'Type a question or term…':'Type the answer or definition…')+'">'+esc(draft[key].text)+'</textarea></div><div class="field"><label>Images</label><div class="upload-box" id="'+key+'Images"></div><span class="muted">Upload or paste an image into this side.</span><input type="file" id="'+key+'File" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif" multiple hidden></div></section>';showModal(existing?'Edit flashcard':'Add flashcard','<form id="cardForm"><div class="editor-grid">'+paper('front','FRONT · QUESTION')+paper('back','BACK · ANSWER')+'</div><p id="editorError" class="wrong-text" role="alert" style="margin-top:12px"></p><div class="modal-actions"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn primary" id="saveCard">'+(existing?'Save changes':'Save flashcard')+'</button>'+(existing?'':'<button type="submit" class="btn secondary" id="saveAnother">Save & add another</button>')+'</div></form>',el=>{let draw=key=>{let box=el.querySelector('#'+key+'Images');box.innerHTML=draft[key].images.map((src,i)=>'<div style="width:100%;display:grid;gap:5px"><img src="'+esc(src)+'" alt="Image '+(i+1)+'"><button class="btn quiet danger" type="button" data-remove="'+i+'">Remove image '+(i+1)+'</button></div>').join('')+'<button class="btn secondary" type="button" data-upload>＋ Add images</button>';box.querySelector('[data-upload]').onclick=()=>el.querySelector('#'+key+'File').click();box.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{draft[key].images.splice(Number(b.dataset.remove),1);draw(key)})};let addFiles=async(key,files)=>{if(!files.length)return;pending++;el.querySelectorAll('[type=submit]').forEach(b=>b.disabled=true);try{for(let f of files){draft[key].images.push(await fileData(f));draw(key)}}catch(e){el.querySelector('#editorError').textContent=e.message||'Image could not be loaded.'}finally{pending--;if(!pending)el.querySelectorAll('[type=submit]').forEach(b=>b.disabled=false)}};for(let key of ['front','back']){draw(key);const input=el.querySelector('#'+key+'File');input.onchange=()=>{addFiles(key,[...input.files]);input.value=''};el.querySelector('[data-paper="'+key+'"]').addEventListener('paste',e=>{let f=[...e.clipboardData.items].filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean);if(f.length){e.preventDefault();addFiles(key,f)}})}el.querySelector('[data-close]').onclick=closeModal;el.querySelector('form').onsubmit=e=>{e.preventDefault();if(pending)return;for(let k of ['front','back'])draft[k].text=el.querySelector('#'+k+'Text').value.trim();if(['front','back'].some(k=>!draft[k].text&&!draft[k].images.length)){el.querySelector('#editorError').textContent='Add text or an image to both sides before saving.';return}let another=e.submitter?.id==='saveAnother';if(existing)Object.assign(existing,draft);else d.cards.push(draft);closeModal();resetStudy(draft.id);persist();render();toast(existing?'Flashcard updated':'Flashcard added');if(another)cardEditor()}})}
function cardKey(s){return (s.text||'').trim().toLowerCase()+'|'+images(s).join('|')}
function uniqueCards(cs,key='back'){const seen=new Set();return cs.filter(c=>{let k=cardKey(c[key]);if(seen.has(k))return false;seen.add(k);return true})}
function uniquePairs(cs){return uniqueCards(uniqueCards(cs,'front'),'back')}
function choiceSet(card,cards){let candidates=uniqueCards(cards).filter(c=>cardKey(c.back)!==cardKey(card.back));return shuffle([card,...shuffle(candidates).slice(0,3)]).map(c=>({id:c.id,side:c.back}))}
function renderGames(){let cs=getDeck().cards,eligible=uniquePairs(cs);if(!game){$('#view').innerHTML='<div class="section-row"><div><h2>Mini games</h2><p class="muted" style="margin-top:5px">Practice the questions and answers in this deck.</p></div></div><div class="game-grid">'+[['✦','Match pairs','Connect each question to its correct answer.','match',eligible.length>=2],['▧','Memory cards','Turn over hidden cards and find matching questions and answers.','memory',eligible.length>=2],['⚡','Quick quiz','Choose the correct answer and get instant feedback.','quick',uniqueCards(cs).length>=2]].map(([icon,title,desc,type,ready])=>'<article class="panel game-card"><div class="game-icon">'+icon+'</div><h2>'+title+'</h2><p>'+desc+'</p><button class="btn primary" data-action="game-start" data-type="'+type+'" '+(ready?'':'disabled')+'>Play</button>'+(ready?'':'<small class="muted">Add at least 2 distinct cards.</small>')+'</article>').join('')+'</div>';return}const g=game,head='<div class="section-row"><div><h2>'+({match:'Match pairs',memory:'Memory cards',quick:'Quick quiz'}[g.type])+'</h2><p class="muted" style="margin-top:4px">'+(g.type==='quick'?'Question '+Math.min(g.index+1,g.questions.length)+' of '+g.questions.length:'Matched '+g.matched.length+' / '+g.cards.length+' pairs · '+g.moves+' attempts')+'</p></div><button class="btn secondary" data-action="game-exit">← Games</button></div>';if(g.done){$('#view').innerHTML=head+'<div class="panel empty"><div class="empty-mark">✓</div><h2>Great practice!</h2><div class="result-score">'+(g.type==='quick'?g.correct+' / '+g.questions.length:g.matched.length+' / '+g.cards.length)+'</div><p>'+(g.type==='quick'?'Correct answers':'Pairs matched in '+g.moves+' attempts')+'</p><button class="btn primary" data-action="game-start" data-type="'+g.type+'">Play again</button> <button class="btn secondary" data-action="game-exit">All games</button></div>';return}
if(g.type==='match'){let col=(key,ids)=>'<div class="match-col"><h3>'+(key==='front'?'QUESTIONS':'ANSWERS')+'</h3>'+ids.map(id=>{let c=g.cards.find(c=>c.id===id),matched=g.matched.includes(id),selected=g.selection?.id===id&&g.selection?.side===key;return '<button class="match-item '+(matched?'matched ':selected?'selected ':'')+(g.wrong?.some(x=>x.id===id&&x.side===key)?'wrong':'')+'" data-action="match" data-id="'+esc(id)+'" data-side="'+key+'" '+(matched||g.locked?'disabled':'')+'>'+sideHTML(c[key])+(matched?'<div class="correct-text">✓ Matched</div>':'')+'</button>'}).join('')+'</div>';$('#view').innerHTML=head+'<p class="muted" style="margin-bottom:14px">Select one question and one answer.</p><div class="match-board">'+col('front',g.left)+col('back',g.right)+'</div>';return}
if(g.type==='memory'){$('#view').innerHTML=head+'<p class="muted" style="margin-bottom:14px">Reveal a question and its matching answer. Turn over two at a time.</p><div class="memory-grid">'+g.tiles.map((t,i)=>{let matched=g.matched.includes(t.id),visible=matched||g.revealed.includes(i),c=g.cards.find(c=>c.id===t.id);return '<button class="memory-tile '+(matched?'matched':visible?'':'covered')+'" data-action="memory" data-index="'+i+'" '+(matched||g.locked||visible?'disabled':'')+' aria-label="'+(visible?t.side:'Hidden card '+(i+1))+'">'+(visible?'<small>'+t.side.toUpperCase()+'</small>'+sideHTML(c[t.side]):'?')+'</button>'}).join('')+'</div>';return}
let q=g.questions[g.index];$('#view').innerHTML=head+'<div class="progress"><span style="width:'+((g.index+1)/g.questions.length*100)+'%"></span></div><div class="test-question"><div class="card-content small">'+sideHTML(q.card.front)+'</div></div><div class="answers">'+q.options.map((o,i)=>'<button class="choice '+(g.chosen!==null?(o.id===q.card.id?'correct':o.id===g.chosen?'wrong':''):'')+'" data-action="quick-choice" data-id="'+esc(o.id)+'" '+(g.chosen!==null?'disabled':'')+'><span class="choice-letter">'+String.fromCharCode(65+i)+'</span><span class="choice-inner">'+sideHTML(o.side)+'</span></button>').join('')+'</div>'+(g.chosen!==null?'<div class="question-actions"><span class="'+(g.chosen===q.card.id?'correct-text':'wrong-text')+'">'+(g.chosen===q.card.id?'Correct!':'Review the correct answer above.')+'</span><button class="btn primary" data-action="quick-next">'+(g.index===g.questions.length-1?'See results':'Next →')+'</button></div>':'')}
function startGame(type){let cs=uniquePairs(getDeck().cards);if(type==='quick'){cs=uniqueCards(getDeck().cards);if(cs.length<2)return;let questions=shuffle(cs).slice(0,10).map(card=>({card,options:choiceSet(card,cs)}));game={type,questions,index:0,chosen:null,correct:0,done:false}}else{if(cs.length<2)return;let cards=shuffle(cs).slice(0,6);game={type,cards,matched:[],moves:0,done:false,locked:false,selection:null,wrong:null,left:shuffle(cards.map(c=>c.id)),right:shuffle(cards.map(c=>c.id)),tiles:shuffle(cards.flatMap(c=>[{id:c.id,side:'front'},{id:c.id,side:'back'}])),revealed:[]}}renderGames()}
function matchClick(id,side){let g=game;if(g.locked||g.matched.includes(id))return;if(!g.selection||g.selection.side===side){g.selection=g.selection?.id===id&&g.selection.side===side?null:{id,side};renderGames();return}g.moves++;if(g.selection.id===id){g.matched.push(id);g.selection=null;if(g.matched.length===g.cards.length)g.done=true;renderGames()}else{g.wrong=[g.selection,{id,side}];g.selection=null;g.locked=true;renderGames();setTimeout(()=>{if(game!==g)return;g.wrong=null;g.locked=false;renderGames()},650)}}
function memoryClick(i){let g=game;if(g.locked||g.revealed.includes(i)||g.matched.includes(g.tiles[i].id))return;g.revealed.push(i);if(g.revealed.length===2){g.moves++;const [a,b]=g.revealed.map(i=>g.tiles[i]);if(a.id===b.id&&a.side!==b.side){g.matched.push(a.id);g.revealed=[];if(g.matched.length===g.cards.length)g.done=true}else{g.locked=true;setTimeout(()=>{if(game!==g)return;g.revealed=[];g.locked=false;renderGames()},900)}}renderGames()}
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().trim().replace(/[\s\p{P}]+/gu,' ').trim();
function createTest(count,mode,reverse){let d=getDeck(),cs=d.cards.map(c=>reverse?{...c,front:c.back,back:c.front}:c),qs=shuffle(cs).slice(0,count).map((card,i)=>{let options=choiceSet(card,cs),type=mode==='written'||(mode==='mixed'&&i%2===1)?'written':'multiple';if(options.length<2)type='written';if(type==='written'&&!card.back.text&&options.length>=2)type='multiple';return {card,type,options,answer:null,correct:false,manual:false}});test={deck:d.name,mode,questions:qs,index:0,done:false,started:Date.now(),historyIndex:null};renderTest()}
function renderTest(){let cs=getDeck().cards;if(!test){$('#view').innerHTML=cs.length?'<div class="panel test-setup"><h2>Create a practice test</h2><p class="muted" style="margin-top:8px">Generate questions from your flashcards. Review your score and answers when finished.</p><form id="testForm"><div class="form-grid"><div class="field"><label for="testCount">Number of questions</label><input id="testCount" type="number" min="1" max="'+cs.length+'" value="'+Math.min(cs.length,10)+'" required></div><div class="field"><label for="testMode">Question type</label><select id="testMode"><option value="multiple">Multiple choice</option><option value="written">Written answer</option><option value="mixed">Mixed</option></select></div><div class="field"><label for="testDirection">Direction</label><select id="testDirection"><option value="front">Question → answer</option><option value="back">Answer → question</option></select></div></div><p class="muted">Questions are randomized. Written responses are exact-match graded; you can correct equivalent answers in the review. Image-only cards use choices when available.</p><div class="modal-actions"><button class="btn primary" type="submit">Start test →</button></div></form></div>':empty('Add flashcards before making a test');$('#testForm')?.addEventListener('submit',e=>{e.preventDefault();let count=Number($('#testCount').value);if(!Number.isInteger(count)||count<1||count>cs.length)return;createTest(count,$('#testMode').value,$('#testDirection').value==='back')});return}
let t=test;if(t.done){let correct=t.questions.filter(q=>q.correct).length,pct=Math.round(correct/t.questions.length*100);$('#view').innerHTML='<div class="panel"><div class="section-row"><h2>Test results</h2><button class="btn secondary" data-action="test-new">New test</button></div><div class="result-score">'+pct+'%</div><p><strong>'+correct+' of '+t.questions.length+' correct</strong> · '+Math.floor(t.elapsed/60000)+'m '+Math.floor(t.elapsed/1000%60)+'s</p><div class="progress" style="margin-top:13px"><span style="width:'+pct+'%"></span></div></div><div class="section-row" style="margin-top:23px"><h2>Review answers</h2></div><div class="review-list">'+t.questions.map((q,i)=>{let selected=q.type==='multiple'?q.options.find(o=>o.id===q.answer)?.side:null;return '<article class="panel review-item"><div class="toolbar"><span class="chip">'+(i+1)+'</span><span class="'+(q.correct?'correct-text':'wrong-text')+'">'+(q.correct?'✓ Correct':'✕ Incorrect')+'</span></div><h3>Question</h3><div class="review-answer">'+sideHTML(q.card.front)+'</div><h3>Your answer</h3><div class="review-answer">'+(q.type==='multiple'?(selected?sideHTML(selected):'Not answered'):esc(q.answer||'Not answered'))+'</div><h3>Correct answer</h3><div class="review-answer">'+sideHTML(q.card.back)+'</div>'+(q.type==='written'?'<button class="btn secondary" data-action="self-grade" data-index="'+i+'">'+(q.correct?'Mark incorrect':'Mark correct (equivalent answer)')+'</button>':'')+'</article>'}).join('')+'</div>';return}
let q=t.questions[t.index],answered=t.questions.filter(x=>x.answer!==null&&String(x.answer).trim()!=='').length;$('#view').innerHTML='<div class="section-row"><div><h2>Question '+(t.index+1)+' of '+t.questions.length+'</h2><p class="muted" style="margin-top:4px">'+answered+' answered · '+(q.type==='multiple'?'Multiple choice':'Written answer')+'</p></div><button class="btn secondary" data-action="test-finish">Finish test</button></div><div class="progress"><span style="width:'+((t.index+1)/t.questions.length*100)+'%"></span></div><div class="test-question"><div class="card-content small">'+sideHTML(q.card.front)+'</div></div>'+(q.type==='multiple'?'<div class="answers">'+q.options.map((o,i)=>'<button class="choice '+(q.answer===o.id?'selected':'')+'" data-action="test-choice" data-id="'+esc(o.id)+'" aria-pressed="'+(q.answer===o.id)+'"><span class="choice-letter">'+String.fromCharCode(65+i)+'</span><span class="choice-inner">'+sideHTML(o.side)+'</span></button>').join('')+'</div>':'<div class="field"><label for="writtenAnswer">Your answer</label><textarea id="writtenAnswer" placeholder="Type your answer here…">'+esc(q.answer||'')+'</textarea></div>')+'<div class="question-actions"><button class="btn secondary" data-action="test-prev" '+(!t.index?'disabled':'')+'>← Previous</button><button class="btn primary" data-action="'+(t.index===t.questions.length-1?'test-finish':'test-next')+'">'+(t.index===t.questions.length-1?'Finish test':'Next →')+'</button></div><div class="toolbar" style="margin-top:20px;gap:6px">'+t.questions.map((x,i)=>'<button class="icon-btn" style="font-size:.78rem;'+(i===t.index?'border:2px solid var(--primary);':x.answer!==null&&String(x.answer).trim()?'background:var(--light);':'')+'" data-action="test-jump" data-index="'+i+'" aria-label="Go to question '+(i+1)+'">'+(i+1)+'</button>').join('')+'</div>';$('#writtenAnswer')?.addEventListener('input',e=>{q.answer=e.target.value;let b=$('[data-action="test-jump"][data-index="'+t.index+'"]');if(b)b.style.background=q.answer.trim()?'var(--light)':'white';let n=t.questions.filter(x=>x.answer!==null&&String(x.answer).trim()!=='').length;$('#view .section-row p').textContent=n+' answered · Written answer'})}
function finishTest(){let t=test;let un=t.questions.filter(q=>q.answer===null||!String(q.answer).trim()).length;if(!confirm(un?'Finish with '+un+' unanswered question(s)?':'Finish and grade this test?'))return;t.questions.forEach(q=>q.correct=q.type==='multiple'?q.answer===q.card.id:!!norm(q.card.back.text)&&norm(q.answer)===norm(q.card.back.text));t.done=true;t.elapsed=Date.now()-t.started;data.history.unshift({deck:t.deck,date:new Date().toISOString(),correct:t.questions.filter(q=>q.correct).length,total:t.questions.length,mode:t.mode});data.history=data.history.slice(0,200);t.historyRecord=data.history[0];persist();renderTest()}
function history(){showModal('Test history',data.history.length?'<div class="scroll-list">'+data.history.map(h=>'<div class="history-item"><div><strong>'+esc(h.deck)+'</strong><small>'+esc(new Date(h.date).toLocaleString())+' · '+esc(h.mode)+'</small></div><strong>'+h.correct+'/'+h.total+' ('+Math.round(h.correct/h.total*100)+'%)</strong></div>').join('')+'</div><div class="modal-actions"><button class="btn quiet danger" id="clearHistory">Clear history</button><button class="btn primary" data-close>Close</button></div>':'<div class="empty"><h2>No tests yet</h2><p>Complete a practice test to see your scores here.</p><button class="btn primary" data-close>Close</button></div>',el=>{el.querySelector('[data-close]').onclick=closeModal;el.querySelector('#clearHistory')?.addEventListener('click',()=>{if(confirm('Clear all test history?')){data.history=[];persist();closeModal();toast('Test history cleared')}})})}
function exportBackup(){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Flashcard-Studio-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Backup exported')}
async function importBackup(file,fromSync=false){if(!file)return false;if(deviceSync?.busy()&&!fromSync){toast('Wait for Device Sync to finish before restoring a backup.');return false}try{const next=validate(JSON.parse(await file.text()));if(!confirm('Restore this backup? It will replace all current decks, cards and test history. Export a backup first if needed.'))return false;if(deviceSync?.busy()&&!fromSync){toast('Wait for Device Sync to finish before restoring a backup.');return false}const revision=sequence;deviceSync?.pauseAfterRestore();await replaceWorkspace(next,revision,()=>true,false);toast('Backup restored');return true}catch(e){toast(e.message||'Unable to import backup.');return false}}
function act(action,el){let d=getDeck(),id=el?.dataset.id,c=d.cards.find(x=>x.id===id),current=activeCard();switch(action){
case 'add-card':cardEditor();break;
case 'edit-active':if(current)cardEditor(current.id);break;
case 'edit-card':if(c)cardEditor(c.id);break;
case 'delete-card':if(c&&confirm('Delete this flashcard?')){d.cards=d.cards.filter(x=>x.id!==c.id);resetStudy();persist();render();toast('Flashcard deleted')}break;
case 'duplicate-card':if(c){let dup=JSON.parse(JSON.stringify(c));dup.id=uid();dup.mastered=false;d.cards.splice(d.cards.indexOf(c)+1,0,dup);resetStudy(dup.id);persist();render();toast('Flashcard copied')}break;
case 'study-card':if(c){view='study';studyFilter='all';shuffled=false;resetStudy(c.id);render()}break;
case 'favorite':if(current){current.favorite=!current.favorite;if(studyFilter==='favorite'&&!current.favorite){order.splice(position,1);position=Math.max(0,Math.min(position,order.length-1));flipped=false}persist();renderStudy()}break;
case 'star-card':if(c){c.favorite=!c.favorite;persist();drawGrid()}break;
case 'flip':if(current){flipped=!flipped;renderStudy()}break;
case 'shuffle':shuffled=!shuffled;resetStudy();renderStudy();toast(shuffled?'Cards shuffled':'Original order restored');break;
case 'previous':if(position>0){position--;flipped=false;renderStudy()}break;
case 'next':if(position<order.length-1){position++;flipped=false;renderStudy()}break;
case 'learning':case 'mastered':if(current){current.mastered=action==='mastered';if(studyFilter==='learning'&&current.mastered){order.splice(position,1);position=Math.max(0,Math.min(position,order.length-1));flipped=false}else if(position<order.length-1){position++;flipped=false}else{flipped=false}persist();renderStudy();toast(action==='mastered'?'Marked mastered':'Marked still learning')}break;
case 'clear-study':studyFilter='all';resetStudy();renderStudy();break;
case 'game-start':startGame(el.dataset.type);break;
case 'game-exit':if(game?.done||confirm('Leave this game?')){game=null;renderGames()}break;
case 'match':matchClick(id,el.dataset.side);break;
case 'memory':memoryClick(Number(el.dataset.index));break;
case 'quick-choice':if(game.chosen===null){game.chosen=id;if(id===game.questions[game.index].card.id)game.correct++;renderGames()}break;
case 'quick-next':if(game.index===game.questions.length-1)game.done=true;else{game.index++;game.chosen=null}renderGames();break;
case 'test-choice':test.questions[test.index].answer=id;renderTest();break;
case 'test-prev':if(test.index>0)test.index--;renderTest();break;
case 'test-next':if(test.index<test.questions.length-1)test.index++;renderTest();break;
case 'test-jump':test.index=Number(el.dataset.index);renderTest();break;
case 'test-finish':finishTest();break;
case 'test-new':test=null;renderTest();break;
case 'self-grade':{let q=test.questions[Number(el.dataset.index)];q.correct=!q.correct;if(test.historyRecord&&data.history.includes(test.historyRecord)){test.historyRecord.correct=test.questions.filter(q=>q.correct).length;persist()}renderTest();break}
}}
document.addEventListener('click',e=>{if(syncApplying||!data)return;let b=e.target.closest('button');if(!b||b.disabled)return;if(b.dataset.deck)selectDeck(b.dataset.deck);else if(b.dataset.view)setView(b.dataset.view);else if(b.dataset.action)act(b.dataset.action,b)});
document.addEventListener('keydown',e=>{if(syncApplying){e.preventDefault();return}if(e.key==='Escape'){if(modalClose)closeModal();else setMenu(false);return}if(!data||modalClose||view!=='study'||e.target.closest('input,textarea,select,button,[contenteditable]'))return;if(e.key===' '){e.preventDefault();act('flip')}if(e.key==='ArrowLeft'){e.preventDefault();act('previous')}if(e.key==='ArrowRight'){e.preventDefault();act('next')}});
$('#menuToggle').onclick=()=>setMenu(!$('#sidebar').classList.contains('open'));$('#scrim').onclick=()=>setMenu(false);$('#homeLink').onclick=e=>{e.preventDefault();if(data)setView('study')};$('#addDeck').onclick=()=>{if(data){if((game&&!game.done)||(test&&!test.done)){if(!confirm('Leave this activity to create a deck?'))return}deckEditor(false)}};$('#topAdd').onclick=()=>{if(data)cardEditor()};$('#editDeck').onclick=()=>{if(data)deckEditor(true)};$('#deleteDeck').onclick=()=>{if(!data)return;let d=getDeck();if(!confirm('Delete "'+d.name+'" and all '+d.cards.length+' flashcards? This cannot be undone.'))return;data.decks=data.decks.filter(x=>x.id!==d.id);if(!data.decks.length){const id=uid();data.decks.push({id,name:'My flashcards',description:'',color:palette[0],cards:[]})}data.active=data.decks[0].id;view='study';game=test=null;studyFilter=cardFilter='all';search='';shuffled=false;resetStudy();persist();render();toast('Deck deleted')};$('#historyBtn').onclick=()=>{if(data)history()};$('#backupBtn').onclick=$('#mobileBackup').onclick=()=>{if(data)exportBackup()};$('#importBtn').onclick=()=>$('#importFile').click();$('#importFile').onchange=e=>{importBackup(e.target.files[0]);e.target.value=''};
// Download a real multipage PDF containing every card in the chosen deck(s).
function openPdfExport(){
  if(!data.decks.some(d=>d.cards.length)){toast('Add flashcards before downloading a PDF.');return}
  const deck=getDeck(), allCount=data.decks.reduce((n,d)=>n+d.cards.length,0);
  showModal('Download flashcards as PDF',
    '<form id="pdfForm"><div class="field"><label for="pdfScope">Flashcards to include</label><select id="pdfScope">'+
    '<option value="current" '+(!deck.cards.length?'disabled':'')+'>'+esc(deck.name)+' ('+deck.cards.length+' cards)</option>'+
    '<option value="all" '+(!deck.cards.length?'selected':'')+'>All decks ('+allCount+' cards)</option></select></div>'+
    '<div class="field" style="margin-top:14px"><label for="pdfFormat">Paper size</label><select id="pdfFormat"><option value="letter">US Letter (8.5 × 11 in)</option><option value="a4">A4 (210 × 297 mm)</option></select></div>'+
    '<p class="muted" style="margin-top:14px">Includes every question, answer and image, even if your current study view is filtered.</p>'+
    '<p class="muted" id="pdfProgress" aria-live="polite" style="margin-top:12px"></p>'+
    '<div id="pdfReady" hidden><p class="correct-text">PDF ready. If your download does not start, use the button below.</p><a class="btn secondary" id="pdfFileLink" download>Download PDF again</a></div>'+
    '<div class="modal-actions"><button class="btn secondary" type="button" data-close>Close</button><button class="btn primary" type="submit" id="pdfGenerate">⇩ Download PDF</button></div></form>',el=>{
    el.querySelector('[data-close]').onclick=closeModal;
    let objectUrl=null;
    el.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const btn=el.querySelector('#pdfGenerate'),notice=el.querySelector('#pdfProgress'),ready=el.querySelector('#pdfReady');
      if(btn.disabled)return;
      if(!globalThis.FlashcardPDF){notice.textContent='PDF export could not load. Make sure all website files were extracted.';return}
      const scope=el.querySelector('#pdfScope').value, format=el.querySelector('#pdfFormat').value;
      const selected=scope==='all'?data.decks.filter(d=>d.cards.length):[getDeck()];
      if(!selected.some(d=>d.cards.length)){notice.textContent='There are no flashcards to export.';return}
      const decks=typeof structuredClone==='function'?structuredClone(selected):JSON.parse(JSON.stringify(selected));
      const name=(scope==='all'?'All-Flashcards':decks[0].name).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/\s+/g,'-').replace(/^[.-]+|[.-]+$/g,'').slice(0,100)||'Flashcards';
      ready.hidden=true;btn.disabled=true;btn.textContent='Creating PDF…';notice.textContent='Preparing flashcards…';
      el.querySelector('#pdfScope').disabled=el.querySelector('#pdfFormat').disabled=true;
      try{
        const blob=await FlashcardPDF.make(decks,(done,total)=>{notice.textContent='Preparing flashcard '+done+' of '+total+'…'},format);
        if(!el.isConnected)return;
        if(objectUrl)URL.revokeObjectURL(objectUrl);
        const url=URL.createObjectURL(blob);objectUrl=url;const a=el.querySelector('#pdfFileLink');
        a.href=url;a.download=name+'.pdf';ready.hidden=false;notice.textContent='';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(url),30*60*1000);
        toast('PDF created');
      }catch(err){notice.textContent=err?.message||'The PDF could not be created. Please try again.'}
      finally{btn.disabled=false;btn.textContent='⇩ Download PDF';el.querySelector('#pdfScope').disabled=el.querySelector('#pdfFormat').disabled=false}
    };
  });
}
$('#pdfBtn').onclick=()=>{if(data)openPdfExport()};

// A zero-height inline marker exposes the true font baseline. Snap it to the
// nearest printed rule, then matching line-height keeps every wrap on a rule.
let rulingObserver=null, rulingFrame=0, observedRuling=null;
function ruleBaselineShift(baseline, origin, step){
  const offset=baseline-origin;
  // Blue rule is the final one-pixel stripe in each repeating interval.
  return Math.round((offset+0.5)/step)*step-0.5-offset;
}
function alignStudyRuling(){
  const paper=document.querySelector('.flashcard.back .card-content');
  const words=paper?.querySelector('.text');
  if(!words)return;
  let marker=words.querySelector('.rule-baseline');
  if(!marker){
    marker=document.createElement('span');
    marker.className='rule-baseline';
    marker.setAttribute('aria-hidden','true');
    words.prepend(marker);
  }
  const step=parseFloat(getComputedStyle(paper).getPropertyValue('--rule-step'));
  if(!Number.isFinite(step)||step<=0)return;
  // Reset the prior adjustment before measuring, so resizing never accumulates drift.
  words.style.setProperty('--baseline-shift','0px');
  const origin=paper.getBoundingClientRect().top;
  const baseline=marker.getBoundingClientRect().top;
  words.style.setProperty('--baseline-shift',ruleBaselineShift(baseline,origin,step)+'px');
}
function scheduleStudyRuling(){
  if(typeof window==='undefined')return;
  if(rulingFrame)window.cancelAnimationFrame(rulingFrame);
  rulingFrame=window.requestAnimationFrame(()=>{rulingFrame=0;alignStudyRuling()});
}
function observeStudyRuling(){
  if(typeof window==='undefined')return;
  rulingObserver?.disconnect();
  observedRuling=document.querySelector('.flashcard.back .card-content');
  if(!observedRuling)return;
  // Run immediately for the first render and once more after layout/font settling.
  alignStudyRuling();
  scheduleStudyRuling();
  if('ResizeObserver' in window){
    rulingObserver=new ResizeObserver(scheduleStudyRuling);
    rulingObserver.observe(observedRuling);
    observedRuling.querySelectorAll('.text,img').forEach(node=>rulingObserver.observe(node));
  }
  observedRuling.querySelectorAll('img').forEach(img=>img.addEventListener('load',scheduleStudyRuling,{once:true}));
}
if(typeof window!=='undefined'){
  window.addEventListener('resize',scheduleStudyRuling);
  document.fonts?.ready.then(scheduleStudyRuling);
}

// Atomic replacement: complete local persistence before changing the visible workspace.
async function replaceWorkspace(next,expectedRevision,guard,preserveActive=true){
  if(syncApplying||sequence!==expectedRevision||!guard())throw Error('Local data or activity changed; nothing was replaced.');
  await saveQueue.catch(()=>{});
  if(syncApplying||sequence!==expectedRevision||!guard())throw Error('Local data or activity changed; nothing was replaced.');
  if(preserveActive&&next.decks.some(d=>d.id===data.active))next.active=data.active;
  const payload=JSON.stringify(next),lockTargets=[...document.querySelectorAll('.topbar,.app')],previousInert=lockTargets.map(el=>el.inert);
  syncApplying=true;lockTargets.forEach(el=>el.inert=true);
  const shield=document.createElement('div');shield.className='sync-apply-shield';shield.innerHTML='<div class="panel">Saving verified flashcards…</div>';document.body.append(shield);
  try{
    if(storage==='idb')await dbWrite(payload);
    else if(storage==='local')localStorage.setItem('flashcard-studio-v1',payload);
    else throw Error('Local storage is unavailable. Your existing flashcards were not replaced.');
    data=next;++sequence;status('✓ Saved');view='study';game=test=null;search='';studyFilter=cardFilter='all';shuffled=false;resetStudy();render();setMenu(false);
  }catch(e){status('Local replacement failed');throw Error('Could not save the replacement locally. Your previous flashcards were retained. Download a backup and check Storage Manager.')}
  finally{shield.remove();lockTargets.forEach((el,i)=>el.inert=previousInert[i]);syncApplying=false}
}
function syncEditing(){return syncApplying||!!modalClose&&!document.querySelector('#ds-panel')}
function syncBlocked(){return syncEditing()||!!(game&&!game.done)||!!(test&&!test.done)}
if(globalThis.FlashcardDeviceSync){
  deviceSync=FlashcardDeviceSync.install({
    ready:()=>!!data,
    revision:()=>sequence,
    snapshot:()=>typeof structuredClone==='function'?structuredClone(data):JSON.parse(JSON.stringify(data)),
    validate,
    apply:(next,revision,guard)=>replaceWorkspace(next,revision,guard,true),
    blocked:syncBlocked,
    editingOutsideSync:syncEditing,
    modal:showModal,
    closeMenu:()=>setMenu(false),
    toast,
    backup:exportBackup,
    restore:f=>importBackup(f,true),
    storage:()=>storage,
    save:persist
  });
}
init();
// Optional offline caching for a deployed static website; local file mode needs no worker.
if('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost')) {
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
}
