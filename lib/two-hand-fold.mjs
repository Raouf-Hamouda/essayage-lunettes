const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function handPinch(h,aspect){
 if(!h||[0,4,5,8,17].some(i=>!h[i]||![h[i].x,h[i].y].every(Number.isFinite)))return null;
 const palm=Math.hypot((h[5].x-h[17].x)*aspect,h[5].y-h[17].y,((h[5].z||0)-(h[17].z||0))*aspect);
 return {point:[((h[4].x+h[8].x)/2-.5)*aspect,.5-(h[4].y+h[8].y)/2],ratio:Math.hypot((h[4].x-h[8].x)*aspect,h[4].y-h[8].y)/Math.max(.01,palm)};
}
export class TwoHandFold {
 constructor(){this.reset();}
 reset(){this.grip=null;this.candidate=null;this.lastTime=null;}
 update(hands,primary,time,aspect,width,angles,project){
  const dt=this.lastTime===null?.016:clamp((time-this.lastTime)/1000,0,.08);this.lastTime=time;
  const others=hands.map((h,i)=>i===primary?null:handPinch(h,aspect)).filter(Boolean);
  if(this.grip){
   const g=this.grip,h=others.sort((a,b)=>Math.hypot(a.point[0]-g.last[0],a.point[1]-g.last[1])-Math.hypot(b.point[0]-g.last[0],b.point[1]-g.last[1]))[0];
   if(!h||h.ratio>.68){if(time-g.seen>160)this.reset();return null;}
   g.seen=time;g.last=h.point;
   let best=angles[g.side],cost=Infinity;
   const target=h.point.map((v,i)=>v-g.offset[i]);
   for(let i=0;i<=100;i++){const value=i/100,p=project(g.side,g.arm,value),d=(p[0]-target[0])**2+(p[1]-target[1])**2+width*width*.00001*(value-angles[g.side])**2;if(d<cost){cost=d;best=value;}}
   const next=angles.slice();next[g.side]+=(best-next[g.side])*(1-Math.exp(-dt*32));return next;
  }
  let found=null;
  for(const h of others){if(h.ratio>.46)continue;for(let side=0;side<2;side++)for(const arm of [.08,.2,.35,.5,.65,.8,1]){const p=project(side,arm,angles[side]),distance=Math.hypot(p[0]-h.point[0],p[1]-h.point[1]);if(distance<width*.26&&(!found||distance<found.distance))found={side,arm,distance,point:h.point,offset:h.point.map((v,i)=>v-p[i])};}}
  if(!found){this.candidate=null;return null;}
  if(!this.candidate||this.candidate.side!==found.side)this.candidate={side:found.side,time};
  if(time-this.candidate.time>=25){this.grip={...found,last:found.point,seen:time};this.candidate=null;}
  return null;
 }
}
