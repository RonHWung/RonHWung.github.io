import {names, presets} from './views.js?v=stops1';

function readGroup(blob, header, group) {
  const table=new DataView(header), count=group.names.length;
  if(blob.size!==group.bytes || table.getUint32(0,true)!==count) throw Error('Incomplete view pack');
  let offset=4*(count+1);
  const images=[];
  for(let i=0;i<count;i++) {
    const end=offset+table.getUint32(4*(i+1),true);
    if(end<=offset || end>blob.size) throw Error('Invalid image size');
    images.push(blob.slice(offset,end,'image/webp'));offset=end;
  }
  if(offset!==blob.size) throw Error('Invalid pack length');
  return images;
}
async function decode(blob) {
  const img=new Image(), url=URL.createObjectURL(blob);
  try {img.src=url;await img.decode();return img;}
  catch(error){URL.revokeObjectURL(url);throw error;}
}

export function viewStore(addThumbnail, size) {
  const storage=globalThis.caches?.open('ronghuang-stops-v1').catch(()=>null);
  const compressed=new Map(), full=new Map(), decoding=new Map();
  const loaded=new Set(), bytes=new Map(), life=new AbortController();
  let manifest, closed=false;

  async function download(url, report) {
    const transfer=new AbortController();
    const stop=()=>transfer.abort();
    life.signal.addEventListener('abort',stop,{once:true});
    let timer;
    const arm=()=>{clearTimeout(timer);timer=setTimeout(stop,35000);};
    try {
      arm();
      const res=await fetch(url,{signal:transfer.signal});
      if(!res.ok) throw Error('HTTP '+res.status);
      if(!res.body) return await res.blob();
      const reader=res.body.getReader(),chunks=[];
      let size=0;
      while(true){
        const {value,done}=await reader.read();if(done) break;
        chunks.push(value);size+=value.byteLength;report(size);arm();
      }
      return new Blob(chunks);
    } finally {clearTimeout(timer);life.signal.removeEventListener('abort',stop);}
  }
  async function prepare(progress, quickReady) {
    if(!manifest){
      const res=await fetch('./stops-v1/index.json',{signal:life.signal});
      if(!res.ok) throw Error('Missing index');
      manifest=await res.json();
      if(manifest.flatMap(g=>g.names).length!==names.length ||
         new Set(manifest.flatMap(g=>g.names)).size!==names.length ||
         Object.values(presets).some(({name})=>!manifest[0].names.includes(name))) throw Error('Invalid view index');
    }
    const total=manifest.reduce((a,g)=>a+g.bytes,0), cache=await storage;
    const report=()=>progress([...bytes.values()].reduce((a,b)=>a+b,0),total);
    async function group(g){
      if(loaded.has(g.file)) return;
      const url=new URL('./stops-v1/'+g.file,document.baseURI).href;
      const credit=n=>{bytes.set(g.file,Math.min(g.bytes,n));report();};
      const unpack=async blob=>readGroup(blob,await blob.slice(0,4*(1+g.names.length)).arrayBuffer(),g);
      const cached=await cache?.match(url).catch(()=>null);
      let images, fresh;
      try{
        if(cached){
          try{images=await unpack(await cached.blob());}
          catch{await cache.delete(url).catch(()=>{});}
        }
        if(!images){fresh=await download(url,credit);images=await unpack(fresh);}
        for(let i=0;i<images.length;i++){
          if(closed) throw new DOMException('Closed','AbortError');
          const name=g.names[i], blob=images[i];
          if(compressed.has(name)) continue;
          const bitmap=globalThis.createImageBitmap && await createImageBitmap(blob,{
            resizeWidth:size,resizeHeight:size,resizeQuality:'medium'
          }).catch(()=>null);
          const img=bitmap || await decode(blob);
          try{addThumbnail(name,img);}
          finally{if(bitmap) bitmap.close();else URL.revokeObjectURL(img.src);}
          compressed.set(name,blob);
        }
        if(fresh && cache) await cache.put(url,new Response(fresh)).catch(()=>{});
        loaded.add(g.file);credit(g.bytes);
      } catch(error){bytes.delete(g.file);report();throw error;}
    }
    report();
    await group(manifest[0]);await quickReady();
    const queue=manifest.slice(1).filter(g=>!loaded.has(g.file));
    let failure;
    async function worker(){
      while(!failure && queue.length){
        try{await group(queue.shift());}catch(error){failure=error;}
      }
    }
    await Promise.all(Array.from({length:3},worker));
    if(failure) throw failure;
    if(names.some(n=>!compressed.has(n))) throw Error('Missing view');
  }
  function image(name){
    if(full.has(name)) return Promise.resolve(full.get(name));
    if(decoding.has(name)) return decoding.get(name);
    const task=decode(compressed.get(name)).then(img=>{
      if(closed){URL.revokeObjectURL(img.src);throw new DOMException('Closed','AbortError');}
      img.dataset.frame=name;full.set(name,img);
      if(full.size>3){
        for(const [key,old] of full) if(old!==img&&!old.isConnected){full.delete(key);URL.revokeObjectURL(old.src);break;}
      }
      return img;
    }).finally(()=>decoding.delete(name));
    decoding.set(name,task);return task;
  }
  window.addEventListener('pagehide',()=>{
    closed=true;life.abort();
    for(const img of full.values())URL.revokeObjectURL(img.src);
  },{once:true});
  return {prepare,image};
}
