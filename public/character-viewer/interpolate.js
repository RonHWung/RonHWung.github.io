import {rings, pitchStep, frameName} from './views.js?v=stops1';

const G=9, D=40; // Flow lattice and matching image size.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const tau=Math.PI*2;

// Landmarks are derived locally from the stop images. Include alpha so the
// outline of a horn or paw constrains motion even when its colour is uniform.
function makeFrame(canvas, key) {
  const size=canvas.width, pixels=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,size,size);
  const data=pixels.data, feature=new Uint8Array(D*D*3);
  for(let y=0;y<D;y++) for(let x=0;x<D;x++) {
    const i=4*(Math.floor((y+.5)*size/D)*size+Math.floor((x+.5)*size/D));
    const a=data[i+3]/255, k=3*(y*D+x);
    feature[k]=a*(data[i]*.3+data[i+1]*.55+data[i+2]*.15);
    feature[k+1]=a*(128+(data[i+2]-data[i])*.5);
    feature[k+2]=data[i+3];
  }
  return {key,data,feature};
}
function blockError(a,b,x,y,dx,dy,limit) {
  let cost=0;
  for(let j=-2;j<=2;j++) {
    const row=3*((y+j)*D+x-2), other=row+3*(dy*D+dx);
    for(let k=0;k<15;k+=3) cost+=Math.abs(a[row+k]-b[other+k])+
      .5*Math.abs(a[row+k+1]-b[other+k+1])+Math.abs(a[row+k+2]-b[other+k+2]);
    if(cost>limit) break;
  }
  return cost;
}
function match(a,b) {
  const out=new Float32Array(G*G*3);
  for(let j=0;j<G;j++) for(let i=0;i<G;i++){
    const x=clamp(Math.round(i*(D-1)/(G-1)),2,D-3), y=clamp(Math.round(j*(D-1)/(G-1)),2,D-3);
    let dx=0,dy=0, best=blockError(a,b,x,y,0,0,Infinity);
    if(best>30) {
      for(let v=Math.max(-5,2-y);v<=Math.min(5,D-3-y);v++) for(let u=Math.max(-5,2-x);u<=Math.min(5,D-3-x);u++){
        const penalty=8*(u*u+v*v);
        const cost=penalty+blockError(a,b,x,y,u,v,best-penalty);
        if(cost<best){best=cost;dx=u;dy=v;}
      }
    }
    const k=(j*G+i)*3;
    out[k]=dx/D;out[k+1]=dy/D;
    out[k+2]=clamp(1-(best/25-12)/85,0,1);
  }
  return out;
}
function canvasOf(size){
  const c=document.createElement('canvas');c.width=c.height=size;return c;
}

export function interpolator(canvas) {
  const size=matchMedia('(pointer: coarse), (max-width:720px)').matches?160:208;
  canvas.width=canvas.height=size;
  const paint=canvas.getContext('2d'), output=paint.createImageData(size,size);
  const scratch=canvasOf(size), context=scratch.getContext('2d',{willReadFrequently:true});
  const frames=new Map(), rotated=new Map(), fields=new Map();
  function add(key,img) {
    context.clearRect(0,0,size,size);context.drawImage(img,0,0,size,size);
    frames.set(key,makeFrame(scratch,key));
  }
  function pole(ring,yaw) {
    const key=frameName(ring,0), deg=(ring===0?-1:1)*yaw;
    const bucket=Math.round(deg/3), id=key+'@'+bucket;
    if(rotated.has(id)) return rotated.get(id);
    const original=frames.get(key);
    const c=canvasOf(size), ctx=c.getContext('2d');
    ctx.putImageData(new ImageData(original.data,size,size),0,0);
    context.clearRect(0,0,size,size);context.save();context.translate(size/2,size/2);
    context.rotate(bucket*3*tau/360);context.drawImage(c,-size/2,-size/2);context.restore();
    const frame=makeFrame(scratch,id);rotated.set(id,frame);
    if(rotated.size>8) rotated.delete(rotated.keys().next().value);
    return frame;
  }
  function flow(a,b) {
    const key=a.key+'/'+b.key;
    if(!fields.has(key)){
      fields.set(key,match(a.feature,b.feature));
      if(fields.size>128) fields.delete(fields.keys().next().value);
    }
    return fields.get(key);
  }
  let previous='';
  function draw(yaw,pitch) {
    const latitude=clamp((pitch+90)/pitchStep,0,rings.length-1), lower=Math.floor(latitude);
    const anchors=[], weights=[];
    function row(r,w) {
      if(w<.001) return;
      if(rings[r]===1){anchors.push(pole(r,yaw));weights.push(w);return;}
      const ix=((yaw%360+360)%360)*rings[r]/360, left=Math.floor(ix), t=ix-left;
      for(const [n,k] of [[left,w*(1-t)],[left+1,w*t]]) {
        if(k>.001){anchors.push(frames.get(frameName(r,n%rings[r])));weights.push(k);}
      }
    }
    row(lower,1-(latitude-lower));
    if(lower+1<rings.length) row(lower+1,latitude-lower);
    const token=anchors.map((a,i)=>a.key+':'+Math.round(weights[i]*255)).join('/');
    if(token===previous) return;
    previous=token;
    if(anchors.length===1){output.data.set(anchors[0].data);paint.putImageData(output,0,0);return;}
    // Inverse-warp each donor toward the requested direction. Estimate the
    // displacement once per lattice point, then interpolate it across pixels.
    const n=anchors.length, lattice=anchors.map(()=>new Float32Array(G*G*3));
    for(let i=0;i<n;i++) {
      const grid=lattice[i], w=weights[i];
      for(let j=0;j<n;j++) if(i!==j) {
        const f=flow(anchors[i],anchors[j]);
        for(let k=0;k<f.length;k+=3){
          grid[k]-=weights[j]*f[k]*size;grid[k+1]-=weights[j]*f[k+1]*size;
          grid[k+2]+=weights[j]*(1-f[k+2]);
        }
      }
      for(let k=2;k<grid.length;k+=3) grid[k]=w*Math.pow(w,Math.min(3,4*grid[k]/Math.max(.01,1-w)));
    }
    const out=output.data, values=new Float32Array(n*3), step=new Float32Array(n*3);
    for(let y=0;y<size;y++){
      const gy=y*(G-1)/(size-1), iy=Math.min(G-2,Math.floor(gy)), fy=gy-iy;
      for(let gx=0;gx<G-1;gx++){
        const begin=Math.ceil(gx*(size-1)/(G-1));
        const end=gx===G-2?size:Math.ceil((gx+1)*(size-1)/(G-1));
        const fx=begin*(G-1)/(size-1)-gx;
        for(let i=0;i<n;i++) for(let c=0;c<3;c++) {
          const k=(iy*G+gx)*3+c,f=lattice[i];
          const a=f[k]*(1-fy)+f[k+3*G]*fy, b=f[k+3]*(1-fy)+f[k+3*G+3]*fy;
          values[i*3+c]=a+(b-a)*fx;step[i*3+c]=(b-a)*(G-1)/(size-1);
        }
        for(let x=begin;x<end;x++) {
          let sum=0,alpha=0,r=0,g=0,b=0,minA=255,maxA=0,best=-1,bestPixel=0,bestImg=0;
          for(let i=0;i<n;i++) {
            const k=i*3,xx=clamp(Math.round(x+values[k]),0,size-1),yy=clamp(Math.round(y+values[k+1]),0,size-1);
            const px=4*(yy*size+xx), data=anchors[i].data,w=values[k+2],a=data[px+3],aw=a*w;
            sum+=w;alpha+=aw;r+=data[px]*aw;g+=data[px+1]*aw;b+=data[px+2]*aw;
            minA=Math.min(minA,a);maxA=Math.max(maxA,a);
            if(w>best){best=w;bestPixel=px;bestImg=i;}
            values[k]+=step[k];values[k+1]+=step[k+1];values[k+2]+=step[k+2];
          }
          const o=4*(y*size+x);
          if(maxA-minA>145){ // Occlusion: retain one outline rather than a pair of translucent edges.
            const d=anchors[bestImg].data;out[o]=d[bestPixel];out[o+1]=d[bestPixel+1];out[o+2]=d[bestPixel+2];out[o+3]=d[bestPixel+3];
          } else {
            out[o]=r/(alpha||1);out[o+1]=g/(alpha||1);out[o+2]=b/(alpha||1);out[o+3]=alpha/(sum||1);
          }
        }
      }
    }
    paint.putImageData(output,0,0);
  }
  return {add,draw};
}
