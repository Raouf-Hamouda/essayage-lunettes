import * as THREE from 'three';
import {estimateLight,smoothLight} from './light-estimate.mjs?v=2712-0914';
import {previewLighting} from './preview-lighting.mjs?v=2712-0914';
// Preserve the preview environment: an SDR webcam cannot measure room HDR
// illumination. Adapt direction and a bounded amount of fill instead of
// replacing the studio reflections with a dark camera-derived environment.
export class CameraLighting {
 constructor(renderer,scene,key,fill){
  Object.assign(this,{renderer,scene,key,fill});this.studioEnvironment=scene.environment;
  this.canvas=document.createElement('canvas');this.canvas.width=32;this.canvas.height=24;
  this.context=this.canvas.getContext('2d',{willReadFrequently:true});
  this.estimate=null;this.lastSample=-Infinity;this.enabled=false;this.environmentMs=0;
 }
 setEnabled(enabled){
  this.enabled=enabled;this.scene.environment=this.studioEnvironment;
  if(enabled)this.lastSample=-Infinity;
  else{this.key.intensity=1.2;this.key.color.set(0xfff4e7);this.key.position.set(1,2,3);this.key.target.position.set(0,0,0);this.fill.intensity=.65;this.fill.color.set(0xfff4e7);}
 }
 update(source,now,faceBox){
  if(!this.enabled||now-this.lastSample<750||!source.width)return;
  this.context.drawImage(source,0,0,32,24);
  const next=estimateLight(this.context.getImageData(0,0,32,24).data,32,24,faceBox);
  this.estimate=smoothLight(this.estimate,next,(now-this.lastSample)/1000);this.lastSample=now;
  const light=previewLighting(this.estimate);
  this.key.intensity=light.key;this.fill.intensity=light.fill;
  this.key.color.setRGB(...light.color);this.fill.color.setRGB(...light.color);
  this.scene.environment=this.studioEnvironment;
 }
 aim(position,scale){
  if(!this.enabled||!this.estimate)return;
  this.key.target.position.copy(position);this.key.position.copy(position).addScaledVector(new THREE.Vector3(...this.estimate.direction),3);
  const radius=Math.max(.2,scale*.09),c=this.key.shadow.camera;
  Object.assign(c,{left:-radius,right:radius,top:radius,bottom:-radius,near:.1,far:6});c.updateProjectionMatrix();
 }
 dispose(){}
}
