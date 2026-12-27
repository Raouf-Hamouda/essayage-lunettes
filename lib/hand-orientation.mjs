// Camera-space palm basis. MediaPipe +y points down and +z away from
// the camera; converting both signs preserves handedness before UI mirroring.
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const n=Math.hypot(...a);return n>1e-7?a.map(v=>v/n):null;};
export function multiplyQuaternion(a,b){const [x,y,z,w]=a,[X,Y,Z,W]=b;return [w*X+x*W+y*Z-z*Y,w*Y-x*Z+y*W+z*X,w*Z+x*Y-y*X+z*W,w*W-x*X-y*Y-z*Z];}
export function relativeOrientation(current,origin){return multiplyQuaternion(current,[-origin[0],-origin[1],-origin[2],origin[3]]);}
export function palmOrientation(hand,aspect=1,world=false){
 if([0,5,9,17].some(i=>!hand?.[i]||!['x','y','z'].every(k=>Number.isFinite(hand[i][k]))))return null;
 const point=i=>{const p=hand[i];return [p.x*(world?1:aspect),-p.y,-p.z*(world?1:aspect)];};
 const x=unit(sub(point(5),point(17))),forward=sub(point(9),point(0));if(!x)return null;
 const y=unit(sub(forward,x.map(v=>v*dot(forward,x))));if(!y)return null;
 const z=cross(x,y),m00=x[0],m01=y[0],m02=z[0],m10=x[1],m11=y[1],m12=z[1],m20=x[2],m21=y[2],m22=z[2];
 let q,s;const tr=m00+m11+m22;
 if(tr>0){s=2*Math.sqrt(tr+1);q=[(m21-m12)/s,(m02-m20)/s,(m10-m01)/s,s/4];}
 else if(m00>m11&&m00>m22){s=2*Math.sqrt(1+m00-m11-m22);q=[s/4,(m01+m10)/s,(m02+m20)/s,(m21-m12)/s];}
 else if(m11>m22){s=2*Math.sqrt(1+m11-m00-m22);q=[(m01+m10)/s,s/4,(m12+m21)/s,(m02-m20)/s];}
 else{s=2*Math.sqrt(1+m22-m00-m11);q=[(m02+m20)/s,(m12+m21)/s,s/4,(m10-m01)/s];}
 return unit(q);
}
