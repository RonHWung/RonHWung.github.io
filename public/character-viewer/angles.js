import {rings, presets, pitchStep, frameName} from './views.js?v=stops1';

import {interpolator} from './interpolate.js';
import {viewStore} from './view-store.js';

const stage = document.querySelector('#stage');
const layer = document.querySelector('#layer');
let picture = document.querySelector('#picture');
const motion = document.querySelector('#motion');
const blend = interpolator(motion);
const message = document.querySelector('#status');
const buttons = [...document.querySelectorAll('[data-view]')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo,v));
const wrap = v => (v % 360 + 360) % 360;
const shortest = delta => wrap(delta + 180) - 180;
let yaw = 36.58, pitch = 1.1, targetYaw = yaw, targetPitch = pitch;
let special = 'start', selected = 'start', displayed = 'start', request = 0, idle;
let zoom = 1, panX = 0, panY = 0, roll = 0;
let hdRequest=0, resting=true, ready=false, complete=false;
const images=viewStore(blend.add,motion.width);
const quickOrder=['start','front','side','back','high','top','low','bottom','face'];
let quickGesture=false, quickX=0, quickY=0;

function angle() {
  const ring = clamp(Math.round((pitch + 90) / pitchStep),0,rings.length-1);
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
function displayImage(img) {
  if(img===picture) return;
  img.id='picture';img.width=img.height=1920;img.draggable=false;
  img.alt=picture.alt;
  picture.replaceWith(img);picture=img;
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
  if(!complete) return;
  blend.draw(yaw,pitch);
  picture.hidden=true;motion.hidden=false;roll=0;transform();
}
async function sharpen() {
  if (!ready) return;
  const a = angle(), ticket = ++hdRequest;
  resting = true;
  if(!special && !pointers.size) {
    pitch=targetPitch=a.ring*pitchStep-90;
    if(rings[a.ring]>1) yaw=targetYaw=a.index*360/rings[a.ring];
  }
  if (displayed !== a.name) {
    let hd;
    try {hd=await images.image(a.name);}
    catch (error) {
      if(error.name!=='AbortError' && ticket===hdRequest) message.textContent='图片解码失败，请重新选择视角。';
      return;
    }
    if(ticket!==hdRequest || angle().name!==a.name) return;
    displayImage(hd);
    displayed = a.name;
  }
  message.textContent = '';
  picture.alt = special === 'face' ? '茸磺 · 面部特写' : special === 'start' ? '茸磺 · 前斜全身'
    : '茸磺 · 环绕 '+Math.round(wrap(yaw))+'°，仰角 '+(a.ring*pitchStep-90)+'°';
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
    else { request=0; idle=setTimeout(sharpen,pointers.size?65:0); }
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
function preset(key,resetZoom=true) {
  const target=presets[key];
  selected=key;special=(key==='start'||key==='face')?key:'';
  targetYaw=target.yaw;targetPitch=target.pitch;
  if(resetZoom) {zoom=1;panX=panY=0;transform();}
  if(!complete || special || quickGesture) {
    cancelAnimationFrame(request);request=0;clearTimeout(idle);hdRequest++;
    yaw=targetYaw;pitch=targetPitch;mark(key);sharpen();
  } else refresh();
}
function quickStep(direction){
  const i=Math.max(0,quickOrder.indexOf(selected));
  preset(quickOrder[(i+direction+quickOrder.length)%quickOrder.length],false);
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
  if(!ready || event.target.closest('button') || pointers.size>=2 || ![0,2].includes(event.button)) return;
  stage.setPointerCapture(event.pointerId);stage.focus({preventScroll:true});
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  panMode=event.button===2 || pointers.size===2;
  quickGesture=!complete;quickX=quickY=0;
});
stage.addEventListener('pointermove',event=>{
  const prev=pointers.get(event.pointerId);if(!prev) return;
  const before=pointers.size===2?pair():null;
  const point={x:event.clientX,y:event.clientY};pointers.set(event.pointerId,point);
  if(before) {
    const after=pair();panX+=after.x-before.x;panY+=after.y-before.y;
    magnify(after.span/before.span,after.x,after.y);
  } else if(!panMode && quickGesture) {
    quickX+=point.x-prev.x;quickY+=point.y-prev.y;
    const major=Math.abs(quickX)>=Math.abs(quickY)?quickX:quickY;
    if(Math.abs(major)>=48){quickStep(major<0?1:-1);quickX=quickY=0;}
  } else if(panMode||special==='face') {
    panX+=point.x-prev.x;panY+=point.y-prev.y;transform();
  } else if(point.x!==prev.x||point.y!==prev.y) orbit(point.x-prev.x,point.y-prev.y);
});
function release(e) {
  if (!pointers.delete(e.pointerId) || pointers.size) return;
  panMode=false;quickGesture=false;
  if (!resting || request) {
    cancelAnimationFrame(request);request=0;clearTimeout(idle);
    yaw=targetYaw;pitch=targetPitch;
    sharpen();
  }
}
for (const event of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(event,release);
stage.addEventListener('contextmenu',e=>e.preventDefault());
stage.addEventListener('wheel',e=>{
  if (!ready) return;
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
  magnify(Math.exp(-delta*.0018),e.clientX,e.clientY);
},{passive:false});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && window.parent!==window) {window.parent.postMessage('character-viewer-close',location.origin);return;}
  if(!ready || e.target!==stage) return;
  const r=stage.getBoundingClientRect();
  if(e.key==='Home') preset('start');
  else if(['+','=','-'].includes(e.key)) magnify(e.key==='-'?.8:1.25,r.left+r.width/2,r.top+r.height/2);
  else if(e.key.startsWith('Arrow') && !complete) quickStep(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1);
  else if(e.key.startsWith('Arrow')) {
    special='';selected='';
    const step=360/Math.max(8,rings[angle().ring]);
    if(e.key==='ArrowLeft') targetYaw=wrap(targetYaw-step);
    if(e.key==='ArrowRight') targetYaw=wrap(targetYaw+step);
    if(e.key==='ArrowUp') targetPitch=clamp(targetPitch+pitchStep,-90,90);
    if(e.key==='ArrowDown') targetPitch=clamp(targetPitch-pitchStep,-90,90);
    refresh();
  } else return;
  e.preventDefault();
});
new ResizeObserver(transform).observe(stage);
mark('start');
const loading=document.querySelector('#loading'), meter=document.querySelector('#load-progress');
const amount=document.querySelector('#amount'), loadLabel=document.querySelector('#load-label');
const retry=document.querySelector('#retry');
const help=document.querySelector('#help'), orbitHelp=help.textContent;
const FIRST_TEXT='正在加载首批 9 个视角';
const QUICK_TEXT='九个视角已就绪 · 正在加载完整环绕';
const INITIAL_ALT='茸磺 · 前斜全身';
let redrawProgress=0, loadedBytes=0, totalBytes=0;
function progress(done,total) {
  loadedBytes=done;totalBytes=total;
  if(redrawProgress) return;
  redrawProgress=requestAnimationFrame(()=>{
    redrawProgress=0;meter.max=totalBytes;meter.value=loadedBytes;
    const mib=n=>(n/1048576).toFixed(1);
    amount.textContent=Math.floor(100*loadedBytes/totalBytes)+'% · '+mib(loadedBytes)+' / '+mib(totalBytes)+' MiB';
  });
}
async function prepare() {
  retry.hidden=true;stage.setAttribute('aria-busy','true');
  loadLabel.textContent=ready?QUICK_TEXT:FIRST_TEXT;
  try {
    await images.prepare(progress,async()=>{
      if(ready) return;
      displayImage(await images.image('start'));
      picture.alt=INITIAL_ALT;ready=true;
      loading.classList.add('compact');
      loadLabel.textContent=QUICK_TEXT;
      help.textContent='横拖或纵拖切换九个快捷视角 · 滚轮或捏合缩放';
      document.querySelector('footer').inert=false;
      stage.setAttribute('aria-busy','false');
    });
    complete=true;loading.hidden=true;help.textContent=orbitHelp;
    stage.setAttribute('aria-busy','false');
  } catch(error) {
    if(error.name==='AbortError' && document.visibilityState==='hidden') return;
    loadLabel.textContent='加载中断，已完成的部分会保留';retry.hidden=false;
    stage.setAttribute('aria-busy','false');
  }
}
retry.addEventListener('click',prepare);
window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
prepare();
