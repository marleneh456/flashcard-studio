// Flashcard Studio private GitHub storage. No credentials are persisted.
(function(global){
'use strict';
const ROOT='flashcard-studio',MANIFEST=ROOT+'/manifest.json',CHUNK=768*1024,MAX=250*1024*1024,MAX_MANIFEST=768*1024;
const utf=s=>new TextEncoder().encode(s),decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
const isHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
async function hash(b){const h=await crypto.subtle.digest('SHA-256',b);return Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('')}
function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)}
function un64(s){const str=atob(String(s).replace(/\s/g,''));return Uint8Array.from(str,c=>c.charCodeAt(0))}
const pathFor=h=>ROOT+'/chunks/'+h+'.bin';
function decision(local,remote,last){if(!remote)return 'empty';if(local===remote)return 'equal';if(!last)return 'conflict';if(local===last)return 'download';if(remote===last)return 'upload';return 'conflict'}
async function plan(data){
  const chunks=new Map(), decks=[];let total=0;
  for(const deck of data.decks){
    const groups=[];
    // Fixed groups keep edits to a few cards from rewriting the entire collection.
    for(let i=0;i<deck.cards.length;i+=16){
      const group=utf(JSON.stringify(deck.cards.slice(i,i+16)));
      total+=group.length;if(total>MAX)throw Error('This collection exceeds the 250 MiB sync limit. Local backups and PDF export still work.');
      const parts=[];for(let offset=0;offset<group.length;offset+=CHUNK){
        const b=group.subarray(offset,offset+CHUNK),h=await hash(b);
        if(!chunks.has(h))chunks.set(h,b);
        parts.push({hash:h,size:b.length});
      }
      groups.push({hash:await hash(group),size:group.length,parts});
    }
    decks.push({id:deck.id,name:deck.name,description:deck.description,color:deck.color,groups});
  }
  const payload={decks,history:data.history},h=await hash(utf(JSON.stringify(payload)));
  const manifest={version:1,app:ROOT,hash:h,payload};
  const manifestBytes=utf(JSON.stringify(manifest));
  if(manifestBytes.length>MAX_MANIFEST)throw Error('The shared manifest is too large. Export a local backup instead.');
  return {hash:h,manifest,manifestBytes,chunks};
}
async function verifyManifest(root){
  if(!root||root.version!==1||root.app!==ROOT||!isHash(root.hash)||!root.payload||!Array.isArray(root.payload.decks)||!Array.isArray(root.payload.history)||!root.payload.decks.length)throw Error('This is not a valid Flashcard Studio shared manifest.');
  let total=0;const ids=new Set();
  for(const d of root.payload.decks){
    if(!d||typeof d.id!=='string'||ids.has(d.id)||typeof d.name!=='string'||typeof d.description!=='string'||typeof d.color!=='string'||!Array.isArray(d.groups))throw Error('Invalid deck information in GitHub. Local data unchanged.');
    ids.add(d.id);
    for(const g of d.groups){
      if(!g||!isHash(g.hash)||!Number.isInteger(g.size)||g.size<2||g.size>MAX||!Array.isArray(g.parts)||g.parts.length!==Math.ceil(g.size/CHUNK))throw Error('Invalid flashcard group in GitHub.');
      total+=g.size;if(total>MAX)throw Error('The shared collection exceeds the 250 MiB sync limit.');
      let offset=0;for(const p of g.parts){
        if(!p||!isHash(p.hash)||!Number.isInteger(p.size)||p.size!==Math.min(CHUNK,g.size-offset))throw Error('Invalid flashcard chunk size.');
        offset+=p.size;
      }
      if(offset!==g.size)throw Error('Invalid flashcard group size.');
    }
  }
  if(await hash(utf(JSON.stringify(root.payload)))!==root.hash)throw Error('The GitHub manifest failed its integrity check. Local data unchanged.');
  return root;
}
class GitHubStore{
  constructor(repo,token,fetcher){
    repo=String(repo).trim();token=String(token).trim();
    if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||/\/\.{1,2}$/.test(repo)||repo.endsWith('.git'))throw Error('Enter your username/repository name (not the website URL).');
    if(!token.startsWith('github_pat_')||!/^github_pat_[A-Za-z0-9_]+$/.test(token))throw Error('Enter a fine-grained GitHub personal access token.');
    // Call the native browser fetch with Window as its receiver. Saving it directly
    // as a method of GitHubStore can produce an Illegal invocation in browsers.
    this.repo=repo;this.token=token;this.fetcher=fetcher||((url,options)=>global.fetch(url,options));this.branch=null;
  }
  async request(path,{method='GET',body,missing=false,raw=false}={}){
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
    try{
      let r;try{r=await this.fetcher('https://api.github.com/repos/'+this.repo+path,{method,headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json',Authorization:'Bearer '+this.token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},credentials:'omit',cache:'no-store',redirect:'error',signal:ctrl.signal,body:body?JSON.stringify(body):undefined})}catch(e){
        if(e?.name==='AbortError')throw Error('GitHub request timed out. Check your connection and try again.');
        if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Your device is offline. Reconnect to the internet and try again.');
        if(/illegal invocation/i.test(String(e?.message||'')))throw Error('Browser connection method failed. Refresh the updated HTTPS website and try again.');
        // Do not expose request headers, tokens, URLs with parameters, or raw exception
        // details in diagnostics. Fetch failures can be network, browser security or redirects.
        throw Error('Connection to api.github.com could not be established (network/browser restriction). Open https://api.github.com/ in a new tab to check access, then try connecting again.');
      }
      if(missing&&r.status===404)return null;
      if(!r.ok){
        if(r.status===401)throw Error('GitHub token is invalid or expired. Disconnect and reconnect with a valid token.');
        if(r.status===403||r.status===429)throw Error('GitHub denied access or rate-limited the request. Check Contents: Read and write, and wait before trying again.');
        if(r.status===404)throw Error('Private repository not found, or the token does not have access.');
        if(r.status===409||r.status===422)throw Error('GitHub rejected this write. Another device may have synced first. Check both copies and try again.');
        throw Error('GitHub request failed (HTTP '+r.status+').');
      }
      return raw?new Uint8Array(await r.arrayBuffer()):await r.json();
    }finally{clearTimeout(timer)}
  }
  async verify(){
    const repo=await this.request('');
    if(repo.private!==true||repo.has_pages!==false)throw Error('Use a PRIVATE data repository with GitHub Pages disabled. No data was uploaded.');
    if(!repo.default_branch)throw Error('Initialize the private repository with a README.');
    if(this.branch&&this.branch!==repo.default_branch)throw Error('The default branch changed. Disconnect and reconnect.');
    this.branch=repo.default_branch;
  }
  url(path){return '/contents/'+path+'?ref='+encodeURIComponent(this.branch)}
  async remote(){
    const obj=await this.request(this.url(MANIFEST),{missing:true});
    if(!obj)return null;
    if(obj.type!=='file'||typeof obj.sha!=='string'||obj.encoding!=='base64'||typeof obj.content!=='string'||obj.size>MAX_MANIFEST)throw Error('The shared manifest is invalid or too large.');
    const b=un64(obj.content);if(b.length>MAX_MANIFEST)throw Error('The shared manifest is too large.');
    let root;try{root=JSON.parse(decode(b))}catch(e){throw Error('The shared manifest is damaged. Local data unchanged.')}
    await verifyManifest(root);return {sha:obj.sha,root,hash:root.hash};
  }
  async readChunk(part,missing=false){
    const b=await this.request(this.url(pathFor(part.hash)),{raw:true,missing});
    if(b===null)return null;
    if(b.length!==part.size||await hash(b)!==part.hash)throw Error('A shared flashcard chunk is damaged. Local data unchanged.');
    return b;
  }
  async putChunk(h,b){
    const part={hash:h,size:b.length};
    const existing=await this.readChunk(part,true);if(existing)return;
    try{await this.request('/contents/'+pathFor(h),{method:'PUT',body:{message:'Store flashcard data chunk',content:b64(b),branch:this.branch}})}
    catch(err){const restored=await this.readChunk(part,true);if(!restored)throw err}
  }
  async upload(snapshot,remote,progress=()=>{}){
    await this.verify();
    const referenced=new Set();
    if(remote)for(const deck of remote.root.payload.decks)for(const g of deck.groups)for(const p of g.parts)referenced.add(p.hash);
    let done=0;const pending=[...snapshot.chunks].filter(([h])=>!referenced.has(h));
    for(const [h,b] of pending){progress(done,pending.length,'Uploading new or changed card data');await this.putChunk(h,b);done++;progress(done,pending.length,'Uploading new or changed card data')}
    await this.verify();
    // Use the originally read SHA. A concurrent manifest update is rejected, not overwritten.
    // A new file is created only when no manifest existed at the start.
    const result=await this.request('/contents/'+MANIFEST,{method:'PUT',body:{message:'Update Flashcard Studio collection',content:b64(snapshot.manifestBytes),branch:this.branch,...(remote?{sha:remote.sha}:{})}});
    if(!result?.content?.sha)throw Error('GitHub did not confirm the shared file. Sync again before replacing local data.');
    return {hash:snapshot.hash,sha:result.content.sha};
  }
  async download(remote,localPlan,progress=()=>{}){
    const root=await verifyManifest(remote.root),decks=[];
    const groups=root.payload.decks.reduce((n,d)=>n+d.groups.length,0);let done=0;
    for(const d of root.payload.decks){
      const cards=[];
      for(const g of d.groups){
        progress(done,groups,'Downloading and verifying flashcards');
        const buffer=new Uint8Array(g.size);let offset=0;
        for(let i=0;i<g.parts.length;i+=4){
          const batch=g.parts.slice(i,i+4);
          const parts=await Promise.all(batch.map(p=>{const cached=localPlan?.chunks.get(p.hash);return cached&&cached.length===p.size?cached:this.readChunk(p)}));
          for(const part of parts){buffer.set(part,offset);offset+=part.length}
        }
        if(await hash(buffer)!==g.hash)throw Error('A downloaded group failed verification. Local data unchanged.');
        let group;try{group=JSON.parse(decode(buffer))}catch(e){throw Error('A downloaded flashcard group is invalid.')}
        if(!Array.isArray(group)||group.length<1||group.length>16)throw Error('Invalid downloaded flashcard group.');
        cards.push(...group);progress(++done,groups,'Downloading and verifying flashcards');
      }
      decks.push({id:d.id,name:d.name,description:d.description,color:d.color,cards});
    }
    return {version:1,decks,active:decks[0].id,history:root.payload.history};
  }
}
global.FlashcardSyncCore={GitHubStore,plan,decision,verifyManifest,hash,CHUNK,MAX};
})(globalThis);
