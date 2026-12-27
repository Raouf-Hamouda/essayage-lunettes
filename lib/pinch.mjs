import {palmOrientation,relativeOrientation} from './hand-orientation.mjs?v=2712-0850';
// A deliberate pinch near a hinge grabs the glasses. Opening or losing the hand
// releases them. Positions are camera-plane coordinates, not measured world depth.
export class PinchGrab {
 constructor(){this.reset();}
 reset(){this.held=false;this.candidateAt=null;this.lastSeen=0;this.origin=null;this.point=null;this.cooldownUntil=0;this.openAt=null;this.hingeIndex=-1;this.handIndex=-1;this.palm=0;this.angle=0;this.originAngle=0;this.originPalm=0;this.candidateHinge=-1;this.handLabel=null;this.orientation=null;this.originOrientation=null;}
 update(hands,time,aspect,hinges,width,worldHands=[],options={}){
  const candidates=(hands||[]).map((h,index)=>{
   if(!h||[0,4,5,8,17].some(i=>!h[i]||!Number.isFinite(h[i].x)||!Number.isFinite(h[i].y)))return null;
   const palm=Math.hypot((h[5].x-h[17].x)*aspect,h[5].y-h[17].y,((h[5].z||0)-(h[17].z||0))*aspect);
   const orientation=palmOrientation(h,aspect);
   const point=[((h[4].x+h[8].x)/2-.5)*aspect,.5-(h[4].y+h[8].y)/2];
   const ratio=Math.hypot((h[4].x-h[8].x)*aspect,h[4].y-h[8].y)/Math.max(.01,palm);
   const distance=this.held?Math.hypot(point[0]-this.point[0],point[1]-this.point[1]):Math.min(...hinges.map(p=>Math.hypot(point[0]-p[0],point[1]-p[1])));
   const distances=hinges.map(p=>Math.hypot(point[0]-p[0],point[1]-p[1]));
   const hinge=distances.indexOf(Math.min(...distances));
   const angle=Math.atan2(h[0].y-h[5].y,(h[5].x-h[0].x)*aspect);
   return {point,ratio,distance,index,hinge,palm,angle,orientation,label:options.handLabels?.[index]||null,hingeDistance:Math.min(...distances)};
  }).filter(Boolean).sort((a,b)=>a.distance-b.distance);
  let h=this.held&&this.handLabel?candidates.find(c=>c.label===this.handLabel):candidates[0];let event=null;
  if(this.held){
   // A second closed pinch takes ownership only after the original hand
   // opens or disappears; folding with two closed hands never steals the grip.
   const originalReleased=!h||h.distance>width*.8||h.ratio>.55;
   const receiver=originalReleased?candidates.find(c=>c!==h&&c.ratio<.55&&(c.hingeDistance<width*.35||(options.transferPoint&&Math.hypot(c.point[0]-options.transferPoint[0],c.point[1]-options.transferPoint[1])<width*.5))):null;
   if(receiver){h=receiver;this.point=h.point;this.origin=[...h.point];this.hingeIndex=h.hinge;this.handIndex=h.index;this.handLabel=h.label;this.originPalm=this.palm=h.palm;this.originAngle=this.angle=h.angle;this.orientation=this.originOrientation=h.orientation;this.openAt=null;this.lastSeen=time;event='handover';}
   if(!h||h.distance>width*.8){if(time-this.lastSeen>(options.transferPoint?400:220)){this.held=false;this.cooldownUntil=time+300;event='release';}}
   else if(h.ratio>.55){if(this.openAt===null)this.openAt=time;if(time-this.openAt>=(options.transferPoint?260:65)){this.held=false;this.cooldownUntil=time+300;event='release';}}
   else{this.openAt=null;this.point=h.point;this.lastSeen=time;this.palm=h.palm;this.angle=h.angle;this.handIndex=h.index;if(h.orientation){this.orientation=h.orientation;this.originOrientation??=h.orientation;}}
  }else if(h&&time>=this.cooldownUntil&&h.ratio<.32&&h.distance<width*.17){
   if(this.candidateAt===null||this.candidateHinge!==h.hinge){this.candidateAt=time;this.candidateHinge=h.hinge;}
   if(time-this.candidateAt>=90){this.held=true;this.point=h.point;this.origin=[...h.point];this.lastSeen=time;this.candidateAt=null;this.hingeIndex=h.hinge;this.handIndex=h.index;this.handLabel=h.label;this.originPalm=this.palm=h.palm;this.originAngle=this.angle=h.angle;this.openAt=null;this.orientation=this.originOrientation=h.orientation;event='grab';}
  }else this.candidateAt=null;
  if(!this.held)this.candidateAt=event==='release'?null:this.candidateAt;
  const angleDelta=Math.atan2(Math.sin(this.angle-this.originAngle),Math.cos(this.angle-this.originAngle));
  return {held:this.held,event,point:this.point,handIndex:this.handIndex,hingeIndex:this.hingeIndex,rotation:this.orientation&&this.originOrientation?relativeOrientation(this.orientation,this.originOrientation):null,roll:angleDelta,scale:Math.max(.55,Math.min(1.8,this.palm/Math.max(.001,this.originPalm))),offset:this.held?this.point.map((v,i)=>v-this.origin[i]):[0,0]};
 }
}
