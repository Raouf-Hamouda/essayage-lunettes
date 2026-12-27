// Le suivi. Dans chaque image : ou est la tete, en millimetres devant la camera. Le lecteur (moteur.mjs) trouve les points de la tete, tete.mjs en tire sa place.
// MediaPipe ne sert plus qu'a trouver le visage au depart, a mesurer l'iris, a suivre les mains, et a remplacer le lecteur sur les appareils sans WebGPU.
import { FaceLandmarker, HandLandmarker, FilesetResolver } from '../vendor/mediapipe/vision_bundle.mjs?v=2712-0914';
import { openHead, shaped, start, pose, turn, around, IRIS, IRIS_AHEAD } from './tete.mjs?v=2712-0914';
import { unpack, openReader } from './moteur.mjs?v=2712-0914';
import { openSmall, openTete, unzip } from './petit.mjs?v=2712-0914';
import { findCard, CARD } from './carte.mjs?v=2712-0914';

let vision, finder = null, handTracker = null, handLoading = null, loaderId = 0, backend = 'GPU', handFrame = 0, lastHands = null;
let head, reader = null, framing = null, pts = null, P = null, X = null, use = null, box = null, mp = null, toBuilder = null, focalHeights = 1.3;
let last = null, fails = 0, card = null, epoch = -1;                // last : la derniere place de la tete
let from = null, to = null, turnAt = 0;                              // d'une tete a la suivante, en douceur
const EASE = 500, MUL = 1.5, SYS = .8, UNKNOWN = 3, VIEW = .3;                    // ms ; ce que valent les doutes du lecteur ; mm ; poids d'une image dans la forme
// le bon visage. Sa tete est connue a partir de KNOWN images. Au-dessous de HERS c'est elle, tout de suite (1 autre sur 100) ; sinon le milieu de plusieurs images decide, a LIKE ; au-dessus de STRANGE, une image parle contre elle
const KNOWN = 3, HERS = .6, LIKE = .8, STRANGE = 1, MOVED = 45, GONE = 1500; let average = null, face = [], checks = 0;   // MOVED : mm ; GONE : ms sans la voir avant de laisser la place a une autre
const nobody = () => ({ place: null, at: -1e9, bad: 0, votes: [] }); let who = nobody();
const small = new OffscreenCanvas(480, 360), smallContext = small.getContext('2d', { alpha: false });
const taskVision = () => ({ ...vision, wasmLoaderPath: vision.wasmLoaderPath + '?instance=' + ++loaderId });   // chaque outil MediaPipe veut son propre chargeur
const bytes = async u => { const r = await fetch(new URL(u, import.meta.url)); if (!r.ok) throw new Error('fichier absent : ' + u); return r.arrayBuffer(); };

async function init(data) {
  const reading = data.reader === 'none' ? Promise.reject(new Error('lecteur coupe')) : unzip(new URL('../vendor/lecteur/' + (data.reader || 'lunettes.lect?v=2712-0914'), import.meta.url)).then(unpack).then(async r => ({ plan: r.plan, reader: await openReader(r.plan, r.weights) }));
  reading.catch(() => {});
  const small4 = openSmall(new URL('../vendor/face_landmarker.petit?v=2712-0914', import.meta.url).href); small4.catch(() => {});
  head = openHead(await openTete(new URL('./tete.petit?v=2712-0914', import.meta.url)));
  vision = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href, true);
  const o = { baseOptions: { modelAssetBuffer: await small4, delegate: data.backend === 'CPU' ? 'CPU' : 'GPU' }, canvas: new OffscreenCanvas(640, 480), runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: .6, minFacePresenceConfidence: .6, minTrackingConfidence: .6 };
  backend = o.baseOptions.delegate;
  try { finder = await FaceLandmarker.createFromOptions(taskVision(), o); } catch { o.baseOptions.delegate = backend = 'CPU'; finder = await FaceLandmarker.createFromOptions(taskVision(), o); }
  mp = group([...head.mpVertex.keys()].map(i => [i, i]), head.mpVertex);
  let why = '';
  try {
    const r = await reading, ids = r.plan.ids || Array.from({ length: r.plan.numLandmarks }, (_, i) => i), bit = (i, k) => head.bits[head.vertexOf.get(i)] >> k & 1;
    reader = r.reader; framing = r.plan.framing || null;
    // le nez, les oreilles, les tempes en entier ; du front, des yeux et des pommettes, un point sur deux quand ils sont nombreux
    let k = ids.map((i, k) => [k, i]).filter(([, i]) => i < 663 && head.vertexOf.has(i) && [0, 1, 2, 3, 4, 5, 6].some(b => bit(i, b)));
    if (k.length > 300) k = k.filter(([, i], n) => [0, 1, 2, 4].some(b => bit(i, b)) || n % 2 === 0);
    pts = group(k, head.vertexOf); box = [...head.vertexOf.keys()].filter(i => i < 663).map(i => head.vertexOf.get(i));
  } catch (e) { why = e.message; pts = mp; }
  wear(new Float64Array(head.ki)); average = X; face = pts.map.map((m, k) => k).filter(k => { const b = head.bits[(reader ? head.vertexOf : head.mpVertex).get(pts.map[k][1])]; return pts.use[k] && !(b & 6); });
  self.postMessage({ type: 'ready', reader: !!reader, why, ids: pts.map.map(m => m[1]), mediapipe: !reader });
}
// des points a suivre : [numero dans ce qui est lu, numero du point], et ce que la forme de la tete leur fait
function group(map, vertex) { const Q = head.points(map.map(m => m[1]), vertex); return { map, Q, use: Q.stiff }; }
function wear(c) { from = to = { c, x: new Float64Array(head.ke), version: 0 }; dress(to); }
let worn = null;
function dress(h) { worn = h; P = pts.Q; X = shaped(P, head.ki, h.c, h.x); use = pts.use; if (mp !== pts) mp.X = shaped(mp.Q, head.ki, h.c, h.x); else mp.X = X; }
// la tete change quand elle est mieux connue : on glisse de l'ancienne a la nouvelle
function ease(now) {
  if (to === from) return 1; const u = Math.min(1, Math.max(0, (now - turnAt) / EASE)), s = u * u * (3 - 2 * u); const glide = (a, b) => a.map((v, k) => v + (b[k] - v) * s); dress({ c: glide(from.c, to.c), x: glide(from.x, to.x) }); if (u >= 1) from = to; return s;
}

// ---------- lire une image ----------
const canvas = new OffscreenCanvas(448, 448); let context = null;
function crop(p, F, W, H) {   // le carre a regarder : la tete, remise droite
  const { R, t } = p, th = Math.atan2(-R[3], R[0]), ex = [Math.cos(th), Math.sin(th)], ey = [-ex[1], ex[0]], at = (x, y, z) => { const a = turn(R, x, y, z), d = -(a[2] + t[2]); return [(a[0] + t[0]) / d * F + W / 2, -(a[1] + t[1]) / d * F + H / 2, d]; };
  if (framing) { const m = at(...framing.mid); return { c: m, side: framing.mm * F / m[2], ex, ey }; }
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const v of box) { const [x, y] = at(head.base[v * 3], head.base[v * 3 + 1], head.base[v * 3 + 2]), a = x * ex[0] + y * ex[1], b = x * ey[0] + y * ey[1]; u0 = Math.min(u0, a); u1 = Math.max(u1, a); v0 = Math.min(v0, b); v1 = Math.max(v1, b); }
  const a = (u0 + u1) / 2, b = (v0 + v1) / 2; return { c: [a * ex[0] + b * ey[0], a * ex[1] + b * ey[1]], side: Math.max(u1 - u0, v1 - v0) * 1.2, ex, ey };
}
async function read(bitmap, p, F) {
  const W = bitmap.width, H = bitmap.height, N = reader.size, { c, side, ex, ey } = crop(p, F, W, H), k = N / side;
  if (canvas.width !== N || !context) { canvas.width = canvas.height = N; context = canvas.getContext('2d', { alpha: false }); context.imageSmoothingQuality = 'medium'; }
  context.setTransform(1, 0, 0, 1, 0, 0); context.fillStyle = '#777'; context.fillRect(0, 0, N, N);
  context.setTransform(ex[0] * k, ey[0] * k, ex[1] * k, ey[1] * k, N / 2 - (c[0] * ex[0] + c[1] * ex[1]) * k, N / 2 - (c[0] * ey[0] + c[1] * ey[1]) * k); context.drawImage(bitmap, 0, 0);
  const { P: q, V } = await reader.read(canvas), n = pts.map.length, uv = new Float64Array(n * 2), px = new Float64Array(n), h = side / 2;
  for (let i = 0; i < n; i++) { const j = pts.map[i][0], a = q[j * 2] * h, b = q[j * 2 + 1] * h; uv[i * 2] = (c[0] + a * ex[0] + b * ey[0] - W / 2) / F; uv[i * 2 + 1] = -(c[1] + a * ex[1] + b * ey[1] - H / 2) / F; px[i] = V[j] * h; }
  return { uv, px };
}
const D0 = p => -(turn(p.R, 0, 300, 99)[2] + p.t[2]), median = a => { const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };
function place(q, F, from, rounds) {   // des points lus a la place de la tete
  const D = D0(from), sdOf = mm => q.px.map(s => Math.hypot(MUL * s, mm * F / D) / F), sd = sdOf(SYS);   // tant que la tete n'est pas connue, elle peut etre a quelques mm de la tete moyenne : etre strict refuserait des gens
  const r = pose(X, q.uv, to.version ? sd : sdOf(UNKNOWN), from, { rounds, use }), d = D0(r); r.sd = sd; r.uv = q.uv; r.doubt = median(q.px) * d / F; r.D = d;
  r.ok = r.good > .6 && r.doubt < 6 && d > 120 && d < 3000 && r.R[8] > .15; return r;
}
// ---------- le bon visage ----------
const centre = p => { const a = turn(p.R, 0, 300, 90); return [a[0] + p.t[0], a[1] + p.t[1], a[2] + p.t[2]]; }, apart = (p, q) => { const a = centre(p), b = centre(q); return Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) / 2); };   // mm ; la profondeur, moins sure, compte moitie
function find(bitmap, stamp, F, near) {   // MediaPipe : les visages de l'image et leur place ; d'abord celui que l'on suivait, sinon le plus pres de la camera et du milieu
  const W = bitmap.width, H = bitmap.height, n = mp.map.length, L = [];
  for (const lm of finder.detectForVideo(bitmap, stamp).faceLandmarks) {
    const uv = new Float64Array(n * 2), px = new Float64Array(n); for (let i = 0; i < n; i++) { const p = lm[mp.map[i][1]]; uv[i * 2] = (p.x - .5) * W / F; uv[i * 2 + 1] = -(p.y - .5) * H / F; }
    const w = new Float64Array(n).fill(1), s = start(mp.X, uv, w), sd = new Float64Array(n).fill(2 / D0(s)), r = pose(mp.X, uv, sd, s, { rounds: 12 }); r.D = D0(r); if (!(r.D > 120 && r.D < 3000)) continue;
    px.fill(1.3 * F / r.D); r.lm = lm; r.H = H; r.read = { uv, px }; const c = centre(r); r.rank = near ? apart(r, near) : r.D * (1 + .6 * Math.hypot(c[0], c[1]) / -c[2] * F / (W / 2)); L.push(r);
  }
  return L.sort((a, b) => a.rank - b.rank);
}
// est-ce bien elle ? ce que sa tete laisse d'ecart avec les points lus, compare a une tete moyenne. Une image : la sienne .44, une autre 1.13 (examen de 48 personnes ; 98 % des autres reconnues sur plusieurs images)
function left(Y, uv, r) { let s = 0; for (const i of face) { const m = turn(r.R, Y[i * 3], Y[i * 3 + 1], Y[i * 3 + 2]), d = -(m[2] + r.t[2]), x = ((m[0] + r.t[0]) / d - uv[i * 2]) * d, y = ((m[1] + r.t[1]) / d - uv[i * 2 + 1]) * d; s += Math.min(16, x * x + y * y); } return s; }
const unlike = p => Math.sqrt(left(X, p.uv, p) / left(average, p.uv, pose(average, p.uv, p.sd, p, { rounds: 6, use })));

// ---------- lisser : ferme a l'arret, direct des que la tete bouge vraiment ----------
const PIVOT = [0, 300, 90], CALM = { turn: .008, side: .0009, far: .006, hz: 1.6 };
function logR(R, S) {   // le petit tour qui mene de S a R
  const m = (i, j) => R[i * 3] * S[j * 3] + R[i * 3 + 1] * S[j * 3 + 1] + R[i * 3 + 2] * S[j * 3 + 2], x = (m(2, 1) - m(1, 2)) / 2, y = (m(0, 2) - m(2, 0)) / 2, z = (m(1, 0) - m(0, 1)) / 2, s = Math.hypot(x, y, z), c = (m(0, 0) + m(1, 1) + m(2, 2) - 1) / 2, a = Math.atan2(s, c), k = s > 1e-9 ? a / s : 1; return [x * k, y * k, z * k];
}
const smooth = {
  at: 0, R: null, q: null, reset() { this.R = null; },
  gain(e, n, dt) { const g = 1 - Math.exp(-2 * Math.PI * CALM.hz * dt), u = Math.min(1, Math.max(0, (e / n - 1) / 2.5)); return g + (1 - g) * u * u * (3 - 2 * u); },
  update(p, now) {
    const a = turn(p.R, ...PIVOT), C = [a[0] + p.t[0], a[1] + p.t[1], a[2] + p.t[2]], q = [-C[0] / C[2], -C[1] / C[2], Math.log(-C[2])], dt = (now - this.at) / 1000; this.at = now;
    if (!this.R || dt > .4 || dt <= 0) { this.R = p.R.slice(); this.q = q; }
    else { const w = logR(p.R, this.R), g = this.gain(Math.hypot(...w), CALM.turn, dt); this.R = around(this.R, w.map(v => v * g)); const s = this.gain(Math.hypot(q[0] - this.q[0], q[1] - this.q[1]), CALM.side, dt), f = this.gain(Math.abs(q[2] - this.q[2]), CALM.far, dt); this.q = [this.q[0] + (q[0] - this.q[0]) * s, this.q[1] + (q[1] - this.q[1]) * s, this.q[2] + (q[2] - this.q[2]) * f]; }
    const D = Math.exp(this.q[2]), o = turn(this.R, ...PIVOT); return { R: this.R.slice(), t: [this.q[0] * D - o[0], this.q[1] * D - o[1], -D - o[2]] };
  },
};

// ---------- ce qui sert a connaitre la tete : des images sous plusieurs angles, l'ecart des yeux compare a l'iris ----------
const seen = new Map(), spread = []; let lastView = 0, lastRaw = null, sides = [0, 0], sent = 0;
function forget() { seen.clear(); spread.length = 0; lastView = 0; lastRaw = null; sides = [0, 0]; sent = 0; smooth.reset(); last = null; who = nobody(); card = null; lastHands = null; wear(new Float64Array(head.ki)); toBuilder?.postMessage({ type: 'reset' }); }
function teach(p, found, now, F, W) {
  const yaw = Math.atan2(p.R[2], p.R[8]) * 180 / Math.PI, pit = Math.asin(Math.max(-1, Math.min(1, p.R[5]))) * 180 / Math.PI, dt = lastRaw ? (now - lastRaw.now) / 1000 : 1, speed = lastRaw ? Math.hypot(...logR(p.R, lastRaw.R)) * 180 / Math.PI / dt : 0; lastRaw = { R: p.R, now };
  if (found && Math.abs(yaw) < 12 && Math.abs(pit) < 16 && spread.length < 60) {   // l'iris mesure 11,7 mm chez presque tout le monde
    const L = found.lm, d = (a, b) => Math.hypot((L[a].x - L[b].x) * W, (L[a].y - L[b].y) * found.H), iris = (d(469, 471) + d(474, 476)) / 2, eyes = d(468, 473) / Math.hypot(p.R[0], p.R[3]);
    if (iris > 3) { spread.push(IRIS * p.D / (p.D - IRIS_AHEAD) * eyes / iris); if (spread.length % 6 === 0) toBuilder?.postMessage({ type: 'iris', mm: median(spread), n: spread.length }); }
  }
  if (speed > 45 || p.good < .75 || Math.abs(yaw) > 42 || Math.abs(pit) > 28 || now - lastView < 120 || card) return { yaw, pit };
  const k = Math.round(yaw / 9) + ',' + Math.round(pit / 10), n = seen.get(k) || 0; if (n >= (k === '0,0' ? 3 : 1) || sent >= 20) return { yaw, pit };
  seen.set(k, n + 1); sent++; lastView = now; if (yaw > 14) sides[1] = 1; if (yaw < -14) sides[0] = 1;
  toBuilder?.postMessage({ type: 'view', uv: p.uv, sd: p.sd, R: p.R, t: p.t, w: VIEW }); return { yaw, pit };
}

// ---------- la carte sur le front ----------
const cardCanvas = new OffscreenCanvas(64, 64); let cardContext = null;
function lookForCard(bitmap, p, F) {   // son cadre dessine sur le front dit ou la chercher ; elle, ou elle est vraiment
  const W = bitmap.width, H = bitmap.height, { mid, right, up } = card.spot, at = (a, b) => { const q = turn(p.R, mid[0] + right[0] * a + up[0] * b, mid[1] + right[1] * a + up[1] * b, mid[2] + right[2] * a + up[2] * b), d = -(q[2] + p.t[2]); return [(q[0] + p.t[0]) / d * F + W / 2, -(q[1] + p.t[1]) / d * F + H / 2, d]; }, a = CARD[0] * 500, b = CARD[1] * 500, G = [at(-a, b), at(a, b), at(a, -b), at(-a, -b)];
  const x0 = Math.floor(Math.min(...G.map(g => g[0])) - 40), y0 = Math.floor(Math.min(...G.map(g => g[1])) - 40), w = Math.ceil(Math.max(...G.map(g => g[0])) + 40) - x0, h = Math.ceil(Math.max(...G.map(g => g[1])) + 40) - y0; if (w < 60 || w > 2400 || h > 2400) return;
  if (cardCanvas.width !== w || cardCanvas.height !== h || !cardContext) { cardCanvas.width = w; cardCanvas.height = h; cardContext = cardCanvas.getContext('2d', { willReadFrequently: true, alpha: false }); } cardContext.drawImage(bitmap, -x0, -y0);
  const f = findCard({ d: cardContext.getImageData(0, 0, w, h).data, w, h }, G.map(g => [g[0] - x0, g[1] - y0]), { f: F, cx: W / 2 - x0, cy: H / 2 - y0 }); card.tries++; card.found = !!f;
  if (f) { card.list.push(f.t[2] * 1000 / at(0, 0)[2]); if (card.list.length > 40) card.list.shift(); const m = median(card.list), near = card.list.filter(v => Math.abs(v / m - 1) < .015); card.near = near.length; if (near.length >= 12 && near.length > card.list.length * .6) { toBuilder?.postMessage({ type: 'card', ratio: median(near) }); card = null; return { done: true }; } }
  return { found: card.found, n: card.near };
}

// ---------- les mains ----------
async function enableHands() {
  if (handTracker) return; if (handLoading) return handLoading;
  handLoading = (async () => { const o = { baseOptions: { modelAssetBuffer: await openSmall(new URL('../vendor/hand_landmarker.petit?v=2712-0914', import.meta.url).href), delegate: backend }, canvas: new OffscreenCanvas(480, 360), runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6 }; try { handTracker = await HandLandmarker.createFromOptions(taskVision(), o); } catch { o.baseOptions.delegate = 'CPU'; handTracker = await HandLandmarker.createFromOptions(taskVision(), o); } })();
  try { await handLoading; } finally { handLoading = null; }
}
function hands(bitmap, data) {
  if (!data.hands || !handTracker) return [[], [], []];
  if (data.handsEvery || ++handFrame % 3 === 0) { const w = 480, h = Math.round(480 * bitmap.height / bitmap.width); if (small.width !== w || small.height !== h) { small.width = w; small.height = h; } smallContext.drawImage(bitmap, 0, 0, w, h); const r = handTracker.detectForVideo(small, data.timestamp); lastHands = [r.landmarks, r.worldLandmarks, (r.handedness || []).map(x => x[0]?.categoryName || null)]; }
  return lastHands || [[], [], []];
}

async function frame(data) {
  const { bitmap, timestamp } = data, t0 = performance.now(), W = bitmap.width, H = bitmap.height, F = data.focal * H; if (data.epoch !== epoch) { epoch = data.epoch; forget(); }
  const mix = ease(timestamp), version = to.version, learn = spread.length < 60 && sent < 20 && !card, sure = !!reader && version > 0 && sent >= KNOWN; let list = null, found = null, p = null;   // sure : sa tete est assez connue pour la reconnaitre
  const search = () => list ||= find(bitmap, timestamp, F, last || (timestamp - who.at < 3000 ? who.place : null)), look2 = async (g, fresh) => { let q = place(await read(bitmap, g, F), F, g, fresh ? 12 : 6); if (fresh && q.ok) q = place(await read(bitmap, q, F), F, q, 6); return q.ok ? q : null; };
  if (!last || !reader || learn) found = search()[0] || null;
  const t1 = performance.now();
  if (!reader) { p = found && place(found.read, F, last || found, 8); if (p && !p.ok) p = null; }
  else {
    if (last) p = await look2(last, false);
    if (p && sure && (who.bad || ++checks % 3 === 0)) {   // toujours elle ? quelqu'un passe devant : on ne le suit pas
      const v = unlike(p); if (v > STRANGE) who.bad++; else { who.bad = 0; if (v < LIKE) { who.place = { R: p.R, t: p.t }; who.at = timestamp; } }
      if (who.bad >= 4 && who.place && apart(p, who.place) > MOVED) { p = null; last = null; who.bad = 0; smooth.reset(); }
    }
    if (!p) {
      const L = search(); let vote = null;
      for (const g of L) { const q = await look2(g, true); if (!q) continue; if (!sure) { p = q; break; } const v = unlike(q); if (v < HERS) { p = q; break; } vote ||= { v, q }; }
      if (!p && vote) { who.votes.push(vote.v); if (who.votes.length > 9) who.votes.shift(); if (who.votes.length >= 5) { if (median(who.votes) < LIKE) p = vote.q; else if (who.votes.length === 9 && timestamp - who.at > GONE) { who = nobody(); self.postMessage({ type: 'someoneElse' }); } } }   // elle est partie, une autre personne est la : tout recommence pour elle
      if (p && sure) { who.place = { R: p.R, t: p.t }; who.at = timestamp; who.bad = 0; who.votes = []; }
    }
    if (!found && list) found = list[0] || null;
  }
  const t2 = performance.now(); let look = null, on = null;
  if (p) { fails = 0; last = { R: p.R, t: p.t }; const same = list?.find(g => apart(g, p) < 60) || null; look = teach(p, same, timestamp, F, W); if (card) on = lookForCard(bitmap, p, F); } else if (++fails > 1) { last = null; smooth.reset(); }
  const s = p ? data.still ? { R: p.R, t: p.t } : smooth.update(p, timestamp) : null, h = hands(bitmap, data);
  self.postMessage({ type: 'result', timestamp, epoch, bitmap, pose: s, raw: data.log && p ? { R: p.R, t: p.t } : null, version, mix, look, sides, views: sent, card: on, hands: h[0], worldHands: h[1], handLabels: h[2], good: p?.good, doubt: p?.doubt, ms: [t1 - t0, t2 - t1, performance.now() - t2] }, [bitmap]);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') { toBuilder = data.port; toBuilder.onmessage = ({ data: d }) => { if (d.type === 'head') { ease(lastTime); from = { c: worn.c, x: worn.x, version: 0 }; to = { c: Float64Array.from(d.c), x: Float64Array.from(d.x), version: d.version }; turnAt = d.first ? -1e9 : lastTime; if (d.first) ease(1e15); } }; await init(data); }
    else if (data.type === 'frame') { lastTime = data.timestamp; await frame(data); }
    else if (data.type === 'card') { card = data.spot ? { spot: data.spot, list: [], tries: 0, near: 0, found: false } : null; }
    else if (data.type === 'enableHands') { try { await enableHands(); self.postMessage({ type: 'handsReady' }); } catch (e) { self.postMessage({ type: 'handsError', message: e.message }); } }
  } catch (e) { self.postMessage({ type: 'error', message: e.message, stack: e.stack }); }
};
let lastTime = 0;
