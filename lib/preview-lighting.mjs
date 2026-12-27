const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function previewLighting(estimate){return {key:clamp(1.2+(estimate.key-.7)*.2,1.1,1.35),fill:clamp(.65+(estimate.ambient-.35)*.15,.62,.72),color:estimate.color.map(v=>.9+.1*v)};}
