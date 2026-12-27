// La tete de la personne et la place de la monture dessus. A part du suivi, pour ne jamais le ralentir.
import { openHead, shape } from './tete.mjs?v=2712-0914';
import { openFrame, rest } from './repos.mjs?v=2712-0914';
import { openTete } from './petit.mjs?v=2712-0914';
const PD = { iris: .04, carte: .011, saisi: .0015 };                  // ce que vaut chaque mesure de l'ecart des yeux (une part de lui-meme)
let head, frame = null, port = null, P = null, views = [], c = null, iris = null, known = null, version = 0, waiting = false, scale = 1, firstDone = false;   // known : une mesure faite par la personne (carte, ordonnance)
const sized = () => known || iris;

const width = V => { let a = 1e9, b = -1e9; for (let i = 0; i < head.n; i++) if (head.bits[i] >> 6 & 1) { a = Math.min(a, V[i * 3]); b = Math.max(b, V[i * 3]); } return b - a; };   // d'une pommette a l'autre
// ou poser une carte a plat : le milieu du front, le long de la peau
function forehead(V, eyes) {
  const y0 = (eyes[0][1] + eyes[1][1]) / 2, x0 = (eyes[0][0] + eyes[1][0]) / 2, at = y => { let best = null, d = 1e9; for (let i = 0; i < head.n; i++) { const e = Math.hypot(V[i * 3] - x0, V[i * 3 + 1] - y0 - y); if (V[i * 3 + 2] > 60 && e < d) { d = e; best = i; } } return [V[best * 3], V[best * 3 + 1], V[best * 3 + 2]]; };
  const a = at(38), b = at(74), l = Math.hypot(b[1] - a[1], b[2] - a[2]), up = [0, (b[1] - a[1]) / l, (b[2] - a[2]) / l], out = [0, -up[2], up[1]]; let far = -1e9;
  for (let i = 0; i < head.n; i++) { const x = V[i * 3] - x0, y = V[i * 3 + 1] - y0 - 56, z = V[i * 3 + 2]; if (z < 40 || Math.abs(x) > 40 || Math.abs(y) > 25) continue; far = Math.max(far, y * out[1] + z * out[2]); }
  return { mid: [x0, y0 + 56, (far + .8) / out[2]], right: [1, 0, 0], up, out };
}
function build() {
  waiting = false; if (!views.length || !P) return; const t0 = performance.now(), size = sized(), pd = size ? { mm: size.mm, sd: size.mm * PD[size.how] } : null;
  c = shape(head, P, views, { c, rounds: c ? 4 : 6, pd }); const t1 = performance.now(); show(t1 - t0);
}
function show(ms) {
  const x = Float64Array.from({ length: head.ke }, (_, k) => views.reduce((s, v) => s + v.e[k], 0) / views.length), V = head.mesh(c, x), e = head.eyes(c), eyes = [e[1], e[0]], ears = head.earTops.map(k => [V[k * 3], V[k * 3 + 1], V[k * 3 + 2]]), t = performance.now(), place = rest(V, head.triangles, head.bits, eyes, ears, frame, { size: scale }); version++;
  port.postMessage({ type: 'head', version, c, x, first: !firstDone });   // x : l'expression moyenne de ce visage ; la monture se pose sur lui tel qu'il est, pas sur un visage neutre
  firstDone = true;
  self.postMessage({ type: 'head', version, V, rest: place, forehead: forehead(V, eyes), pd: Math.abs(e[0][0] - e[1][0]), width: width(V), how: sized()?.how || null, views: views.length, ms: [ms, performance.now() - t] }, [V.buffer]);
}
const later = () => { if (!waiting) { waiting = true; setTimeout(build, firstDone ? 250 : 0); } };

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      port = data.port; scale = data.size; head = openHead(await openTete(new URL('./tete.petit?v=2712-0914', import.meta.url))); frame = openFrame(data.front, data.arms, data.hinges, data.lens);
      port.onmessage = ({ data: d }) => {
        if (d.type === 'reset') { views = []; c = null; iris = known = null; firstDone = false; }
        else if (d.type === 'view') { views.push({ uv: d.uv, sd: d.sd, R: d.R, t: d.t, w: d.w }); if (views.length > 1 || sized()) later(); else { const v = views; setTimeout(() => { if (v === views && !firstDone) build(); }, 1000); } }   // une personne immobile, tournee : une premiere tete quand meme
        else if (d.type === 'iris') { const same = known || iris && Math.abs(iris.mm / d.mm - 1) < .004; iris = { mm: d.mm, how: 'iris' }; if (!same) later(); }
        else if (d.type === 'card') { const e = head.eyes(c); known = { mm: Math.abs(e[0][0] - e[1][0]) * d.ratio, how: 'carte' }; self.postMessage({ type: 'measured' }); later(); }
      };
      const V = head.base, tops = [-1, 1].map(s => { const L = []; let y = -1e9; for (let i = 0; i < head.n; i++) if (head.bits[i] >> 1 & 3 && V[i * 3] * s > 0) { L.push(i); y = Math.max(y, V[i * 3 + 1]); } return L.filter(i => V[i * 3 + 1] > y - 28); });   // le haut de chaque oreille, celle de gauche dans l'image d'abord
      self.postMessage({ type: 'ready', triangles: head.triangles, n: head.n, earTops: tops, bits: head.bits });
    } else if (data.type === 'points') P = head.points(data.ids, data.mediapipe ? head.mpVertex : head.vertexOf);
    else if (data.type === 'pd') { known = data.mm ? { mm: data.mm, how: 'saisi' } : null; later(); }
  } catch (e) { self.postMessage({ type: 'error', message: e.message, stack: e.stack }); }
};
