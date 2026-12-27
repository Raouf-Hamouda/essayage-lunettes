// Essayage de la #E bleu marine, a sa taille reelle. Le suivi (suivi-worker.js) donne la place de la tete en millimetres devant la camera ;
// la tete de la personne (tete-worker.js) dit ou la monture se pose : sur ce nez, sur ces oreilles. La scene est vue comme la camera voit : en perspective.
// Du studio : image affichee = image mesuree, ombre sur le visage, verres optiques, prise en main.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { requestCamera, cameraErrorMessage } from './camera-access.mjs?v=2712-1020';
import { CameraLighting } from './camera-lighting.js?v=2712-1020';
import { LensCompositor } from './optics.js?v=2712-1020';
import { PinchGrab } from './pinch.mjs?v=2712-1020';
import { GripFilter } from './grip-filter.mjs?v=2712-1020';
import { TwoHandFold, handPinch } from './two-hand-fold.mjs?v=2712-1020';
import { unzip } from './petit.mjs?v=2712-1020';
import { Hair } from './cheveux.mjs?v=2712-1020';
import { RoomLight } from './lumiere.mjs?v=2712-1020';

const $ = id => document.getElementById(id);
const stage = $('stage'), msg = $('msg'), wearBtn = $('wear'), foldBtn = $('fold');
const params = new URLSearchParams(location.search);
const OFF = new Set((params.get('off') || '').split(','));   // mesure : couper un module
const MOBILE = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|Android/.test(navigator.userAgent);
// telephone : on retire ce qui coute sans servir (ombre et verre optique : deux rendus de plus) ; les mains restent : on retire la monture au telephone aussi
if (MOBILE) ['shadow', 'optics'].forEach(k => OFF.add(k));
const MAX_RATIO = 2;
// 1 : la monture telle qu'elle est fabriquee. Autre valeur : la meme en plus grand ou plus petit
const FIT_SIZE = +(params.get('size') || 1);
// ce que voit la camera, en hauteurs d'image : un ordinateur, un telephone (grand cote). Une erreur de 15 % ne change la taille dessinee que de 0,4 %
const FOCAL = +(params.get('focal') || 0);
const focalOf = aspect => FOCAL || (MOBILE ? 0.72 * Math.max(1, aspect) : 1.3);

/* ---------- rendu ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_RATIO));
renderer.setClearColor(0, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.append(renderer.domElement);

const scene = new THREE.Scene();
const STUDIO_BG = new THREE.Color(0xf5f5f5);
scene.background = STUDIO_BG;
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ color: 0xdedede, side: THREE.BackSide })));
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(envScene, 0.02).texture;
scene.environmentIntensity = 0.85;

// lumiere du studio (le rendu valide)
const studioKey = new THREE.DirectionalLight(0xffffff, 0.8);
studioKey.position.set(0.6, 1.4, 1.2);
studioKey.castShadow = true;
studioKey.shadow.mapSize.set(2048, 2048);
studioKey.shadow.radius = 6;
studioKey.shadow.bias = -0.0001;
studioKey.shadow.normalBias = 0.001;
Object.assign(studioKey.shadow.camera, { left: -0.12, right: 0.12, top: 0.12, bottom: -0.12, near: 0.05, far: 4 });
scene.add(studioKey);

// lumiere camera : cle + remplissage, pilotees par la piece filmee (camera-lighting de la salle)
const fill = new THREE.HemisphereLight(0xfff4e7, 0x666d78, 0.65);
const key = new THREE.DirectionalLight(0xfff4e7, 1.2);
key.position.set(1, 2, 3);
key.shadow.mapSize.set(512, 512);
key.shadow.bias = -0.00015;
key.shadow.normalBias = 0.0007;
key.shadow.radius = 3;
fill.visible = key.visible = false;
scene.add(fill, key, key.target);
const cameraLighting = new CameraLighting(renderer, scene, key, fill);

const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 10);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.8, zoomSpeed: 0.6, autoRotate: true, autoRotateSpeed: 0.8 });
let idle;
controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idle); });
controls.addEventListener('end', () => { clearTimeout(idle); idle = setTimeout(() => { controls.autoRotate = true; }, 5000); });
// la camera de la personne : le visage est a z = 0, elle est a f (en hauteurs d'image) devant lui
const arCamera = new THREE.PerspectiveCamera(42, 4 / 3, 0.05, 20);
let focal = 1.3;
const onScreen = p => [p.x * focal / (focal - p.z), p.y * focal / (focal - p.z)];   // un point de la scene, a l'ecran, en hauteurs d'image

/* ---------- la monture et ses mesures ---------- */
const gltf = await new GLTFLoader().parseAsync(await unzip('./E_navy.petit?v=2712-1020'), './')   // E_navy.glb, memes images et meme forme, serre (outils/petit_monture.py);
const root = gltf.scene;
const lenses = [], temples = [], castFront = [];
root.traverse(o => {
  if (!o.isMesh) return;
  if (o.name.startsWith('lens')) lenses.push(o);
});
// textures nettes meme de biais (gravure blanche de l'interieur des branches), sur ordinateur comme sur iPhone
const maxAniso = renderer.capabilities.getMaxAnisotropy();
root.traverse(o => {
  if (!o.isMesh) return;
  for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) {
    const t = o.material[k];
    if (t) { t.anisotropy = maxAniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; }
  }
});
root.updateMatrixWorld(true);
const lensBox = new THREE.Box3();
lenses.forEach(l => lensBox.expandByObject(l));
const LENS = lensBox.getCenter(new THREE.Vector3());
// les verres optiques de la salle reconnaissent les pieces par leur nom
lenses.forEach(l => { l.geometry.computeBoundingBox(); l.name = (l.geometry.boundingBox.getCenter(new THREE.Vector3()).x < 0 ? 'Left' : 'Right') + '_Lens'; });
// au centre exact de chaque verre, un point du fichier 3D regarde 28 degres a cote : il ferait un rond blanc dans les reflets. On lui rend l'orientation de la surface qui l'entoure
lenses.forEach(l => {
  const p = l.geometry.attributes.position, n = l.geometry.attributes.normal, t = l.geometry.index, k = p.count, sum = Array.from({ length: k }, () => new THREE.Vector3()), low = new Float32Array(k).fill(1), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), G = [];
  for (let i = 0; i < t.count; i += 3) { const v = [t.getX(i), t.getX(i + 1), t.getX(i + 2)]; a.fromBufferAttribute(p, v[0]); b.fromBufferAttribute(p, v[1]).sub(a); c.fromBufferAttribute(p, v[2]).sub(a); const g = b.clone().cross(c); if (g.length() < 1e-12) continue; G.push([v, g]); v.forEach(q => sum[q].add(g)); }   // les triangles vides ne comptent pas
  sum.forEach(s => s.normalize()); for (const [v, g] of G) { g.normalize(); v.forEach(q => { low[q] = Math.min(low[q], g.dot(sum[q])); }); }
  for (let q = 0; q < k; q++) if (low[q] > 0.99 && a.fromBufferAttribute(n, q).normalize().dot(sum[q]) < 0.97) n.setXYZ(q, sum[q].x, sum[q].y, sum[q].z);   // surface lisse autour, mais point tourne : on corrige
  n.needsUpdate = true;
});
const hinges = ['Left_Temple_Hinge', 'Right_Temple_Hinge'].map(n => root.getObjectByName(n));
// fermeture : branche gauche a 81 degres (reglage demande), droite comme dans le fichier
const FOLD_MAX = hinges.map((h, i) => THREE.MathUtils.degToRad(i ? (h.userData.closedAngleDegrees ?? 84) : -81));
hinges.forEach((h, i) => {
  h.rotation.order = 'YXZ';
  h.children.forEach(c => { if (c.isMesh && c.name.startsWith('temple')) { temples[i] = c; c.userData.armSide = i ? 1 : -1; } });
});
root.traverse(o => { if (o.isMesh && !o.name.includes('Lens') && !hinges.some(h => h.children.includes(o))) castFront.push(o); });

// geometrie de chaque branche au repos : x et y moyens a une profondeur donnee
const templeSamples = temples.map(t => {
  const p = t.geometry.attributes.position, v = new THREE.Vector3(), out = [];
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(t.matrixWorld);
  for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(toRoot); out.push(Math.abs(v.x), v.y, v.z); }
  return out;
});
// table au millimetre, calculee une fois (le suivi la lit plusieurs fois par seconde)
const TABLE_Z0 = -0.1, TABLE_STEP = 0.001, TABLE_N = 180;
const templeTable = templeSamples.map((a, side) => {
  const out = new Float32Array(TABLE_N * 2);
  for (let b = 0; b < TABLE_N; b++) {
    const z = TABLE_Z0 + b * TABLE_STEP;
    let sx = 0, sy = 0, n = 0;
    for (let k = 0; k < a.length; k += 3) if (Math.abs(a[k + 2] - z) < 0.004) { sx += a[k]; sy += a[k + 1]; n++; }
    out[b * 2] = n ? sx / n : Math.abs(hinges[side].position.x);
    out[b * 2 + 1] = n ? sy / n : hinges[side].position.y;
  }
  return out;
});
function templeAt(side, z) {
  const f = THREE.MathUtils.clamp((z - TABLE_Z0) / TABLE_STEP, 0, TABLE_N - 1.001), b = Math.floor(f), t = f - b, T = templeTable[side];
  return [T[b * 2] + (T[b * 2 + 2] - T[b * 2]) * t, T[b * 2 + 1] + (T[b * 2 + 3] - T[b * 2 + 1]) * t];
}

// hierarchie : ancre (le milieu des verres, la ou il se pose devant ce visage) -> inclinaison -> monture ; en metres
const studio = new THREE.Group();
const anchor = new THREE.Group(); anchor.visible = false; scene.add(anchor);
const model = new THREE.Group(); model.scale.setScalar(FIT_SIZE); anchor.add(model);
const navy = new THREE.Group(); navy.position.copy(LENS).negate(); model.add(navy);

const optics = new LensCompositor(renderer, scene, { absorption: [0.03, 0.03, 0.03], strength: 1 });
// verres clairs, ou solaires : un gris neutre qui laisse passer 14 % de la lumiere (categorie 3). La teinte monte et descend en douceur
const SUN = 65; let tint = 1, tintGoal = 1;
const CLEAR_LENS = new THREE.Color(0xffffff), DARK_LENS = new THREE.Color(0x14161a);
function tintLenses(dt) {
  if (tint === tintGoal) return; const d = tintGoal - tint; tint = Math.abs(d) < 0.3 ? tintGoal : tint + d * (1 - Math.exp(-dt / 0.12));
  const s = (tint - 1) / (SUN - 1); lenses.forEach(l => { if (l.userData.lensTint) l.userData.lensTint.value = tint; else { l.material.color.lerpColors(CLEAR_LENS, DARK_LENS, s); l.material.opacity = 0.12 + 0.76 * s; } });
}
const teintes = [...document.querySelectorAll('.verres button')];
teintes.forEach((b, i) => { b.onclick = () => { tintGoal = i ? SUN : 1; teintes.forEach((o, k) => o.setAttribute('aria-pressed', String(k === i))); }; });
if (OFF.has('optics')) lenses.forEach(l => { l.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, envMapIntensity: 1.2, depthWrite: false, side: THREE.DoubleSide }); l.renderOrder = 30; });
else optics.add(root);
// ce que les verres refletent sur le visage : une piece ordinaire derriere la camera, plus claire en haut, avec une fenetre aux bords doux (au studio, rien ne change)
const lensRoom = (() => {
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;float box(vec2 p,vec2 c,vec2 h,float e){vec2 q=smoothstep(h+e,h-e,abs(p-c));return q.x*q.y;}
      void main(){vec3 n=normalize(d);float up=n.y,az=atan(n.x,n.z),el=asin(up);float v=mix(.16,.62,smoothstep(-.5,.75,up));
      v+=4.2*box(vec2(az,el),vec2(-.62,.42),vec2(.26,.24),.07)*(1.-.85*box(vec2(az,el),vec2(-.62,.42),vec2(.014,.4),.012));v+=1.1*box(vec2(az,el),vec2(.75,.5),vec2(.2,.16),.12);gl_FragColor=vec4(vec3(v)*vec3(1.,.99,.965),1.);}` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m)); return pmrem.fromScene(s, 0.012).texture;
})();
function lensMirror(on) { lenses.forEach(l => { l.material.envMap = on ? lensRoom : null; l.material.envMapIntensity = on ? 0.85 : 0.3; l.material.needsUpdate = true; }); }

// cadrage studio
const box = new THREE.Box3().setFromObject(root);
const size = box.getSize(new THREE.Vector3());
const centre = box.getCenter(new THREE.Vector3());
function toStudio() { navy.remove(root); studio.add(root); root.position.copy(centre).negate(); root.traverse(o => { if (o.isMesh) o.castShadow = !o.name.includes('Lens'); }); }
function toFace() { studio.remove(root); navy.add(root); root.position.set(0, 0, 0); root.traverse(o => { if (o.isMesh) o.castShadow = castFront.includes(o); }); }
studio.rotation.x = 0.06; scene.add(studio); toStudio();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity: 0.14 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -size.y / 2 - 0.004; ground.receiveShadow = true; scene.add(ground);
const dist = Math.max(size.x, size.y, size.z) / (2 * Math.tan(camera.fov * Math.PI / 360)) * 1.35;
camera.position.set(0.6, 0.38, 1).normalize().multiplyScalar(dist);
camera.near = dist / 50; camera.far = dist * 10; camera.updateProjectionMatrix();
controls.minDistance = dist * 0.4; controls.maxDistance = dist * 1.8;

/* ---------- branches : pliage (studio et deux mains) + ajustement a la tete ---------- */
const rig = {
  angles: [0, 0],                         // 0 ouvert, 1 ferme
  fit: [[0, 0], [0, 0]],                  // [lacet, tangage] d'ajustement a la tete, par branche
  apply() { hinges.forEach((h, i) => h.rotation.set(this.fit[i][1], this.fit[i][0] * (1 - this.angles[i]) + FOLD_MAX[i] * this.angles[i], 0)); root.updateMatrixWorld(true); },
  set(values) { this.angles = values.map(v => THREE.MathUtils.clamp(v, 0, 1)); this.apply(); },
  // point de la branche (0 charniere, 1 bout) a l'ecran, pour le pliage a deux mains
  project(side, arm, value) {
    const h = hinges[side], [x, y] = templeAt(side, h.position.z - arm * 0.12);
    const p = new THREE.Vector3((side ? 1 : -1) * x, y, h.position.z - arm * 0.12).sub(h.position);
    p.applyAxisAngle(new THREE.Vector3(0, 1, 0), FOLD_MAX[side] * value).add(h.position).applyMatrix4(root.matrixWorld);
    return onScreen(p);
  },
};
let folded = false, foldAnim = null;
foldBtn.disabled = false;
foldBtn.onclick = () => {
  folded = !folded;
  foldBtn.textContent = folded ? 'Ouvrir les branches' : 'Fermer les branches';
  foldAnim = { start: performance.now(), from: rig.angles.slice(), to: folded ? 1 : 0 };
};

// la monture sur cette tete : ou elle repose, son inclinaison, ses branches ouvertes et descendues jusqu'aux oreilles (repos.mjs, en millimetres)
function setRest(r) {
  model.rotation.x = r.tilt;
  headGroup.position.set(-r.x, -r.y, -r.z).multiplyScalar(0.001);
  hinges.forEach((h, i) => { armRest[i] = [(i ? -1 : 1) * r.yaw[i], r.pitch[i]]; hookStart[i] = (r.toEar[i] / FIT_SIZE + 12) / 1000; hair?.fit(i, r.toEar[i] / FIT_SIZE / 1000, r.slide[i] / 1000, r.bend / 1000, [r.y + (h.position.y - LENS.y) * 1000 * FIT_SIZE, r.z + (h.position.z - LENS.z) * 1000 * FIT_SIZE]); });
}
const armRest = [[0, 0], [0, 0]];                       // ou les branches doivent etre, portees ; en main elles reviennent droites
function settleArms(share) {
  let moved = false;
  rig.fit.forEach((f, i) => { for (let k = 0; k < 2; k++) { const d = armRest[i][k] - f[k]; if (d) { f[k] = Math.abs(d) < 1e-4 ? armRest[i][k] : f[k] + d * share; moved = true; } } });
  if (moved) rig.apply();
}

// portee, la branche garde toute sa partie droite ; le crochet, qui descend derriere l'oreille, est coupe 12 mm apres elle,
// dans le repere de la branche elle-meme : jamais visible de face, quelle que soit l'ouverture
renderer.localClippingEnabled = true;
const hookStart = [0.098, 0.098], cutPlanes = [new THREE.Plane(), new THREE.Plane()];
temples.forEach(t => { t.material = t.material.clone(); t.material.clippingPlanes = []; });
function cutTemples(on) {
  hair?.wear(on);
  temples.forEach((t, i) => {
    hinges[i].updateMatrixWorld(true);
    t.material.clippingPlanes = on ? [cutPlanes[i].set(new THREE.Vector3(0, 0, 1), hookStart[i]).applyMatrix4(hinges[i].matrixWorld)] : [];
  });
}
/* ---------- camera ---------- */
const pinch = new PinchGrab(), secondGrip = new TwoHandFold();
const cameraCanvas = document.createElement('canvas'), cameraContext = cameraCanvas.getContext('2d', { alpha: false });
cameraCanvas.width = 960; cameraCanvas.height = 720;
const videoTexture = new THREE.CanvasTexture(cameraCanvas);
videoTexture.colorSpace = THREE.SRGBColorSpace;
videoTexture.generateMipmaps = false;
videoTexture.minFilter = THREE.LinearFilter;
const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: videoTexture, depthWrite: false, depthTest: false, toneMapped: false }));
backdrop.position.z = -2; backdrop.renderOrder = -1000; backdrop.visible = false;
scene.add(backdrop);
// les cheveux passent devant les branches quand ils couvrent l'oreille (cheveux.mjs)
const hair = OFF.has('hair') ? null : new Hair(videoTexture);
if (hair) temples.forEach((t, i) => hair.dress(t.material, i, t.position.z));
const room = OFF.has('room') ? null : new RoomLight();                // la lumiere de la piece, lue sur le visage (lumiere.mjs)
const video = document.createElement('video');
video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
document.body.append(video);

let live = false, stream = null, faceWorker = null, headWorker = null, workerReady = false, workerBusy = false, latestResult = null;
let trackingReady = false, previous = -1, lastSubmitted = 0, cameraEpoch = 0, missingSince = 0, stillPhoto = null, photos = [];
let tookOff = false, extrasStarted = false, faceSince = 0;
const rings = [...document.querySelectorAll('.grab-ring')], ringP = new THREE.Vector3();
let lastFaceFit = null, handsReady = false, currentHands = [], currentWorldHands = [], currentHandLabels = [], heldPose = null, returnPose = null;
let videoAspect = 4 / 3, tap = null, foldTween = null, carry = null, nearSince = 0;

/* ---------- la tete de la personne : elle cache ce qui passe derriere elle, et recoit l'ombre ---------- */
const headGroup = new THREE.Group(); headGroup.scale.setScalar(0.001); anchor.add(headGroup);
let headMask = null, faceShadow = null, shown = null;              // shown : la tete d'ou l'on part { V, rest }
const heads = new Map();                                             // celles qui arrivent, en attendant que le suivi s'en serve
function createHead(triangles, n) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
  headMask = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  headMask.renderOrder = -100; headMask.frustumCulled = false; headMask.visible = false;
  // l'ombre douce de la monture sur le visage
  faceShadow = new THREE.Mesh(geometry, new THREE.ShadowMaterial({ opacity: 0.065, depthWrite: false }));
  faceShadow.receiveShadow = true; faceShadow.frustumCulled = false; faceShadow.visible = false; faceShadow.renderOrder = -90;
  headGroup.add(headMask, faceShadow);
}
let earTops = null;                                                 // pour chaque branche, les points du haut de l'oreille (la premiere est a gauche dans l'image)
const mixed = (a, b, s) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * s) : a + (b - a) * s;
let shownRest = null, goal = 0, settled = false;
function wearHead(version, mix) {   // la tete change quand elle est mieux connue : la monture glisse d'une place a l'autre en meme temps que le suivi
  const next = heads.get(version); if (!next) return !!shownRest;
  const a = headMask.geometry.attributes.position;
  if (goal !== version) { shown = shownRest && { V: a.array.slice(), rest: shownRest }; goal = version; settled = false; }   // on part de ce qui est affiche
  if (settled) return true;
  const s = shown ? mix : 1, A = shown?.V, B = next.V; if (s >= 1) a.array.set(B); else for (let i = 0; i < B.length; i++) a.array[i] = A[i] + (B[i] - A[i]) * s;
  a.needsUpdate = true; if (!OFF.has('shadow') || room) headMask.geometry.computeVertexNormals();
  const r = {}; for (const k of ['x', 'y', 'z', 'tilt', 'pitch', 'yaw', 'toEar', 'slide', 'bend']) r[k] = shown ? mixed(shown.rest[k], next.rest[k], s) : next.rest[k];
  const first = !shownRest; shownRest = r; setRest(r); if (first) settleArms(1);
  if (s >= 1) { settled = true; for (const v of heads.keys()) if (v < version) heads.delete(v); }
  return true;
}

// les doigts qui tiennent la monture passent devant elle
const handOcclusion = new THREE.Group(); handOcclusion.visible = false; scene.add(handOcclusion);
const fingerSegments = [];
for (let i = 0; i < 4; i++) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(1, 1, 3, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide }));
  mesh.renderOrder = -110; mesh.frustumCulled = false; handOcclusion.add(mesh); fingerSegments.push(mesh);
}

const vec = (o, k) => [o.x, o.y, o.z].map(v => v * k);
// les points de la monture, en millimetres : la face, et chaque branche (celle du cote x negatif d'abord)
function framePoints() {
  const toRoot = new THREE.Matrix4(), v = new THREE.Vector3(), lists = [[], [], []], back = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse(o => { if (!o.isMesh) return; const at = hinges.findIndex(h => h.children.includes(o)), out = lists[at + 1], p = o.geometry.attributes.position; toRoot.copy(back).multiply(o.matrixWorld); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(toRoot); out.push(v.x * 1000, v.y * 1000, v.z * 1000); } });
  return { front: Float32Array.from(lists[0]), arms: [Float32Array.from(lists[1]), Float32Array.from(lists[2])], hinges: hinges.map(h => vec(h.position, 1000)), lens: vec(LENS, 1000) };
}
const FRAME = framePoints();
async function startTrackingWorker() {
  if (workerReady) return;
  faceWorker?.terminate(); headWorker?.terminate();
  await new Promise((resolve, reject) => {
    faceWorker = new Worker(new URL('./suivi-worker.js?v=2712-1020', import.meta.url), { type: 'module' });
    headWorker = new Worker(new URL('./tete-worker.js?v=2712-1020', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { faceWorker.terminate(); headWorker.terminate(); reject(new Error('Le suivi du visage met trop de temps à charger.')); }, 45000);
    const broken = m => { clearTimeout(timer); workerBusy = false; if (!workerReady) reject(new Error(m)); else { msg.textContent = 'Suivi du visage : ' + m; stopWear(); } };
    faceWorker.onerror = headWorker.onerror = e => broken(e.message || 'suivi du visage arrêté');
    let ready = 0; const one = () => { if (++ready === 2) { clearTimeout(timer); workerReady = true; resolve(); } };
    faceWorker.onmessage = ({ data }) => {
      if (data.type === 'ready') { reader = data; headWorker.postMessage({ type: 'points', ids: data.ids, mediapipe: data.mediapipe }); one(); }
      else if (data.type === 'handsReady') handsReady = true;
      else if (data.type === 'handsError') handsReady = false;
      else if (data.type === 'someoneElse') { if (live && !pinch.held) { cameraEpoch++; faceSince = 0; forgetHead(); } }   // une autre personne s'est assise : on apprend sa tete
      else if (data.type === 'result') {
        workerBusy = false;
        if (trackingReady && data.epoch === cameraEpoch) {
          latestResult?.bitmap.close();
          latestResult = data;
          submitTrackingFrame(performance.now());
        } else data.bitmap.close();
      } else if (data.type === 'error') broken(data.message);
    };
    headWorker.onmessage = ({ data }) => {
      if (data.type === 'ready') { if (!headMask) createHead(data.triangles, data.n); earTops = data.earTops; room?.skin(data.bits); one(); }
      else if (data.type === 'head') { heads.set(data.version, data); newMeasures(data); }
      else if (data.type === 'measured') cardDone();
      else if (data.type === 'error') broken(data.message);
    };
    const line = new MessageChannel();
    faceWorker.postMessage({ type: 'init', backend: params.get('faceBackend') || 'GPU', reader: params.get('reader') || '', port: line.port1 }, [line.port1]);
    headWorker.postMessage({ type: 'init', port: line.port2, size: FIT_SIZE, ...FRAME }, [line.port2]);
  });
}
let reader = null;

// l'image part au suivi et revient avec son resultat : ce qui est affiche est toujours ce qui a ete mesure
function submitTrackingFrame(now) {
  if (!trackingReady || document.hidden || !workerReady || workerBusy) return;
  if (stillPhoto ? now - lastSubmitted < 60 : video.readyState < 2 || video.currentTime === previous || now - lastSubmitted <= 8) return;
  workerBusy = true;
  const epoch = cameraEpoch;
  previous = video.currentTime; lastSubmitted = now;
  createImageBitmap(stillPhoto || video).then(bitmap => {
    if (!trackingReady || epoch !== cameraEpoch) { bitmap.close(); workerBusy = false; return; }
    faceWorker.postMessage({ type: 'frame', bitmap, timestamp: now, epoch, focal, still: !!stillPhoto, log: params.has('log'), hands: handsReady, handsEvery: pinch.held || pinch.candidateAt !== null || !!returnPose || !!secondGrip.grip || !!secondGrip.candidate }, [bitmap]);
  }).catch(e => { workerBusy = false; msg.textContent = 'Image caméra indisponible : ' + e.message; });
}

async function startWear() {
  wearBtn.disabled = true;
  const epoch = cameraEpoch;
  let phase = 'camera';
  msg.textContent = 'Autorisez la caméra…';
  try {
    if (params.get('video')) {
      // video de test a la place de la camera (meme chemin que la camera)
      video.src = params.get('video'); video.loop = true; await video.play();
      cameraCanvas.width = video.videoWidth; cameraCanvas.height = video.videoHeight;
    } else if (params.get('motion')) {
      const img = new Image(); img.src = params.get('motion'); await img.decode();
      const src = document.createElement('canvas'); src.width = 800; src.height = Math.round(800 * img.naturalHeight / img.naturalWidth);
      const c = src.getContext('2d');
      setInterval(() => { const t = performance.now() / 1000; c.fillStyle = '#ddd'; c.fillRect(0, 0, src.width, src.height); c.save(); const amp = +(params.get('amp') ?? 1); c.translate(Math.sin(t * 2.2) * 60 * amp, Math.cos(t * 1.4) * 20 * amp); c.rotate(Math.sin(t * 1.7) * 0.12 * amp); c.globalAlpha = 1; if (!amp) { c.drawImage(img, 0, 0, src.width, src.height); const d = c.getImageData(0, 0, 64, 64); for (let i = 0; i < d.data.length; i++) d.data[i] += (Math.random() * 6) | 0; c.putImageData(d, 0, 0); } c.drawImage(img, 0, 0, src.width, src.height); c.restore(); }, 1000 / 30);
      stream = src.captureStream(30);
      video.srcObject = stream; await video.play();
      cameraCanvas.width = src.width; cameraCanvas.height = src.height;
    } else if (params.get('photo')) {
      // photo de test a la place de la camera ; plusieurs, separees par des virgules : __navy.next() passe a la suivante
      photos = await Promise.all(params.get('photo').split(',').map(async u => { const i = new Image(); i.src = u; await i.decode(); return i; })); stillPhoto = photos[0];
      cameraCanvas.width = stillPhoto.naturalWidth; cameraCanvas.height = stillPhoto.naturalHeight;
      cameraContext.drawImage(stillPhoto, 0, 0);
    } else {
      stream = await requestCamera(navigator, document, isSecureContext, MOBILE ? 1280 : 960, MOBILE ? 30 : 60);
      if (epoch !== cameraEpoch) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream; await video.play();
      cameraCanvas.width = video.videoWidth; cameraCanvas.height = video.videoHeight;
      cameraContext.drawImage(video, 0, 0);
    }
    phase = 'tracker';
    msg.textContent = 'Chargement du suivi du visage…';
    await startTrackingWorker();
    if (epoch !== cameraEpoch) return;
  } catch (e) {
    msg.textContent = cameraErrorMessage(e, phase);
    stopWear();
    wearBtn.disabled = false;
    return;
  }
  videoTexture.dispose();   // la carte graphique garde la taille de la premiere image : la refaire a celle de cette camera, sinon image noire ou decalee
  videoAspect = cameraCanvas.width / cameraCanvas.height;
  focal = focalOf(videoAspect);
  videoTexture.needsUpdate = true;
  extrasStarted = false; faceSince = 0; previous = -1; lastFaceFit = null; forgetHead();
  trackingReady = true; live = true;
  document.body.classList.add('live');
  foldAnim = null; folded = false; foldBtn.textContent = 'Fermer les branches'; rig.set([0, 0]);
  toFace();
  scene.background = null; ground.visible = false; studio.visible = false;
  // meme lumiere que le studio : l'ombre suit la tete
  studioKey.visible = false; key.visible = true; fill.visible = false; key.castShadow = !OFF.has('shadow');
  key.intensity = studioKey.intensity; key.color.copy(studioKey.color); key.shadow.radius = 5;
  const shadowSize = 112;   // une carte d'ombre grossiere, lissee : le bord de l'ombre s'etale sur 4 a 5 mm, comme dans une piece
  if (key.shadow.mapSize.x !== shadowSize) { key.shadow.map?.dispose(); key.shadow.map = null; key.shadow.mapSize.set(shadowSize, shadowSize); }
  backdrop.visible = true; lensMirror(true);
  controls.enabled = false;
  wearBtn.textContent = 'Retour au studio'; wearBtn.disabled = false;
  msg.textContent = 'Regardez la caméra un instant : la monture s’ajuste à votre visage.';
  resize();
}

function stopWear() {
  cameraEpoch++;
  trackingReady = false; live = false;
  document.body.classList.remove('live');
  stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; stillPhoto = null;
  latestResult?.bitmap.close(); latestResult = null; forgetHead();
  pinch.reset(); secondGrip.reset(); heldPose = returnPose = null;
  anchor.visible = false; backdrop.visible = false; handOcclusion.visible = false; cutTemples(false); hair?.bare();
  [headMask, faceShadow].forEach(o => { if (o) o.visible = false; });
  rig.fit = [[0, 0], [0, 0]]; rig.set([0, 0]);
  toStudio(); studio.visible = true;
  scene.background = STUDIO_BG; ground.visible = true;
  cameraLighting.setEnabled(false); scene.environmentIntensity = STUDIO_AROUND; lensMirror(false);
  key.visible = fill.visible = false; key.castShadow = false; studioKey.visible = true;
  key.shadow.radius = 3;
  controls.enabled = true;
  wearBtn.textContent = 'Porter la monture'; rings.forEach(r => { r.hidden = true; });
  resize();
}
wearBtn.disabled = false;
wearBtn.onclick = () => live ? (stopWear(), msg.textContent = '') : startWear();

/* ---------- prise en main : pincer une charniere pour retirer la monture ---------- */
function hingePointsLocal() {
  // charnieres dans le repere de l'ancre, monture ouverte
  model.updateMatrix(); return hinges.map(h => h.position.clone().sub(LENS).applyMatrix4(model.matrix));
}
function updateHandInteraction(now, fit) {
  handOcclusion.visible = false;
  if (!handsReady) { pinch.reset(); heldPose = returnPose = null; return; }
  anchor.updateMatrixWorld(true);
  const hingeLocal = hingePointsLocal();
  const facePose = { position: anchor.position.clone(), quaternion: anchor.quaternion.clone(), scale: anchor.scale.clone() };
  const holding = heldPose?.rendered;
  const hingeScreen = hingeLocal.map(p => holding ? p.clone().multiply(holding.scale).applyQuaternion(holding.quaternion).add(holding.position) : p.clone().applyMatrix4(anchor.matrixWorld)).map(onScreen);
  const transferGrip = secondGrip.grip ? { ...secondGrip.grip } : null;
  const grab = pinch.update(currentHands, now, videoAspect, hingeScreen, 0.14 * (holding?.scale.x || fit.scale), currentWorldHands, { handLabels: currentHandLabels, transferPoint: secondGrip.grip?.last });
  if (grab.event === 'handover' && holding) { anchor.position.copy(holding.position); anchor.quaternion.copy(holding.quaternion); anchor.scale.copy(holding.scale); }
  let handoverPoint = null;
  if (grab.event === 'handover' && transferGrip) {
    // point de la branche que la main qui recoit tenait, dans le repere de l'ancre
    const g = transferGrip, h = hinges[g.side], z = h.position.z - g.arm * 0.12, [x, y] = templeAt(g.side, z);
    const p = new THREE.Vector3((g.side ? 1 : -1) * x, y, z).sub(h.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), FOLD_MAX[g.side] * rig.angles[g.side]).add(h.position);
    root.updateMatrixWorld(true);
    handoverPoint = anchor.worldToLocal(p.applyMatrix4(root.matrixWorld));
  }
  if (grab.event === 'grab' || grab.event === 'handover') {
    tookOff = true;
    secondGrip.reset(); tap = null; foldTween = null; carry = null;
    heldPose = { position: anchor.position.clone(), quaternion: anchor.quaternion.clone(), scale: anchor.scale.clone(), hingeSide: handoverPoint ? -1 : grab.hingeIndex, hinge: handoverPoint || hingeLocal[grab.hingeIndex].clone(), point: new THREE.Vector2(...grab.point), rotation: new THREE.Quaternion(), zoom: 1, time: now, filter: new GripFilter(grab.point, now) };
    returnPose = null;
  }
  if (grab.held && heldPose) {
    rig.fit.forEach(f => { f[0] *= 0.85; f[1] *= 0.85; });
    const rotation = grab.rotation || new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), grab.roll).toArray();
    const stable = heldPose.filter.update(grab.point, rotation, grab.scale, now);
    heldPose.point.fromArray(stable.point); heldPose.rotation.fromArray(stable.rotation); heldPose.zoom = stable.scale;
    anchor.quaternion.copy(heldPose.quaternion).premultiply(heldPose.rotation);
    anchor.scale.copy(heldPose.scale).multiplyScalar(heldPose.zoom);
    const hinge = heldPose.hinge.clone().multiply(anchor.scale).applyQuaternion(anchor.quaternion);
    const original = heldPose.hinge.clone().multiply(heldPose.scale).applyQuaternion(heldPose.quaternion).add(heldPose.position);
    const near = (focal - original.z) / focal;   // a cette profondeur, ce que vaut un pas des doigts a l'ecran
    anchor.position.set(original.x + (heldPose.point.x - grab.point[0] + grab.offset[0]) * near - hinge.x, original.y + (heldPose.point.y - grab.point[1] + grab.offset[1]) * near - hinge.y, original.z - hinge.z);
    anchor.updateMatrixWorld(true);
    const W = 0.14 * heldPose.scale.x;

    // ---- tenir a deux mains : l'autre main pince l'autre charniere ----
    const other = currentHands.map((h, i) => i === grab.handIndex ? null : handPinch(h, videoAspect)).filter(Boolean);
    if (!carry && !secondGrip.grip) {
      const free = hingeLocal.map(p => onScreen(p.clone().applyMatrix4(anchor.matrixWorld)));
      const cand = other.find(h => h.ratio < 0.46 && free.some((q, i) => i !== heldPose.hingeSide && Math.hypot(h.point[0] - q[0], h.point[1] - q[1]) < W * 0.22));
      if (cand) carry = { a0: grab.point.slice(), b0: cand.point.slice(), last: cand.point.slice(), seen: now, pos: anchor.position.clone(), quat: anchor.quaternion.clone(), angle: 0, mid: new THREE.Vector2() };
    }
    if (carry) {
      const b = other.sort((x, y) => Math.hypot(x.point[0] - carry.last[0], x.point[1] - carry.last[1]) - Math.hypot(y.point[0] - carry.last[0], y.point[1] - carry.last[1]))[0];
      if (b && b.ratio < 0.68 && Math.hypot(b.point[0] - carry.last[0], b.point[1] - carry.last[1]) < W * 0.6) { carry.last = b.point.slice(); carry.seen = now; }
      if (now - carry.seen > 160) {
        // l'autre main lache : la main qui tient reprend la monture la ou elle est, sans saut
        carry = null;
        heldPose.position.copy(anchor.position); heldPose.quaternion.copy(anchor.quaternion); heldPose.scale.copy(anchor.scale);
        heldPose.point.set(...grab.point); heldPose.rotation.identity(); heldPose.zoom = 1; heldPose.filter = new GripFilter(grab.point, now);
        pinch.origin = pinch.point.slice(); pinch.originOrientation = pinch.orientation; pinch.originPalm = pinch.palm; pinch.originAngle = pinch.angle;
      } else {
        // milieu des deux mains, penche comme la ligne qui les relie
        const a = grab.point, c = carry.last;
        const turn = Math.atan2(c[1] - a[1], c[0] - a[0]) - Math.atan2(carry.b0[1] - carry.a0[1], carry.b0[0] - carry.a0[0]);
        carry.angle += (Math.atan2(Math.sin(turn), Math.cos(turn)) - carry.angle) * 0.5;
        carry.mid.lerp(new THREE.Vector2((a[0] + c[0] - carry.a0[0] - carry.b0[0]) / 2, (a[1] + c[1] - carry.a0[1] - carry.b0[1]) / 2), carry.mid.lengthSq() ? 0.5 : 1);
        anchor.quaternion.copy(carry.quat).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), carry.angle));
        anchor.position.set(carry.pos.x + carry.mid.x * near, carry.pos.y + carry.mid.y * near, carry.pos.z);
        anchor.scale.copy(heldPose.scale);
        anchor.updateMatrixWorld(true);
      }
    }

    // ---- aimant : devant les yeux, la monture est attiree vers sa place, puis se pose ----
    if (lastFaceFit && anchor.visible) {
      const d = Math.hypot(anchor.position.x - facePose.position.x, anchor.position.y - facePose.position.y) / W;
      if (d > 0.6) heldPose.away = true;          // l'aimant ne s'arme qu'une fois la monture retiree du visage
      const pull = !heldPose.away ? 0 : THREE.MathUtils.clamp(1 - d / 0.35, 0, 1) ** 2 * 0.75;
      if (pull > 0) {
        anchor.position.lerp(facePose.position, pull);
        anchor.quaternion.slerp(facePose.quaternion, pull);
        anchor.scale.lerp(facePose.scale, pull);
        anchor.updateMatrixWorld(true);
      }
      if (heldPose.away && d < 0.12 && rig.angles.every(v => v < 0.2)) {
        if (!nearSince) nearSince = now;
        if (now - nearSince > 280) {
          returnPose = { position: anchor.position.clone(), quaternion: anchor.quaternion.clone(), scale: anchor.scale.clone(), angles: rig.angles.slice(), time: now };
          heldPose = null; carry = null; nearSince = 0; secondGrip.reset();
          pinch.reset(); pinch.cooldownUntil = now + 900;
          msg.textContent = '';
          return;
        }
      } else nearSince = 0;
    }

    const hadGrip = secondGrip.grip;
    const foldedNow = carry ? null : secondGrip.update(currentHands, grab.handIndex, now, videoAspect, 0.14 * heldPose.scale.x, rig.angles, (side, arm, angle) => rig.project(side, arm, angle));
    const grip = secondGrip.grip;
    if (grip && !hadGrip) { tap = { side: grip.side, start: now, from: grip.point.slice(), angle: rig.angles[grip.side], moved: 0 }; foldTween = null; }
    if (grip && tap) tap.moved = Math.max(tap.moved, Math.hypot(grip.last[0] - tap.from[0], grip.last[1] - tap.from[1]) / (0.14 * heldPose.scale.x));
    if (!grip && hadGrip && tap) {
      if (now - tap.start < 600 && tap.moved < 0.12) foldTween = { side: tap.side, from: rig.angles[tap.side], to: tap.angle > 0.5 ? 0 : 1, start: now };
      tap = null;
    }
    if (foldTween) {
      const t = THREE.MathUtils.clamp((now - foldTween.start) / 450, 0, 1), e = t * t * (3 - 2 * t), a = rig.angles.slice();
      a[foldTween.side] = foldTween.from + (foldTween.to - foldTween.from) * e;
      rig.set(a);
      if (t === 1) foldTween = null;
    } else if (foldedNow && tap && tap.moved >= 0.05) rig.set(foldedNow);
    heldPose.rendered = { position: anchor.position.clone(), quaternion: anchor.quaternion.clone(), scale: anchor.scale.clone() };
  } else {
    secondGrip.reset(); carry = null; nearSince = 0;
    if (grab.event === 'release' && heldPose?.rendered) returnPose = { ...heldPose.rendered, angles: rig.angles.slice(), time: now };
    heldPose = null;
    if (returnPose) {
      const t = THREE.MathUtils.clamp((now - returnPose.time) / 420, 0, 1), ease = t * t * (3 - 2 * t);
      rig.set(returnPose.angles.map(v => v * (1 - ease)));
      anchor.position.lerpVectors(returnPose.position, anchor.position.clone(), ease);
      anchor.quaternion.slerpQuaternions(returnPose.quaternion, anchor.quaternion.clone(), ease);
      anchor.scale.lerpVectors(returnPose.scale, anchor.scale.clone(), ease);
      if (t === 1) returnPose = null;
    } else if (rig.angles.some(Boolean)) rig.set(rig.angles.map(v => v * 0.8 < 0.01 ? 0 : v * 0.8));
  }
  const hand = currentHands[grab.handIndex];
  if (!grab.held || !hand) return;
  const palm = Math.hypot((hand[5].x - hand[17].x) * videoAspect, hand[5].y - hand[17].y), radius = palm * 0.065;
  const pairs = [[2, 3], [3, 4], [6, 7], [7, 8]], up = new THREE.Vector3(0, 1, 0);
  anchor.updateMatrixWorld(true);
  const hinge = heldPose.hinge.clone().applyMatrix4(anchor.matrixWorld);
  pairs.forEach(([a, b], i) => {
    const z = hinge.z + radius * 0.2, k = (focal - z) / focal;   // a cette profondeur, ce que l'ecran montre
    const A = new THREE.Vector3((hand[a].x - 0.5) * videoAspect * k, (0.5 - hand[a].y) * k, z);
    const B = new THREE.Vector3((hand[b].x - 0.5) * videoAspect * k, (0.5 - hand[b].y) * k, z), d = B.clone().sub(A);
    const mesh = fingerSegments[i];
    mesh.position.copy(A).add(B).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, d.clone().normalize());
    mesh.scale.set(radius, Math.max(radius, d.length() / 3), radius);
  });
  handOcclusion.visible = true;
}

/* ---------- suivi : une image, son resultat, la place de la tete ---------- */
const perf = { log: [], frames: 0, since: performance.now(), lag: 0, ms: [0, 0, 0], good: 0, doubt: 0 };
let strip = null;
const filmNumber = () => { if (params.get('log') !== 'film') return -1; strip ||= new OffscreenCanvas(170, 1).getContext('2d', { willReadFrequently: true }); strip.drawImage(cameraCanvas, 0, 12, 170, 1, 0, 0, 170, 1); const d = strip.getImageData(0, 0, 170, 1).data; let n = 0; for (let b = 0; b < 9; b++) if (d[(12 + b * 18) * 4] > 127) n |= 1 << b; return n; };   // film d'essai : le numero de l'image est ecrit dans son coin
const basis = new THREE.Matrix4(), restPoint = new THREE.Vector3();
function hideFace() {
  anchor.visible = false; handOcclusion.visible = false;
  [headMask, faceShadow].forEach(o => { if (o) o.visible = false; });
  rings.forEach(r => { r.hidden = true; });
  pinch.reset(); heldPose = null;
}
function track(now) {
  if (!trackingReady) return;
  submitTrackingFrame(now);
  if (!latestResult) return;                         // jamais de monture sur une image non mesuree
  const result = latestResult; latestResult = null;
  cameraContext.drawImage(result.bitmap, 0, 0, cameraCanvas.width, cameraCanvas.height);
  try { showFace(result, now); } finally { result.bitmap.close(); }
}
function showFace(result, now) {
  perf.frames++; perf.lag += (now - result.timestamp - perf.lag) * 0.1; perf.good = result.good; perf.doubt = result.doubt; result.ms.forEach((v, i) => { perf.ms[i] += (v - perf.ms[i]) * 0.1; });
  videoTexture.needsUpdate = true;
  currentHands = result.hands || []; currentWorldHands = result.worldHands || []; currentHandLabels = result.handLabels || [];
  if (params.has('log') && !result.pose) (perf.none ||= []).push(filmNumber());
  if (!result.pose && pinch.held && lastFaceFit) { anchor.visible = true; updateHandInteraction(now, lastFaceFit); return; }
  if (!result.pose) { hideFace(); missingSince ||= now; if (now - missingSince > 400) say('Placez votre visage devant la caméra.'); return; }
  missingSince = 0;
  if (!wearHead(result.version, result.mix)) { hideFace(); say('Regardez la caméra un instant : la monture s’ajuste à votre visage.'); return; }
  // le milieu des verres, la ou il repose sur cette tete, vu par la camera : une seule echelle, celle de sa distance
  const { R, t } = result.pose, r = shownRest;
  basis.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
  restPoint.set(r.x, r.y, r.z).applyMatrix4(basis); restPoint.x += t[0]; restPoint.y += t[1]; restPoint.z += t[2];
  const k = focal / -restPoint.z;
  anchor.position.set(restPoint.x * k, restPoint.y * k, 0); anchor.quaternion.setFromRotationMatrix(basis); anchor.scale.setScalar(k * 1000);
  const fit = lastFaceFit = { scale: anchor.scale.x };
  if (params.has('log') && result.raw) perf.log.push([result.timestamp, ...R, ...t, ...result.raw.R, ...result.raw.t, filmNumber(), r.x, r.y, r.z, r.tilt, focal]);
  anchor.visible = true;
  // vitesse : le suivi des mains se charge une fois la monture posee, pas avant
  if (!extrasStarted && !(faceSince ||= now, now - faceSince < 1500)) { extrasStarted = true; if (!OFF.has('hands')) faceWorker.postMessage({ type: 'enableHands' }); hair?.start(earTops); }
  anchor.updateMatrixWorld(true);
  updateHandInteraction(now, fit);
  const worn = !pinch.held && !returnPose;
  if (worn) settleArms(0.35);
  headMask.visible = worn && !OFF.has('head');
  cutTemples(worn && !OFF.has('head'));
  if (worn) room?.look(cameraCanvas, videoAspect, result.pose, focal, headMask.geometry.attributes.position.array, headMask.geometry.attributes.normal.array, now);
  hair?.see(result.bitmap, result.pose, focal, videoAspect, headMask.geometry.attributes.position.array, worn, now);
  faceShadow.visible = !OFF.has('shadow') && headMask.visible;
  showCard(result);
  // signal : un cercle sur chaque charniere tant que la monture n'a pas ete retiree une premiere fois
  const learning = !stillPhoto && now - faceSince < 12000 && !(result.sides[0] && result.sides[1]) && result.views < 20;
  const hint = !tookOff && handsReady && !learning && !measuring && worn;
  anchor.updateMatrixWorld(true);
  rings.forEach((r, i) => {
    r.hidden = !hint;
    if (!hint) return;
    hinges[i].getWorldPosition(ringP).project(arCamera);
    r.style.transform = `translate(${(1 - (ringP.x + 1) / 2) * stage.clientWidth}px, ${(1 - ringP.y) / 2 * stage.clientHeight}px)`;   // image en miroir
  });
  say(carry ? 'Approchez la monture de vos yeux pour la poser.' : pinch.held ? 'Pincez l’autre charnière pour la tenir à deux mains, ou une branche pour la plier.' : measuring ? cardText(result) : learning && now - faceSince > 900 ? 'Tournez lentement la tête, d’un côté puis de l’autre : la monture se cale sur vos oreilles.' : hint ? 'Pincez un cercle pour retirer la monture.' : '');
}
const say = text => { if (msg.textContent !== text) msg.textContent = text; };
function forgetHead() { hair?.reset(); room?.reset(); heads.clear(); shown = shownRest = measures = null; goal = 0; settled = false; missingSince = 0; endCard(); $('mesures').hidden = true; }

/* ---------- les mesures : ecart pupillaire, largeur du visage, monture ; et la carte bancaire, qui donne la taille exacte ---------- */
const pdInput = $('pd'), sizeBtn = $('taille'), FRAME_WIDTH = Math.round(size.x * 1000 * FIT_SIZE);
let measuring = false, cardLine = null, measures = null;
$('monture').textContent = FRAME_WIDTH;
function newMeasures(d) {
  measures = d; if (!live) return;
  if (document.activeElement !== pdInput) pdInput.value = d.pd.toFixed(d.how === 'iris' || !d.how ? 0 : 1).replace('.', ',');
  $('how').textContent = d.how === 'carte' ? 'mesuré' : d.how === 'saisi' ? 'saisi' : 'estimé'; $('visage').textContent = Math.round(d.width); const over = FRAME_WIDTH - d.width; $('verdict').textContent = over < -4 ? 'étroite' : over > 12 ? 'large' : 'à votre taille'; $('mesures').hidden = false;
}
pdInput.onchange = () => { const v = parseFloat(pdInput.value.replace(',', '.')); if (v >= 45 && v <= 80) headWorker.postMessage({ type: 'pd', mm: v }); else { headWorker.postMessage({ type: 'pd', mm: 0 }); } pdInput.blur(); };
pdInput.onkeydown = e => { if (e.key === 'Enter') pdInput.blur(); };
sizeBtn.onclick = () => { if (measuring) endCard(); else if (measures && shownRest) { measuring = true; sizeBtn.textContent = 'Annuler'; const { mid, right, up } = measures.forehead; faceWorker.postMessage({ type: 'card', spot: { mid, right, up } }); } };
function endCard() { if (measuring) faceWorker?.postMessage({ type: 'card', spot: null }); measuring = false; sizeBtn.textContent = 'Taille réelle'; if (cardLine) cardLine.visible = false; }
function cardDone() { measuring = false; sizeBtn.textContent = 'Taille réelle'; if (cardLine) cardLine.visible = false; }
const cardText = r => r.card?.found ? 'Carte trouvée : ne bougez plus.' : 'Posez une carte bancaire à plat sur votre front, dans le cadre.';
function showCard(result) {   // le cadre de la carte, 85,6 x 54 mm, dessine sur le front et qui suit la tete
  if (!measuring) return;
  if (!cardLine) {
    const a = 42.8, b = 27, c = 3.2, s = new THREE.Shape(); s.moveTo(-a + c, -b); s.lineTo(a - c, -b); s.absarc(a - c, -b + c, c, -Math.PI / 2, 0); s.lineTo(a, b - c); s.absarc(a - c, b - c, c, 0, Math.PI / 2); s.lineTo(-a + c, b); s.absarc(-a + c, b - c, c, Math.PI / 2, Math.PI); s.lineTo(-a, -b + c); s.absarc(-a + c, -b + c, c, Math.PI, Math.PI * 1.5);
    const path = new THREE.CatmullRomCurve3(s.getSpacedPoints(160).slice(0, -1).map(p => new THREE.Vector3(p.x, p.y, 0)), true, 'catmullrom', 0);
    cardLine = new THREE.Mesh(new THREE.TubeGeometry(path, 320, 0.45, 6, true), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: false })); cardLine.renderOrder = 50; headGroup.add(cardLine);
  }
  const { mid, up, out } = measures.forehead; cardLine.position.set(...mid); cardLine.rotation.x = Math.atan2(up[2], up[1]); cardLine.material.color.set(result.card?.found ? 0x7dff9b : 0xffffff); cardLine.visible = true;
}

const STUDIO_DIR = studioKey.position.clone().normalize(), STUDIO_AROUND = scene.environmentIntensity, roomDir = new THREE.Vector3();
function matchCameraLight() {
  // la lumiere du studio, orientee comme sur la tete, cadree sur la monture pour une ombre nette
  if (!lastFaceFit) return;
  const p = anchor.position, r = Math.max(0.2, anchor.scale.x * 0.09), c = key.shadow.camera;
  key.target.position.copy(p);
  const l = room?.get(); if (l) { roomDir.set(...l.dir).normalize(); key.intensity = l.lamp; scene.environmentIntensity = l.around; lenses.forEach(v => { v.material.envMapIntensity = l.around; }); if (faceShadow) faceShadow.material.opacity = 0.065 * l.shade; }
  key.position.copy(p).addScaledVector(l ? roomDir : STUDIO_DIR, 3);
  Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: 6 });
  c.updateProjectionMatrix();
}

/* ---------- cadre : l'image camera couvre la fenetre, comme une video en plein ecran ---------- */
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  // ecran vertical (telephone) : la monture doit tenir en largeur
  const fitDist = dist / Math.min(1, camera.aspect * 0.86);   // elle tourne : sa plus grande diagonale aussi doit tenir
  if (Math.abs(camera.position.length() - fitDist) > 1e-4 && !live) camera.position.setLength(fitDist);
  controls.minDistance = fitDist * 0.4; controls.maxDistance = fitDist * 1.8;
  const screen = w / h;
  const halfW = screen > videoAspect ? videoAspect / 2 : screen / 2;
  const halfH = screen > videoAspect ? videoAspect / screen / 2 : 0.5;
  arCamera.position.z = focal; arCamera.fov = 2 * Math.atan(halfH / focal) * 180 / Math.PI; arCamera.aspect = halfW / halfH;
  arCamera.updateProjectionMatrix();
  const far = (focal - backdrop.position.z) / focal; backdrop.scale.set(videoAspect * far, far, 1);
}
new ResizeObserver(resize).observe(stage); resize();

let lastDraw = 0;
renderer.setAnimationLoop(now => {
  if (document.hidden) return;
  tintLenses(Math.min(0.1, (now - lastDraw) / 1000)); lastDraw = now;
  if (foldAnim && !live) {
    const t = Math.min(1, (now - foldAnim.start) / 1000);
    rig.set(foldAnim.from.map((v, i) => { let u = THREE.MathUtils.clamp((t - (foldAnim.to ? i : 1 - i) * 0.18) / 0.82, 0, 1); u = u * u * (3 - 2 * u); return v + (foldAnim.to - v) * u; }));
    if (t === 1) foldAnim = null;
  }
  if (live) {
    if (!latestResult) { submitTrackingFrame(now); return; }  // on ne redessine qu'avec une nouvelle mesure
    track(now);
    if (!OFF.has('light')) matchCameraLight(now);
    if (OFF.has('optics')) renderer.render(scene, arCamera); else optics.render(arCamera);
  } else {
    controls.update();
    if (OFF.has('optics')) renderer.render(scene, camera); else optics.render(camera);
  }
});
window.addEventListener('pagehide', () => { stopWear(); hair?.stop(); faceWorker?.terminate(); headWorker?.terminate(); workerReady = false; });
window.__navy = { ready: true, next: () => { stillPhoto = photos[(photos.indexOf(stillPhoto) + 1) % photos.length]; }, log: () => perf.log, none: () => perf.none || [], parts: () => ({ FRAME, THREE, scene, renderer, anchor, headMask, faceShadow, backdrop, hinges, temples, arCamera, cutPlanes, hair, room }), state: () => ({ live, reader: reader?.reader ?? null, why: reader?.why || '', fps: +(perf.frames * 1000 / (performance.now() - perf.since)).toFixed(1), lag: Math.round(perf.lag), ms: perf.ms.map(v => +v.toFixed(1)), good: perf.good, doubt: perf.doubt, reset: () => { perf.frames = 0; perf.since = performance.now(); }, visible: anchor.visible, scale: +anchor.scale.x.toFixed(4), distance: anchor.visible ? Math.round(focal / anchor.scale.x * 1000) : null, version: goal, measures: measures && { pd: +measures.pd.toFixed(1), width: +measures.width.toFixed(1), how: measures.how, views: measures.views, ms: measures.ms.map(Math.round) }, rest: shownRest, hands: handsReady, shadow: !!faceShadow?.visible, room: room?.at && { dir: room.at.dir.map(v => +v.toFixed(2)), ratio: +room.at.ratio.toFixed(2), level: +room.at.level.toFixed(2) }, hair: hair && { ready: !!hair.ready, why: hair.why || '', ms: Math.round(hair.ms || 0), covered: hair.covered.map(v => +v.toFixed(2)), under: hair.under.map(u => +u.value.toFixed(2)) } }) };
