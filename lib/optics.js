import * as THREE from 'three';
// Render the scene once, copy its display-colored framebuffer, then draw only
// lenses over the preserved depth buffer. This keeps transmitted frame colors
// consistent and avoids redrawing the whole model for every camera frame.
export class LensCompositor {
 constructor(renderer,scene,profile={absorption:[.1,.38,.85],strength:.22}){
  this.profile=profile;
  this.renderer=renderer;this.scene=scene;
  this.snapshot={value:null};this.texture=null;this.lastStats={};
  this.size=new THREE.Vector2();this.lenses=[];
 }
 add(root){root.traverse(o=>{
  if(!o.isMesh||!o.name.includes('Lens'))return;
  const tint={value:this.profile.strength};o.userData.lensTint=tint;
  const mat=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.065,metalness:0,ior:1.48,envMapIntensity:.3,transparent:true,opacity:1,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
  mat.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,{opticalScene:this.snapshot,opticalSize:{value:this.size},opticalTint:tint,opticalAbsorption:{value:new THREE.Vector3(...this.profile.absorption)}});
   shader.fragmentShader='uniform sampler2D opticalScene;\nuniform vec2 opticalSize;\nuniform float opticalTint;\nuniform vec3 opticalAbsorption;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',`
    vec2 opticalUV=gl_FragCoord.xy/opticalSize;
    vec2 bend=normal.xy*0.00045;
    vec3 transmitted=texture2D(opticalScene,clamp(opticalUV+bend,vec2(0.001),vec2(0.999))).rgb;
    transmitted=mix(transmitted/12.92,pow((transmitted+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),transmitted));
    vec3 absorption=exp(-opticalAbsorption*opticalTint);
    float edgeReflection=0.04+0.96*pow(1.0-abs(dot(normal,geometryViewDir)),5.0);
    totalDiffuse=transmitted*absorption*(1.0-edgeReflection);
   `);
  };
  mat.customProgramCacheKey=()=> 'framebuffer-lens-v2';mat.forceSinglePass=true;o.material=mat;o.layers.set(1);o.renderOrder=30;this.lenses.push(o);
 });}
 render(camera){
  const r=this.renderer,scene=this.scene;
  r.getDrawingBufferSize(this.size);
  if(!this.texture||this.texture.image.width!==this.size.x||this.texture.image.height!==this.size.y){
   this.texture?.dispose();this.texture=new THREE.FramebufferTexture(this.size.x,this.size.y);
   this.texture.colorSpace=THREE.NoColorSpace;this.texture.minFilter=THREE.LinearFilter;this.texture.magFilter=THREE.LinearFilter;this.snapshot.value=this.texture;
  }
  const hasLens=this.lenses.some(o=>{let p=o;while(p){if(!p.visible)return false;p=p.parent;}return true;});
  const mask=camera.layers.mask,background=scene.background,clear=r.autoClear,shadows=r.shadowMap.autoUpdate;
  try{
   camera.layers.set(0);
   r.render(scene,camera);
   this.lastStats.baseTriangles=r.info.render.triangles;
   if(!hasLens)return;
   r.copyFramebufferToTexture(this.texture);
   scene.traverse(o=>{if(o.isLight)o.layers.enable(1);});
   scene.background=null;r.autoClear=false;r.shadowMap.autoUpdate=false;camera.layers.set(1);
   r.render(scene,camera);
   this.lastStats.lensTriangles=r.info.render.triangles;
  }finally{camera.layers.mask=mask;scene.background=background;r.autoClear=clear;r.shadowMap.autoUpdate=shadows;}
 }
 dispose(){this.texture?.dispose();}
}
