// Ou la monture se pose sur cette tete. Elle recule jusqu'a toucher le nez (les plaquettes s'enfoncent d'un rien dans la peau), son poids la fait descendre un peu,
// ses branches passent au large des tempes et se posent sur le haut des oreilles. Millimetres ; repere de la tete (tete.mjs) et repere de la monture (le fichier 3D).
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SKIN = .8, PULL = .3;                         // ce dont la peau du nez cede ; poids de la monture compare a ce qui la tire en arriere
const BEHIND = 3, FREE = 40, PRESS = .5;                      // la courbe commence 3 mm apres le haut de l'oreille ; les 40 premiers millimetres de la branche ne changent pas
const TILT = [-2.7, 6.3].map(d => d * Math.PI / 180);   // inclinaison que l'on accepte de la face ; au-dela, c'est la branche qui est ajustee, comme chez l'opticien

// front : points de la face ; arms : points des deux branches (x negatif d'abord) ; hinges : les deux charnieres ; lens : milieu des verres
export function openFrame(front, arms, hinges, lens) {
  const cell = new Map();                           // de la face, on garde le point le plus en arriere de chaque petit carre : c'est lui qui peut toucher
  for (let i = 0; i < front.length; i += 3) { const k = Math.round(front[i] * 1.25) * 4096 + Math.round(front[i + 1] * 1.25), o = cell.get(k); if (o === undefined || front[i + 2] < front[o + 2]) cell.set(k, i); }
  const back = new Float32Array(cell.size * 3); let n = 0; for (const i of cell.values()) { for (let a = 0; a < 3; a++) back[n + a] = front[i + a] - lens[a]; n += 3; }
  // chaque branche, tranche par tranche de 2 mm en partant de la charniere : son dessous, son cote interieur
  const table = arms.map((A, s) => { const T = []; for (let d = 0; d < 140; d += 2) { let low = 1e9, high = -1e9, inn = 1e9, out = 0; for (let i = 0; i < A.length; i += 3) if (Math.abs(hinges[s][2] - A[i + 2] - d) < 1.6) { low = Math.min(low, A[i + 1]); high = Math.max(high, A[i + 1]); inn = Math.min(inn, Math.abs(A[i])); out = Math.max(out, Math.abs(A[i])); } T.push(low < 1e8 ? { d, low: low - hinges[s][1], high: high - hinges[s][1], inn, out } : null); } return T; });
  const flat = table.map(T => { const f = T.find(v => v && v.d >= 30); return f.low; });
  let bend = 0; for (const v of table[0]) if (v && Math.abs(v.low - flat[0]) < 1.2) bend = v.d;   // jusqu'ou la branche est droite
  return { back, table, flat, bend, hinge: hinges.map(h => h.map((v, a) => v - lens[a])), lens };
}

// carte du visage : pour chaque petit carre vu de face, le point de peau le plus en avant ; et des cotes : la largeur de la tete a chaque hauteur et profondeur
const X0 = -74, Y0 = -48, STEP = .75, NX = 198, NY = 118;
function faceMap(V, tri, bits, eyeY) {
  const M = new Float32Array(NX * NY).fill(-1e3);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3; if (V[a + 2] < 25 && V[b + 2] < 25) continue;
    const ax = (V[a] - X0) / STEP, ay = (V[a + 1] - eyeY - Y0) / STEP, bx = (V[b] - X0) / STEP, by = (V[b + 1] - eyeY - Y0) / STEP, cx = (V[c] - X0) / STEP, cy = (V[c + 1] - eyeY - Y0) / STEP;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(NX - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(NY - 1, Math.floor(Math.max(ay, by, cy))), D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(D) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / D, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / D; if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue; const z = V[a + 2] + u * (V[b + 2] - V[a + 2]) + v * (V[c + 2] - V[a + 2]), k = y * NX + x; if (z > M[k]) M[k] = z; }
  }
  return M;
}
const SY = 1.5, SZ = 2, NSY = 44, NSZ = 70;         // cotes : hauteur de -36 a +30 mm autour des yeux, profondeur de -20 a +120
function sideMaps(V, tri, bits, eyeY) {
  const M = [-1, 1].map(() => new Float32Array(NSY * NSZ));
  for (let t = 0; t < tri.length; t += 3) {
    const i = tri[t], j = tri[t + 1], k = tri[t + 2]; if ((bits[i] | bits[j] | bits[k]) & 6) continue;   // sans les oreilles
    const a = i * 3, b = j * 3, c = k * 3, s = V[a] + V[b] + V[c] < 0 ? 0 : 1, g = s ? 1 : -1;
    const ay = (V[a + 1] - eyeY + 36) / SY, az = (V[a + 2] + 20) / SZ, by = (V[b + 1] - eyeY + 36) / SY, bz = (V[b + 2] + 20) / SZ, cy = (V[c + 1] - eyeY + 36) / SY, cz = (V[c + 2] + 20) / SZ, D = (by - ay) * (cz - az) - (cy - ay) * (bz - az); if (Math.abs(D) < 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(NSY - 1, Math.floor(Math.max(ay, by, cy))); y++) for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= Math.min(NSZ - 1, Math.floor(Math.max(az, bz, cz))); z++) { const u = ((y - ay) * (cz - az) - (cy - ay) * (z - az)) / D, v = ((by - ay) * (z - az) - (y - ay) * (bz - az)) / D; if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue; const x = g * (V[a] + u * (V[b] - V[a]) + v * (V[c] - V[a])), q = y * NSZ + z; if (x > M[s][q]) M[s][q] = x; }
  }
  return M;
}
const wide = (M, y, z) => { const a = clamp((y + 36) / SY, 0, NSY - 1.001), b = clamp((z + 20) / SZ, 0, NSZ - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = i * NSZ + j; return (M[k] * (1 - v) + M[k + 1] * v) * (1 - u) + (M[k + NSZ] * (1 - v) + M[k + NSZ + 1] * v) * u; };

// l'opticien courbe la branche juste derriere l'oreille : sa partie droite est allongee ou raccourcie d'autant (slide), le crochet suit. d : distance a la charniere
export const bent = (d, slide, bend) => d < FREE ? d : d < bend ? d + slide * (d - FREE) / (bend - FREE) : d + slide;

// ears : les deux points ou l'oreille quitte la tete, en haut (x negatif d'abord) ; eyes : les deux centres des yeux
export function rest(V, tri, bits, eyes, ears, frame, { size = 1 } = {}) {
  const eyeY = (eyes[0][1] + eyes[1][1]) / 2, mid = (eyes[0][0] + eyes[1][0]) / 2, F = faceMap(V, tri, bits, eyeY), S = sideMaps(V, tri, bits, eyeY), B = frame.back, n = B.length;
  // le milieu du nez : la monture se centre dessus
  let nx = 0, nw = 0; for (let i = 0; i < V.length / 3; i++) if (bits[i] & 1 && V[i * 3 + 1] > eyeY - 14 && V[i * 3 + 1] < eyeY + 2) { nx += V[i * 3]; nw++; } const cx = nw ? nx / nw * .7 + mid * .3 : mid;
  const touch = (cy, a) => {   // a cette hauteur et cette inclinaison : la profondeur ou elle touche
    const c = Math.cos(a), s = Math.sin(a); let z = -1e9, at = -1;
    for (let i = 0; i < n; i += 3) { const x = B[i] * size + cx, y = (B[i + 1] * c - B[i + 2] * s) * size + cy, u = (x - X0) / STEP, v = (y - Y0) / STEP; if (u < 0 || v < 0 || u >= NX - 1 || v >= NY - 1) continue; const j = Math.floor(u), k = Math.floor(v), p = u - j, q = v - k, o = k * NX + j, h = (F[o] * (1 - p) + F[o + 1] * p) * (1 - q) + (F[o + NX] * (1 - p) + F[o + NX + 1] * p) * q; if (h < -500) continue; const soft = Math.abs(x - cx) < 20 ? SKIN : 0, d = h - soft - (B[i + 1] * s + B[i + 2] * c) * size; if (d > z) { z = d; at = i; } }
    return [z, at];
  };
  // inclinaison pour que le dessous d'une branche (rigide) passe par le haut de l'oreille
  const lean = (cy, cz, e, s) => { const h = frame.hinge[s], b = (h[1] + frame.flat[s]) * size, dy = e[1] - eyeY - cy, dz = e[2] - cz, L = Math.hypot(dy, dz); return Math.atan2(dy, -dz) - Math.asin(clamp(b / L, -.9, .9)); };   // positif : l'arriere monte
  let best = null;
  for (let cy = -16; cy <= 8; cy += .5) {
    let a = 0, z = 0, at = 0, L = [0, 0]; for (let k = 0; k < 3; k++) { [z, at] = touch(cy, a); L = ears.map((e, s) => lean(cy, z, e, s)); a = clamp((L[0] + L[1]) / 2, ...TILT); } [z, at] = touch(cy, a);
    const E = z + PULL * cy; if (!best || E < best.E) best = { E, cy, cz: z, a, L, at };
  }
  // chaque branche : montee ou descente jusqu'a son oreille, ouverture pour passer au large de la tempe
  const { cy, cz, a, L } = best, c = Math.cos(a), sn = Math.sin(a), pitch = L.map(v => clamp(v - a, -.2, .2)), yaw = [0, 0], gap = [0, 0], toEar = [0, 1].map(s => frame.hinge[s][2] * size + cz - ears[s][2]), slide = toEar.map(v => clamp(v / size + BEHIND - frame.bend, -28, 28));
  for (let s = 0; s < 2; s++) {
    const g = s ? 1 : -1, h = frame.hinge[s], T = frame.table[s], p = a + pitch[s], hy = (h[1] * c - h[2] * sn) * size + cy, hz = (h[1] * sn + h[2] * c) * size + cz, len = ears[s][2]; let need = -1, near = 1e9;
    for (const v of T) { if (!v || v.d < 6) continue; const d = bent(v.d, slide[s], frame.bend), z = hz - d * size * Math.cos(p); if (z < len - 6 || v.d > frame.bend) break; const y = hy - d * size * Math.sin(p) * -1 + (v.low + v.high) / 2 * size, w = wide(S[s], y, z) + .6 - g * cx, r = v.inn * size; if (w < 20) continue; need = Math.max(need, (w - r) / (d * size)); near = Math.min(near, r - w); }
    // au-dessus de l'oreille, la branche longe la tete : son cote interieur appuie d'un rien contre la peau, il n'y entre pas
    const at = toEar[s] / size, I = T.filter(v => v && v.d >= 6).map(v => [bent(v.d, slide[s], frame.bend), v.inn]), k = I.findIndex(v => v[0] >= at); if (k > 0) { const [p0, q0] = I[k - 1], [p1, q1] = I[k], r = (q0 + (q1 - q0) * (at - p0) / (p1 - p0)) * size, w = g * (ears[s][0] - cx) - PRESS; need = Math.max(need, (w - r) / toEar[s]); near = Math.min(near, r - w); }
    yaw[s] = Math.asin(clamp(need, 0, .45)); gap[s] = near;
  }
  const eyeZ = (eyes[0][2] + eyes[1][2]) / 2, out = { x: cx, y: cy + eyeY, z: cz, tilt: a, pitch, yaw, gap, pupil: -cy, lensToEye: cz - (eyeZ + 13.6), touches: best.at >= 0 ? [B[best.at], B[best.at + 1]] : null, straight: frame.bend - (frame.hinge[0][2] + cz - (ears[0][2] + ears[1][2]) / 2), toEar, slide, bend: frame.bend };
  return out;
}
