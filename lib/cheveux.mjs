// Les branches sur cette tete : courbees derriere l'oreille, ou elles finissent en douceur, et glissees sous les cheveux.
// Une oreille libre : la branche reste devant les cheveux. Une oreille couverte : elle entre dessous la ou les cheveux commencent sur la tempe, lu tous les centimetres le long de la branche.
// Les cheveux sont cherches une dizaine de fois par seconde dans un carre droit autour de la tete ; entre deux, ce carre suit la tete.
import * as THREE from 'three';
const N = 512, MM = 360, MID = [0, 275, 20], EVERY = 90, ROWS = 10;
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

export class Hair {
  constructor(video) {
    this.canvas = new OffscreenCanvas(N, N); this.context = this.canvas.getContext('2d', { alpha: false }); this.context.imageSmoothingQuality = 'medium';
    this.mask = new THREE.DataTexture(new Uint8Array(N * N), N, N, THREE.RedFormat); this.mask.minFilter = this.mask.magFilter = THREE.LinearFilter;
    this.u = { hairMask: { value: this.mask }, hairVideo: { value: video }, hairAt: { value: new THREE.Vector2() }, hairX: { value: new THREE.Vector2(1, 0) }, hairY: { value: new THREE.Vector2(0, 1) }, hairSide: { value: 1 }, hairFocal: { value: 1 }, hairAspect: { value: 1 } };
    this.under = [{ value: 0 }, { value: 0 }]; this.line = [null, null]; this.arm = [0, 1].map(() => ({ armZ: { value: 0 }, armSlide: { value: 0 }, armBend: { value: .1 }, armEar: { value: .095 }, armWorn: { value: 0 }, hairRow: { value: new Float32Array(ROWS) }, armSoft: { value: new THREE.Vector2(.018, .002) } })); this.reset();
  }
  reset() { this.covered = [0, 0]; this.rows = null; this.sure = [0, 0]; this.last = 0; this.has = false; this.fresh = true; this.under.forEach(u => { u.value = 0; }); this.arm.forEach(a => a.hairRow.value.fill(0)); }
  start(ears) {   // ears : pour chaque branche, les points du haut de l'oreille
    if (this.worker) return; this.ears = ears; this.worker = new Worker(new URL('./cheveux-worker.js?v=2712-1020', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => { if (data.type === 'ready') this.ready = true; else if (data.type === 'hair') this.got(data); else { this.ready = false; this.why = data.message; } };
    this.worker.onerror = e => { this.ready = false; this.why = e.message; }; this.worker.postMessage({ type: 'init' });
  }
  stop() { this.worker?.terminate(); this.worker = null; this.ready = this.busy = false; }
  // la place de l'oreille le long de chaque branche, de combien l'opticien l'allonge (en metres, le long de la branche), et la charniere sur la tete (hauteur, profondeur, en millimetres)
  fit(side, ear, slide, bend, line) { const a = this.arm[side], was = this.line[side]; if (!was || Math.hypot(...line.map((v, i) => v - was[i])) > 2) { this.line[side] = line; this.rows = null; } a.armEar.value = ear; a.armSlide.value = slide; a.armBend.value = bend; }
  bare() { this.arm.forEach(a => { a.armSlide.value = 0; a.armWorn.value = 0; }); }   // au studio, la branche telle qu'elle est vendue
  wear(on) { this.arm.forEach(a => { a.armWorn.value = on ? 1 : 0; }); }
  // la matiere d'une branche : la ou les cheveux ou l'oreille passent devant, l'image de la camera
  dress(material, side, z) {
    this.arm[side].armZ.value = z;
    material.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u, this.arm[side], { hairUnder: this.under[side] });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHair;varying float vArm;uniform float armZ,armSlide,armBend;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArm=-(position.z+armZ);if(vArm>.04){float s=armSlide*min(1.,(vArm-.04)/(armBend-.04));transformed.z-=s;vArm+=s;}').replace('#include <project_vertex>', '#include <project_vertex>\nvHair=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHair;varying float vArm;uniform vec2 armSoft;uniform float armEar,armWorn,hairRow[${ROWS}];uniform sampler2D hairMask,hairVideo;uniform vec2 hairAt,hairX,hairY;uniform float hairSide,hairFocal,hairAspect,hairUnder;`)
        .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>
        if(armWorn>0.){float r=clamp(vArm*100.+.5,0.,${ROWS - 1}.);int k=min(int(r),${ROWS - 2});vec2 p=vHair.xy*hairFocal/(hairFocal-vHair.z),q=vec2(p.x,-p.y)-hairAt,m=vec2(dot(q,hairX),dot(q,hairY))/hairSide+.5;
        float h=all(greaterThan(m,vec2(0.)))&&all(lessThan(m,vec2(1.)))?smoothstep(.3,.7,texture2D(hairMask,m).r)*max(hairUnder*smoothstep(.15,.55,mix(hairRow[k],hairRow[k+1],r-float(k))),smoothstep(armEar-armSoft.x,armEar-armSoft.y,vArm)):0.;
        h=max(h,smoothstep(armEar+.003,armEar+.01,vArm));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,texture2D(hairVideo,vec2(p.x/hairAspect+.5,p.y+.5)).rgb,h);}`);
    };
    material.customProgramCacheKey = () => 'branche-cheveux-6'; material.needsUpdate = true;
  }
  square({ R, t }, focal) {   // le carre, en hauteurs d'image autour du milieu, y vers le bas
    const [x, y, z] = MID, X = R[0] * x + R[1] * y + R[2] * z + t[0], Y = R[3] * x + R[4] * y + R[5] * z + t[1], D = -(R[6] * x + R[7] * y + R[8] * z + t[2]), a = Math.atan2(-R[3], R[0]);
    return { at: [X / D * focal, -Y / D * focal], x: [Math.cos(a), Math.sin(a)], y: [-Math.sin(a), Math.cos(a)], side: MM * focal / D };
  }
  // a chaque image affichee : ou est le carre, et de temps en temps un nouveau regard
  see(bitmap, pose, focal, aspect, head, worn, now) {
    const s = this.square(pose, focal), u = this.u; u.hairAt.value.set(...s.at); u.hairX.value.set(...s.x); u.hairY.value.set(...s.y); u.hairSide.value = s.side; u.hairFocal.value = focal; u.hairAspect.value = aspect;
    this.under.forEach((v, i) => { const goal = worn && this.has ? smooth(.45, .7, this.covered[i]) : 0; v.value = Math.abs(goal - v.value) < .01 ? goal : v.value + (goal - v.value) * (worn ? .15 : 1); });
    // vue de face, la branche fuit : la tete la cache bien avant l'oreille, et la fin en douceur commence plus tot ; vue de cote, juste avant l'oreille
    const l = Math.hypot(...pose.t), across = side => { const a = .2 * (side ? 1 : -1), d = [Math.sin(a), 0, -Math.cos(a)], R = pose.R, v = [0, 3, 6].map(i => R[i] * d[0] + R[i + 2] * d[2]), c = (v[0] * pose.t[0] + v[1] * pose.t[1] + v[2] * pose.t[2]) / l; return smooth(.3, .7, Math.sqrt(Math.max(0, 1 - c * c))); };
    this.arm.forEach((a, i) => { const p = across(i); a.armSoft.value.set(.045 - .027 * p, .018 - .016 * p); });
    if (!this.ready || this.busy || !worn || now - this.last < EVERY) return; this.last = now; this.busy = true;
    const H = bitmap.height, k = N / (s.side * H), cx = (s.at[0] + aspect / 2) * H, cy = (s.at[1] + .5) * H, c = this.context; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#777'; c.fillRect(0, 0, N, N);
    c.setTransform(s.x[0] * k, s.y[0] * k, s.x[1] * k, s.y[1] * k, N / 2 - (cx * s.x[0] + cy * s.x[1]) * k, N / 2 - (cx * s.y[0] + cy * s.y[1]) * k); c.drawImage(bitmap, 0, 0, aspect * H, H);
    this.rows ||= this.ears.map((list, i) => {   // la peau de la tete sous la branche, centimetre par centimetre depuis la charniere
      const e = [0, 1, 2].map(a => list.reduce((m, v) => m + head[v * 3 + a], 0) / list.length), g = i ? 1 : -1, [y0, z0] = this.line[i], out = Array.from({ length: ROWS }, () => []);
      for (let v = 0; v < head.length / 3; v++) { if (head[v * 3] * g < 45) continue; const d = z0 - head[v * 3 + 2], k = Math.floor(d / 10), y = head[v * 3 + 1] - y0 - (e[1] - y0) * d / (z0 - e[2]); if (k >= 0 && k < ROWS && y > -1 && y < 9 && head[v * 3 + 2] > e[2] - 4) out[k].push(v); }
      return out;
    });
    // ou sont les oreilles dans ce carre, et de quel cote on les voit
    const yaw = Math.atan2(pose.R[2], pose.R[8]); const spots = lists => lists.map(list => list.map(v => this.spot(pose, focal, s, head[v * 3], head[v * 3 + 1], head[v * 3 + 2])));
    this.look = { ears: spots(this.ears), rows: this.rows.map(spots), show: [1, -1].map(d => Math.min(1, Math.max(0, .3 + d * Math.sin(yaw) * 2.5))) };
    const image = this.canvas.transferToImageBitmap(); this.worker.postMessage({ type: 'look', bitmap: image, now, fresh: this.fresh }, [image]); this.fresh = false;
  }
  spot({ R, t }, focal, s, x, y, z) { const D = -(R[6] * x + R[7] * y + R[8] * z + t[2]), a = (R[0] * x + R[1] * y + R[2] * z + t[0]) / D * focal - s.at[0], b = -(R[3] * x + R[4] * y + R[5] * z + t[1]) / D * focal - s.at[1]; return [(a * s.x[0] + b * s.x[1]) / s.side + .5, (a * s.y[0] + b * s.y[1]) / s.side + .5]; }
  got({ mask, w, h, ms }) {
    this.busy = false; this.ms = ms; if (w !== this.mask.image.width || h !== this.mask.image.height) { this.mask.dispose(); this.mask.image = { data: mask, width: w, height: h }; } else this.mask.image.data = mask; this.mask.needsUpdate = true; this.has = true;
    const share = list => { let n = 0; for (const [x, y] of list) if (mask[Math.min(h - 1, Math.max(0, y * h | 0)) * w + Math.min(w - 1, Math.max(0, x * w | 0))] > 127) n++; return n / Math.max(1, list.length); };
    this.look.ears.forEach((list, i) => { const g = this.look.show[i], f = share(list), to = this.arm[i].hairRow.value; this.sure[i] = Math.min(12, this.sure[i] + g); if (this.sure[i] > .2) { const k = Math.min(1, g * Math.max(.12, 1 / (this.sure[i] + .5))); this.covered[i] += (f - this.covered[i]) * k; let last = 0; this.look.rows[i].forEach((r, q) => { last = r.length ? share(r) : last; to[q] += (last - to[q]) * k; }); } });
  }
}
