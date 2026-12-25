/* Local PDF generation — no server, external library, or network required. */
(function(global){
'use strict';
const encoder = new TextEncoder();
const bytes = value => typeof value === 'string' ? encoder.encode(value) : value;
const num = n => Number(n.toFixed(3)).toString();
const cp1252 = new Map([[0x20ac,128],[0x201a,130],[0x0192,131],[0x201e,132],[0x2026,133],[0x2020,134],[0x2021,135],[0x02c6,136],[0x2030,137],[0x0160,138],[0x2039,139],[0x0152,140],[0x017d,142],[0x2018,145],[0x2019,146],[0x201c,147],[0x201d,148],[0x2022,149],[0x2013,150],[0x2014,151],[0x02dc,152],[0x2122,153],[0x0161,154],[0x203a,155],[0x0153,156],[0x017e,158],[0x0178,159]]);
function textHex(text){
  let result='';
  for(const char of text){
    let n=char.codePointAt(0);
    if(!(n>=32&&n<=126)&&!(n>=160&&n<=255))n=cp1252.get(n);
    if(n===undefined)return null;
    result+=n.toString(16).padStart(2,'0');
  }
  return result;
}
function rgb(hex){return [1,3,5].map(i=>num(parseInt(hex.slice(i,i+2),16)/255)).join(' ')}
function decodeDataUrl(url){const raw=atob(url.slice(url.indexOf(',')+1));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function stream(dict,payload){const body=bytes(payload);return [bytes('<< '+dict+' /Length '+body.length+' >>\nstream\n'),body,bytes('\nendstream')]}
class PdfWriter{
  constructor(){this.objects=[null];this.catalog=this.reserve();this.pages=this.reserve();this.regular=this.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');this.bold=this.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');this.pageIds=[];}
  reserve(){this.objects.push(null);return this.objects.length-1}
  put(id,body){this.objects[id]=Array.isArray(body)?body:[bytes(body)]}
  add(body){const id=this.reserve();this.put(id,body);return id}
  addImage(w,h,buffer,filter){return this.add(stream('/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /'+filter,buffer))}
  addPage(page){
    const content=this.add(stream('',page.commands.join('\n')));
    const resources=[...page.images].map(id=>'/Im'+id+' '+id+' 0 R').join(' ');
    const id=this.add('<< /Type /Page /Parent '+this.pages+' 0 R /MediaBox [0 0 '+page.width+' '+page.height+'] /Resources << /Font << /F1 '+this.regular+' 0 R /F2 '+this.bold+' 0 R >> /XObject << '+resources+' >> >> /Contents '+content+' 0 R >>');
    this.pageIds.push(id);
  }
  build(){
    this.put(this.catalog,'<< /Type /Catalog /Pages '+this.pages+' 0 R >>');
    this.put(this.pages,'<< /Type /Pages /Count '+this.pageIds.length+' /Kids ['+this.pageIds.map(id=>id+' 0 R').join(' ')+'] >>');
    const chunks=[bytes('%PDF-1.4\n'),new Uint8Array([37,226,227,207,211,10])], offsets=[0];
    let length=chunks.reduce((n,a)=>n+a.length,0);
    for(let i=1;i<this.objects.length;i++){
      offsets[i]=length;
      const parts=[bytes(i+' 0 obj\n'),...this.objects[i],bytes('\nendobj\n')];
      for(const chunk of parts){chunks.push(chunk);length+=chunk.length}
    }
    const start=length;
    chunks.push(bytes('xref\n0 '+this.objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+this.objects.length+' /Root '+this.catalog+' 0 R >>\nstartxref\n'+start+'\n%%EOF\n'));
    return new Blob(chunks,{type:'application/pdf'});
  }
}
function canvas(width=1,height=1){const c=document.createElement('canvas');c.width=width;c.height=height;return c}
async function rgbBuffer(c){
  const ctx=c.getContext('2d'),rgba=ctx.getImageData(0,0,c.width,c.height).data;
  if(typeof CompressionStream==='function'){
    const pixels=new Uint8Array(c.width*c.height*3);
    for(let i=0,j=0;i<rgba.length;i+=4,j+=3){pixels[j]=rgba[i];pixels[j+1]=rgba[i+1];pixels[j+2]=rgba[i+2]}
    try{return {buffer:new Uint8Array(await new Response(new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()),filter:'FlateDecode'}}catch(e){}
  }
  return {buffer:decodeDataUrl(c.toDataURL('image/jpeg',0.985)),filter:'DCTDecode'};
}
function loadImage(src){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('A flashcard image could not be opened. Please replace that image and try again.'));image.src=src})}
function fontString(size,bold){return (bold?'700':'400')+' '+size+'px Arial, "Segoe UI", sans-serif'}
function wrapText(text,maxWidth,measure){
  const lines=[];
  for(const paragraph of String(text||'').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
    if(!paragraph){lines.push('');continue}
    let line='';
    const tokens=paragraph.match(/\S+|\s+/gu)||[];
    for(const token of tokens){
      if(measure(line+token)<=maxWidth){line+=token;continue}
      if(line.trim()){lines.push(line.trimEnd());line=''}
      if(/^\s+$/u.test(token))continue;
      if(measure(token)<=maxWidth){line=token;continue}
      for(const char of Array.from(token)){
        if(line&&measure(line+char)>maxWidth){lines.push(line);line=''}
        line+=char;
      }
    }
    if(line||!tokens.length)lines.push(line.trimEnd());
  }
  return lines;
}
async function make(decks,progress=()=>{},format='letter'){
  const writer=new PdfWriter();
  const size=format==='a4'?[595.28,841.89]:[612,792], W=size[0],H=size[1];
  const M=38, CW=W-M*2, INNER=CW-28, LINE=24, BOTTOM=H-43;
  const ink='#202942',muted='#6d758b',blue='#d5e5ef',red='#d0777f',border='#a2abbf';
  const meas=canvas().getContext('2d'), imageCache=new Map(), textImageCache=new Map();
  let page=null, y=0, pageNumber=0, activeDeck=null, done=0;
  const total=decks.reduce((sum,d)=>sum+d.cards.length,0);
  function measure(text,size,bold=false){meas.font=fontString(size,bold);return meas.measureText(text).width}
  function line(x1,y1,x2,y2,color,width=0.7){page.commands.push('q '+rgb(color)+' RG '+num(width)+' w '+num(x1)+' '+num(H-y1)+' m '+num(x2)+' '+num(H-y2)+' l S Q')}
  function rect(x,y,w,h,fill,stroke){page.commands.push('q '+(fill?rgb(fill)+' rg ':'')+(stroke?rgb(stroke)+' RG 0.75 w ':'')+[x,H-y-h,w,h].map(num).join(' ')+' re '+(fill&&stroke?'B':fill?'f':'S')+' Q')}
  function drawImage(id,x,top,w,h){page.images.add(id);page.commands.push('q '+num(w)+' 0 0 '+num(h)+' '+num(x)+' '+num(H-top-h)+' cm /Im'+id+' Do Q')}
  async function drawText(text,x,baseline,size=12,bold=false,color=ink,align='left'){
    text=String(text||'');if(!text)return;
    const width=measure(text,size,bold);
    if(align==='center')x-=width/2;
    const hex=textHex(text);
    if(hex!==null){
      page.commands.push('BT /'+(bold?'F2':'F1')+' '+num(size)+' Tf '+rgb(color)+' rg 1 0 0 1 '+num(x)+' '+num(H-baseline)+' Tm <'+hex+'> Tj ET');
      return;
    }
    // Preserve characters outside the PDF's standard font encoding at print resolution.
    const cacheKey=[text,size,bold,color].join('\u0000');
    let rendered=textImageCache.get(cacheKey);
    if(!rendered){
      const scale=4, pad=2, w=Math.max(1,Math.ceil((width+pad*2)*scale)),h=Math.ceil((size*1.7+pad*2)*scale);
      const c=canvas(w,h),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.scale(scale,scale);
      ctx.font=fontString(size,bold);ctx.textBaseline='alphabetic';ctx.fillStyle=color;
      const baselineOffset=pad+size*1.15;ctx.fillText(text,pad,baselineOffset);
      const encoded=await rgbBuffer(c);
      rendered={id:writer.addImage(w,h,encoded.buffer,encoded.filter),w:w/scale,h:h/scale,pad,baselineOffset};
      textImageCache.set(cacheKey,rendered);
    }
    drawImage(rendered.id,x-rendered.pad,baseline-rendered.baselineOffset,rendered.w,rendered.h);
  }
  async function embedded(src){
    if(imageCache.has(src))return imageCache.get(src);
    const im=await loadImage(src), naturalW=im.naturalWidth||im.width,naturalH=im.naturalHeight||im.height;
    if(!naturalW||!naturalH)throw Error('A flashcard image was empty. Please replace it and try again.');
    const scale=Math.min(1,2800/Math.max(naturalW,naturalH)),w=Math.max(1,Math.round(naturalW*scale)),h=Math.max(1,Math.round(naturalH*scale));
    const c=canvas(w,h),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(im,0,0,w,h);
    const encoded=await rgbBuffer(c);
    const result={id:writer.addImage(w,h,encoded.buffer,encoded.filter),ratio:w/h,pixelWidth:w};imageCache.set(src,result);return result;
  }
  async function sideItems(side){
    const result=[];
    for(const src of side.images||[]){
      const im=await embedded(src),w=Math.min(INNER,300*im.ratio,im.pixelWidth*0.75),h=w/im.ratio;
      // Display at no more than 300 points high, preserving aspect ratio and avoiding low-resolution image enlargement.
      result.push({type:'image',im,w,h,height:h+14});
    }
    if(side.text)for(const text of wrapText(side.text,INNER-8,t=>measure(t,13,true)))result.push({type:'text',text,height:LINE});
    return result.length?result:[{type:'text',text:'',height:LINE}];
  }
  async function nextPage(deck){
    if(page)writer.addPage(page);
    page={width:W,height:H,commands:[],images:new Set()};pageNumber++;activeDeck=deck;
    const color=/^#[0-9a-f]{6}$/i.test(deck.color||'')?deck.color:'#5366bd';
    rect(M,31,5,21,color,null);
    let titleY=47;
    for(const s of wrapText(deck.name||'Untitled deck',CW-20,t=>measure(t,20,true))){await drawText(s,M+13,titleY,20,true);titleY+=24}
    await drawText(deck.cards.length+' '+(deck.cards.length===1?'flashcard':'flashcards'),M,titleY,10,false,muted);
    const divider=titleY+12;line(M,divider,W-M,divider,'#e1e5f0');y=divider+13;
    line(M,H-34,W-M,H-34,'#e1e5f0');
    await drawText('Flashcard Studio',M,H-20,9,false,muted);
    await drawText('Page '+pageNumber,W-M-58,H-20,9,false,muted);
  }
  const blockHeight=items=>42+items.reduce((n,i)=>n+i.height,0);
  async function drawSide(items,number,back){
    let index=0, part=0;
    while(index<items.length){
      if(y+42+items[index].height>BOTTOM)await nextPage(activeDeck);
      const subset=[];let height=42;
      while(index<items.length&&y+height+items[index].height<=BOTTOM){const item=items[index++];subset.push(item);height+=item.height}
      if(!subset.length)throw Error('Could not fit a flashcard on the page.');
      const top=y;
      rect(M,top,CW,height,'#ffffff',border);
      const header=28;
      await drawText('CARD '+String(number).padStart(2,'0')+'   -   '+(back?'BACK / ANSWER':'FRONT / QUESTION')+(part?' (continued)':''),M+13,top+18,10,true,muted);
      line(M,top+header,W-M,top+header,back?red:'#e1e5f0',0.8);
      let cursor=top+header+3;
      for(const item of subset){
        if(item.type==='image'){
          drawImage(item.im.id,(W-item.w)/2,cursor+6,item.w,item.h);cursor+=item.height;
        }else{
          const baseline=cursor+LINE-4;
          if(back)line(M,baseline,W-M,baseline,blue,0.65);
          await drawText(item.text,W/2,baseline,13,true,ink,'center');cursor+=LINE;
        }
      }
      // Ruled bottom margin, with enough space for the final descenders.
      y=top+height+10;part++;
    }
  }
  for(const deck of decks){
    await nextPage(deck);
    if(!deck.cards.length){await drawText('No flashcards in this deck.',M,y+20,13,false,muted);continue}
    for(let i=0;i<deck.cards.length;i++){
      const c=deck.cards[i],front=await sideItems(c.front),back=await sideItems(c.back);
      const combined=blockHeight(front)+blockHeight(back)+10;
      // A normal-sized pair starts on a fresh page rather than being split.
      const freshY=38+24*wrapText(deck.name||'Untitled deck',CW-20,t=>measure(t,20,true)).length+35;
      if(y+combined>BOTTOM&&freshY+combined<=BOTTOM)await nextPage(deck);
      await drawSide(front,i+1,false);
      await drawSide(back,i+1,true);
      progress(++done,total);
      if(done%5===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  if(!page)throw Error('No decks are available to export.');
  writer.addPage(page);
  return writer.build();
}
global.FlashcardPDF={make,wrapText,textHex};
})(globalThis);
