// Low-frequency lighting estimate from the visible camera image. This is not
// HDR recovery: light sources outside the camera view remain unknown.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
export function estimateLight(pixels,width,height,faceBox=null){
 let sum=[0,0,0],weight=0,lumSum=0,bright=0,bx=0,by=0,peak=0;
 const samples=[];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=(x+.5)/width,v=(y+.5)/height;
  // Do not mistake skin or the moving glasses for the room's light color.
  if(faceBox&&u>faceBox[0]&&u<faceBox[2]&&v>faceBox[1]&&v<faceBox[3])continue;
  const i=(y*width+x)*4,c=[0,1,2].map(k=>linear(pixels[i+k]/255));
  const l=c[0]*.2126+c[1]*.7152+c[2]*.0722;
  samples.push([u,v,l]);weight++;lumSum+=l;peak=Math.max(peak,l);
  c.forEach((n,k)=>sum[k]+=n);
 }
 if(!weight)return estimateLight(pixels,width,height);
 const mean=lumSum/weight;
 for(const [u,v,l] of samples){const w=Math.max(0,l-mean*1.25)**2;bright+=w;bx+=(u-.5)*w;by+=(.5-v)*w;}
 const dx=bright>.0001?clamp(bx/bright*1.8,-.8,.8):0;
 const dy=bright>.0001?clamp(by/bright*1.4+.25,.15,.9):.5;
 const len=Math.hypot(dx,dy,1),direction=[dx/len,dy/len,1/len];
 const max=Math.max(...sum,.00001),color=sum.map(c=>.82+.18*c/max);
 const contrast=clamp((peak-mean)/(mean+.08),0,3);
 return {mean,contrast,color,direction,ambient:clamp(.10+mean*.85,.10,.7),key:clamp(.16+mean*.85+contrast*.10,.16,1.1)};
}

export function smoothLight(previous,next,dt){
 if(!previous)return next;
 const a=1-Math.exp(-Math.min(dt,1)/.65),mix=(x,y)=>x+(y-x)*a;
 const result={};
 for(const k of ['mean','contrast','ambient','key'])result[k]=mix(previous[k],next[k]);
 for(const k of ['color','direction'])result[k]=next[k].map((v,i)=>mix(previous[k][i],v));
 const length=Math.hypot(...result.direction);result.direction=result.direction.map(v=>v/length);
 return result;
}

export function environmentRadiance(direction,estimate){
 const [x,y,z]=direction,d=estimate.direction;
 // A broad inferred source and a subdued ceiling fill avoid a fixed studio
 // softbox in every room. The unseen hemisphere is neutral diffuse fill.
 const dot=x*d[0]+y*d[1]+z*d[2];
 const lobe=Math.exp((dot-1)*(18+estimate.contrast*10));
 const fill=estimate.ambient*(.45+.35*Math.max(0,y));
 const key=lobe*estimate.key*(2.5+estimate.contrast);
 return estimate.color.map(c=>c*(fill+key));
}
