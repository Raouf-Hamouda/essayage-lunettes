const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const alpha=(dt,error,deadband,base,gain,limit)=>error<=deadband?0:(1-Math.exp(-dt*Math.min(limit,base+gain*Math.max(0,error-deadband*3))))*(1-deadband/error);
// Residual deadbands reject tracking tremor. Larger deliberate movements get
// faster response, without extrapolation or a fixed rotation limit.
export class GripFilter {
 constructor(point,time){this.point=[...point];this.rotation=[0,0,0,1];this.scale=1;this.time=time;}
 update(point,rotation,scale,time){
  const dt=clamp((time-this.time)/1000,0,.1);this.time=time;
  const distance=Math.hypot(...point.map((v,i)=>v-this.point[i]));
  const p=alpha(dt,distance,.0015,12,400,65);this.point=this.point.map((v,i)=>v+(point[i]-v)*p);
  let dot=this.rotation.reduce((s,v,i)=>s+v*rotation[i],0);const target=dot<0?rotation.map(v=>-v):rotation;dot=clamp(Math.abs(dot),0,1);
  const angle=2*Math.acos(dot),r=alpha(dt,angle,.018,12,70,65);
  if(r){const half=Math.acos(dot),sin=Math.sin(half),a=sin>1e-6?Math.sin((1-r)*half)/sin:1-r,b=sin>1e-6?Math.sin(r*half)/sin:r;this.rotation=this.rotation.map((v,i)=>a*v+b*target[i]);const length=Math.hypot(...this.rotation);this.rotation=this.rotation.map(v=>v/length);}
  const zoom=clamp(scale,.55,1.8),z=alpha(dt,Math.abs(zoom-this.scale),.015,8,60,35);this.scale+=(zoom-this.scale)*z;
  return {point:this.point,rotation:this.rotation,scale:this.scale};
 }
}
