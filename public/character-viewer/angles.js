import {rings, motionRings, tileSize, tilesPerSheet, frameName} from './views.js';

const stage = document.querySelector('#stage');
const layer = document.querySelector('#layer');
const picture = document.querySelector('#picture');
const motion = document.querySelector('#motion');
const paint = motion.getContext('2d');
const message = document.querySelector('#status');
const buttons = [...document.querySelectorAll('[data-view]')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo,v));
const wrap = v => (v % 360 + 360) % 360;
const shortest = delta => wrap(delta + 180) - 180;
let yaw = 36.58, pitch = 1.1, targetYaw = yaw, targetPitch = pitch;
let special = 'start', selected = 'start', displayed = 'start', request = 0, idle;
let zoom = 1, panX = 0, panY = 0, roll = 0;
let hdRequest = 0, drawn = '';
let resting = true;
const sheets = new Map();
const pending = new Map();
const failed = new Set();

function angle() {
  const ring = clamp(Math.round((pitch + 90) / 10),0,rings.length-1);
  const count = rings[ring];
  const index = Math.round(wrap(yaw)*count/360) % count;
  const pole = count === 1;
  return {ring,index,name:special || frameName(ring,index),
    roll:special || !pole ? 0 : (ring === 0 ? -yaw : yaw)};
}

function transform() {
  const limit = Math.max(0,(zoom-1)*layer.clientWidth/2);
  panX = clamp(panX,-limit,limit);
  panY = clamp(panY,-limit,limit);
  layer.style.transform = 'translate('+panX+'px,'+panY+'px) scale('+zoom+') rotate('+roll+'deg)';
}
function mark(key) {
  for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.view===key));
}
function showSheet() {
  const a = angle();
  if (special) return;
  if (resting && displayed === a.name && !picture.hidden) {
    roll = a.roll; transform(); return;
  }
  const band = resting ? a.ring*2 : clamp(Math.round((pitch+90)/5),0,motionRings.length-1);
  const count = motionRings[band];
  const index = resting ? a.index*count/rings[a.ring] : Math.round(wrap(yaw)*count/360)%count;
  const sheetKey = 'm'+band+'-'+Math.floor(index/tilesPerSheet);
  const cellKey = band+'-'+index;
  const sheet = sheets.get(sheetKey);
  if (!sheet) {
    if (pending.has(sheetKey) || pending.size >= 2 || failed.has(sheetKey)) return;
    const img = new Image();
    img.src = './motion/'+sheetKey+'.webp';
    pending.set(sheetKey,img);
    img.decode().then(()=>{
      sheets.set(sheetKey,img);
      if(sheets.size>6) sheets.delete(sheets.keys().next().value);
    }).catch(()=>failed.add(sheetKey)).finally(()=>{pending.delete(sheetKey);showSheet();});
    return;
  }
  if (drawn !== cellKey) {
    const tile = index % tilesPerSheet;
    paint.clearRect(0,0,tileSize,tileSize);
    paint.drawImage(sheet,(tile%2)*tileSize,Math.floor(tile/2)*tileSize,tileSize,tileSize,0,0,tileSize,tileSize);
    drawn = cellKey;
  }
  picture.hidden = true; motion.hidden = false; roll = count===1 ? (band===0?-yaw:yaw) : 0; transform();
}
async function sharpen() {
  const a = angle(), ticket = ++hdRequest;
  resting = true; showSheet();
  if (displayed !== a.name) {
    const hd = new Image();
    hd.src = './frames/'+a.name+'.webp';
    try {await hd.decode();}
    catch {if(ticket===hdRequest) message.textContent='图片载入失败，可重新选择视角。';return;}
    if(ticket!==hdRequest || angle().name!==a.name) return;
    picture.src = hd.src;
    displayed = a.name;
  }
  message.textContent = '';
  picture.alt = special === 'face' ? '茸磺 · 面部特写' : special === 'start' ? '茸磺 · 前斜全身'
    : '茸磺 · 环绕 '+Math.round(wrap(yaw))+'°，仰角 '+(a.ring*10-90)+'°';
  roll = a.roll; transform(); picture.hidden=false; motion.hidden=true;
}
function animate() {
  if(request) return;
  let last = performance.now();
  function tick(now) {
    const gain = reducedMotion.matches ? 1 : 1-Math.exp(-Math.max(8,now-last)/44);
    last=now;
    yaw+=shortest(targetYaw-yaw)*gain;
    pitch+=(targetPitch-pitch)*gain;
    const settled = Math.abs(shortest(targetYaw-yaw))<.32 && Math.abs(targetPitch-pitch)<.32;
    if(settled) { yaw=targetYaw; pitch=targetPitch; }
    showSheet();
    if(!settled) request=requestAnimationFrame(tick);
    else { request=0; idle=setTimeout(sharpen,75); }
  }
  request=requestAnimationFrame(tick);
}
function refresh() {
  clearTimeout(idle); hdRequest++;
  resting = false;
  message.textContent='';
  mark(selected);
  animate();
}
function preset(key) {
  selected=key;
  special=(key==='start'||key==='face')?key:'';
  if(special) {
    yaw=targetYaw=36.58; pitch=targetPitch=1.1;
  } else if (['front','side','back'].includes(key)) {
    targetYaw={front:0,side:90,back:180}[key]; targetPitch=0;
  } else {
    targetPitch={high:40,low:-40,top:90,bottom:-90}[key];
  }
  zoom=1;panX=panY=0;transform();refresh();
  if(special) sharpen();
}
buttons.forEach(b=>b.addEventListener('click',()=>preset(b.dataset.view)));
function orbit(dx,dy) {
  const span=Math.max(320,Math.min(stage.clientWidth,stage.clientHeight));
  targetYaw=wrap(targetYaw-dx*220/span);
  targetPitch=clamp(targetPitch+dy*135/span,-90,90);
  special='';selected='';refresh();
}
function magnify(factor,x,y) {
  const old=zoom;zoom=clamp(old*factor,1,4);
  const r=stage.getBoundingClientRect();
  x-=r.left+r.width/2;y-=r.top+r.height/2;
  panX=x-(x-panX)*zoom/old;panY=y-(y-panY)*zoom/old;transform();
}
const pointers=new Map();
let panMode=false;
function pair() {
  const [a,b]=[...pointers.values()];
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
stage.addEventListener('pointerdown',event=>{
  if(pointers.size>=2 || ![0,2].includes(event.button)) return;
  stage.setPointerCapture(event.pointerId);stage.focus({preventScroll:true});
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  panMode=event.button===2 || pointers.size===2;
});
stage.addEventListener('pointermove',event=>{
  const prev=pointers.get(event.pointerId);if(!prev) return;
  const before=pointers.size===2?pair():null;
  const point={x:event.clientX,y:event.clientY};pointers.set(event.pointerId,point);
  if(before) {
    const after=pair();panX+=after.x-before.x;panY+=after.y-before.y;
    magnify(after.span/before.span,after.x,after.y);
  } else if(panMode||special==='face') {
    panX+=point.x-prev.x;panY+=point.y-prev.y;transform();
  } else if(point.x!==prev.x||point.y!==prev.y) orbit(point.x-prev.x,point.y-prev.y);
});
stage.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);if(!pointers.size) panMode=false;});
stage.addEventListener('contextmenu',e=>e.preventDefault());
stage.addEventListener('wheel',e=>{
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
  magnify(Math.exp(-delta*.0018),e.clientX,e.clientY);
},{passive:false});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && window.parent!==window) {window.parent.postMessage('character-viewer-close',location.origin);return;}
  if(e.target!==stage) return;
  const r=stage.getBoundingClientRect();
  if(e.key==='Home') preset('start');
  else if(['+','=','-'].includes(e.key)) magnify(e.key==='-'?.8:1.25,r.left+r.width/2,r.top+r.height/2);
  else if(e.key.startsWith('Arrow')) {
    special='';selected='';
    const step=360/Math.max(8,rings[angle().ring]);
    if(e.key==='ArrowLeft') targetYaw=wrap(targetYaw-step);
    if(e.key==='ArrowRight') targetYaw=wrap(targetYaw+step);
    if(e.key==='ArrowUp') targetPitch=clamp(targetPitch+10,-90,90);
    if(e.key==='ArrowDown') targetPitch=clamp(targetPitch-10,-90,90);
    refresh();
  } else return;
  e.preventDefault();
});
new ResizeObserver(transform).observe(stage);
mark('start');
