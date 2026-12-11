export const rings = [1,8,12,16,24,32,40,32,24,16,12,8,1];
export const pitchStep = 15;
export const frameName = (ring,index) => 'r'+ring+'-'+index;
export const names = ['start','face',...rings.flatMap((count,ring)=>
  Array.from({length:count},(_,index)=>frameName(ring,index)))];
export const presets = {
  front:{yaw:0,pitch:0,name:'r6-0'}, side:{yaw:90,pitch:0,name:'r6-10'},
  back:{yaw:180,pitch:0,name:'r6-20'}, high:{yaw:45,pitch:45,name:'r9-2'},
  low:{yaw:45,pitch:-45,name:'r3-2'}, top:{yaw:0,pitch:90,name:'r12-0'},
  bottom:{yaw:0,pitch:-90,name:'r0-0'}, face:{yaw:36.58,pitch:1.1,name:'face'},
  start:{yaw:36.58,pitch:1.1,name:'start'}
};
