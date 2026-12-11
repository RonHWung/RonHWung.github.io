import {motionRings} from './views.js';

const network = navigator.connection;
const compact = matchMedia('(pointer: coarse), (max-width: 720px)').matches ||
  navigator.deviceMemory <= 4 || network?.saveData || ['slow-2g','2g','3g'].includes(network?.effectiveType);
const profile = compact ? 'compact' : 'large';
const directory = './spin-v1/';
const overviewSize = compact ? 144 : 208;
const detailSize = compact ? 192 : 448;
const detailCount = band => compact ? Math.ceil(motionRings[band]/2) : motionRings[band];
// [latitude band, azimuth count], in atlas order.
const layout = {mid:[[18,32]], up:[[22,24],[28,16],[32,8],[36,1]],
  down:[[14,24],[8,16],[4,8],[0,1]]};

async function decode(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

// Each latitude pack contains a little-endian size table followed by ordinary WebP sheets.
async function unpack(blob, band) {
  const count = Math.ceil(detailCount(band)/4);
  const header = new DataView(await blob.slice(0,4*(1+count)).arrayBuffer());
  if (header.getUint32(0,true) !== count) throw Error('Invalid motion pack');
  let offset = header.byteLength;
  const sheets = [];
  for (let i=1;i<=count;i++) {
    const end = offset + header.getUint32(i*4,true);
    if (end<=offset || end>blob.size) throw Error('Invalid sheet size');
    sheets.push(blob.slice(offset,end,'image/webp'));
    offset=end;
  }
  if (offset!==blob.size) throw Error('Incomplete motion pack');
  return sheets;
}

export function motionCache(redraw, button) {
  const previews = [];
  const packs = new Map();
  const decoded = new Map();
  const decoding = new Set();
  const fetching = new Set();
  const retryAt = new Map();
  const storage = globalThis.caches?.open('ronghuang-spin-v1').catch(()=>null);
  let wantedBand=18, previousIndex=0, direction=1, ready=false, loadAll=false, dwellTimer;
  let eligibleAt=0;
  const controller = new AbortController();
  const sizeLabel=compact?'8.6 MiB':'36.7 MiB';
  function label() {
    if (!button) return;
    button.textContent = packs.size===motionRings.length ? '转动视角已就绪' :
      loadAll ? '预载中 '+packs.size+'/'+motionRings.length : '预载全部转动视角';
    button.title = '当前设备的转动包约 '+sizeLabel+'；高清定格按需载入';
    button.disabled = loadAll || packs.size===motionRings.length;
  }
  async function overview(name) {
    const image=await decode(directory+profile+'-'+name+'.webp');
    let offset=0;
    for(const [band,count] of layout[name]) {
      previews.push({image,band,count,offset});
      offset+=count;
    }
    redraw();
  }
  async function loadBand(band) {
    fetching.add(band);
    const url=new URL(directory+profile+'-'+band+'.pack',document.baseURI).href;
    try {
      const cache=await storage;
      const cached=await cache?.match(url).catch(()=>null);
      const response=cached || await fetch(url,{signal:controller.signal});
      if(!response.ok) throw Error('Motion pack unavailable');
      const blob=await response.blob();
      const sheets=await unpack(blob,band);
      packs.set(band,sheets);
      if(!cached && cache) cache.put(url,new Response(blob)).catch(()=>{});
      retryAt.delete(band);
    } catch {
      retryAt.set(band,Date.now()+5000);
      loadAll=false;
    } finally {
      fetching.delete(band);
      if(!controller.signal.aborted) {label();redraw();pump();}
    }
  }
  function pump() {
    if(!ready || controller.signal.aborted) return;
    if (!loadAll && performance.now()<eligibleAt) return;
    const queue=loadAll ? motionRings.map((_,i)=>i).sort((a,b)=>Math.abs(a-wantedBand)-Math.abs(b-wantedBand)) : [wantedBand];
    for(const band of queue) {
      if(fetching.size>=2) break;
      if(!fetching.has(band) && !packs.has(band) && !(retryAt.get(band)>Date.now())) loadBand(band);
    }
  }
  async function decodeSheet(band,sheet) {
    const key=band+'-'+sheet;
    if(decoded.has(key)||decoding.has(key)||decoding.size>=3||retryAt.get(key)>Date.now()) return;
    const blob=packs.get(band)?.[sheet];
    if(!blob) return;
    decoding.add(key);
    try {
      let image;
      if(globalThis.createImageBitmap) image=await createImageBitmap(blob).catch(()=>null);
      if(!image) {
        const url=URL.createObjectURL(blob);
        try {image=await decode(url);} finally {URL.revokeObjectURL(url);}
      }
      decoded.set(key,image);
      if(decoded.size>6) {
        const oldest=decoded.keys().next().value;
        decoded.get(oldest).close?.();
        decoded.delete(oldest);
      }
    } catch {retryAt.set(key,Date.now()+5000);}
    finally {decoding.delete(key);redraw();}
  }
  function frame(band,index) {
    const count=detailCount(band);
    const detail=Math.round(index*count/motionRings[band])%count;
    const sheet=Math.floor(detail/4), key=band+'-'+sheet;
    if(wantedBand!==band && !loadAll) {
      clearTimeout(dwellTimer);
      const delay=compact ? 160 : 90;
      eligibleAt=performance.now()+delay;
      dwellTimer=setTimeout(pump,delay+5);
    }
    if(wantedBand===band && index!==previousIndex) {
      const diff=(index-previousIndex+motionRings[band]*1.5)%motionRings[band]-motionRings[band]/2;
      direction=Math.sign(diff)||1;
    }
    wantedBand=band;previousIndex=index;
    pump();
    const image=decoded.get(key);
    if(image) {
      decoded.delete(key);decoded.set(key,image);
      const total=Math.ceil(count/4);
      decodeSheet(band,(sheet+direction+total)%total);
      return {image,cell:detail%4,columns:2,size:detailSize,key:'d'+key+'-'+detail,band};
    }
    decodeSheet(band,sheet);
    if(!previews.length) return null;
    const nearest=previews.reduce((a,b)=>Math.abs(a.band-band)<=Math.abs(b.band-band)?a:b);
    const cell=nearest.offset+Math.round(index*nearest.count/motionRings[band])%nearest.count;
    return {image:nearest.image,cell,columns:8,size:overviewSize,key:'p'+nearest.band+'-'+cell,band:nearest.band};
  }
  button?.addEventListener('click',()=>{retryAt.clear();loadAll=true;label();pump();});
  label();
  overview('mid').catch(()=>{}).then(()=>Promise.allSettled([overview('up'),overview('down')]))
    .finally(()=>{ready=true;pump();redraw();});
  window.addEventListener('online',()=>{
    retryAt.clear();
    for(const [name,rows] of Object.entries(layout)) {
      if(!previews.some(p=>p.band===rows[0][0])) overview(name).catch(()=>{});
    }
    pump();redraw();
  });
  window.addEventListener('pagehide',()=>controller.abort(),{once:true});
  return frame;
}
