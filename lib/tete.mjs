// La tete 3D de la personne. Un modele de tete (GNM Head, Google, licence Apache 2.0, reduit) est plie jusqu'a passer
// par les points lus dans plusieurs images ; ensuite, a chaque image, on cherche seulement ou cette tete se trouve.
// Millimetres. Axes de la tete et de la camera : x vers la droite de l'image, y vers le haut, z vers la camera (la camera est a l'origine, la tete est a z negatif).
const TYPES = { u2: Uint16Array, i1: Int8Array };
export const IRIS = 11.7, IRIS_AHEAD = 13.2;      // diametre de l'iris ; distance entre le centre de l'oeil et l'iris

export function openHead(buffer) {
  const size = new DataView(buffer).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))), s = {};
  for (const [name, type, offset, count] of h.parts) s[name] = new TYPES[type](buffer, 8 + size + offset, count);
  return new Head(h, s);
}

class Head {
  constructor(h, s) {
    Object.assign(this, { n: h.n, ki: h.ki, ke: h.ke, k: h.ki + h.ke, triangles: s.tri, bits: s.bits, basis: s.basis, scale: h.scale, stiff: new Set(h.stiff), earTops: h.earTops, mp: s.mp });
    this.base = new Float32Array(h.n * 3);
    for (let i = 0; i < h.n * 3; i++) this.base[i] = s.template[i] * h.step[i % 3] + h.lo[i % 3];
    this.vertexOf = new Map(); for (let i = 0; i < s.read.length; i += 2) this.vertexOf.set(s.read[i], s.read[i + 1]);
    this.mpVertex = new Map(); for (let i = 0; i < s.mp.length; i += 2) this.mpVertex.set(s.mp[i], s.mp[i + 1]);   // les points de MediaPipe, pour les appareils sans WebGPU
    this.eyes0 = h.eyes.flat(); this.eyesBasis = h.eyesBasis;
  }
  // tous les points de la tete, pour c (forme) et e (expression)
  mesh(c, e = null, out = new Float32Array(this.n * 3)) {
    out.set(this.base); const m = this.n * 3;
    for (let k = 0; k < this.k; k++) { const v = k < this.ki ? c[k] : e ? e[k - this.ki] : 0; if (!v) continue; const w = v * this.scale[k], o = k * m; for (let i = 0; i < m; i++) out[i] += w * this.basis[o + i]; }
    return out;
  }
  eyes(c) { const o = this.eyes0.slice(); for (let k = 0; k < this.ki; k++) for (let i = 0; i < 6; i++) o[i] += c[k] * this.eyesBasis[k][i]; return [o.slice(0, 3), o.slice(3)]; }
  // quelques points seulement (numeros du lecteur) : leur place moyenne et ce que chaque nombre leur fait
  points(ids, from = this.vertexOf) {
    const v = ids.map(i => from.get(i)), n = v.length, K = this.k, base = new Float64Array(n * 3), B = new Float64Array(n * 3 * K), m = this.n * 3;
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { base[i * 3 + a] = this.base[v[i] * 3 + a]; for (let k = 0; k < K; k++) B[(i * 3 + a) * K + k] = this.basis[k * m + v[i] * 3 + a] * this.scale[k]; }
    return { ids, n, K, base, B, stiff: ids.map(i => from === this.mpVertex || this.stiff.has(i)) };
  }
}
// les points choisis, pour cette personne
export function shaped(P, ki, c, e, out = new Float64Array(P.n * 3)) {
  const { K, B, base } = P;
  for (let r = 0; r < P.n * 3; r++) { let s = base[r]; const o = r * K; for (let k = 0; k < ki; k++) s += B[o + k] * c[k]; if (e) for (let k = ki; k < K; k++) s += B[o + k] * e[k - ki]; out[r] = s; }
  return out;
}

// ---------- petites mathematiques ----------
export const turn = (R, x, y, z) => [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z];
export function around(R, w) {   // exp(w) R
  const t = Math.hypot(w[0], w[1], w[2]); if (t < 1e-12) return R.slice();
  const x = w[0] / t, y = w[1] / t, z = w[2] / t, s = Math.sin(t), c = Math.cos(t), C = 1 - c, E = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C], o = new Array(9);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) o[r * 3 + k] = E[r * 3] * R[k] + E[r * 3 + 1] * R[3 + k] + E[r * 3 + 2] * R[6 + k];
  return o;
}
// A x = b, A symetrique positive (n x n, sur place) ; m seconds membres en colonnes
function solve(A, n, b, m = 1) {
  for (let j = 0; j < n; j++) { let s = A[j * n + j]; for (let k = 0; k < j; k++) s -= A[j * n + k] ** 2; const d = Math.sqrt(Math.max(s, 1e-12)); A[j * n + j] = d; for (let i = j + 1; i < n; i++) { let v = A[i * n + j]; for (let k = 0; k < j; k++) v -= A[i * n + k] * A[j * n + k]; A[i * n + j] = v / d; } }
  for (let c = 0; c < m; c++) { for (let i = 0; i < n; i++) { let v = b[i * m + c]; for (let k = 0; k < i; k++) v -= A[i * n + k] * b[k * m + c]; b[i * m + c] = v / A[i * n + i]; } for (let i = n - 1; i >= 0; i--) { let v = b[i * m + c]; for (let k = i + 1; k < n; k++) v -= A[k * n + i] * b[k * m + c]; b[i * m + c] = v / A[i * n + i]; } }
  return b;
}
// premiere place, sans rien savoir : de face, a la bonne distance
export function start(X, uv, w) {
  const n = X.length / 3; let sw = 0, mx = 0, my = 0, mz = 0, mu = 0, mv = 0;
  for (let i = 0; i < n; i++) { sw += w[i]; mx += w[i] * X[i * 3]; my += w[i] * X[i * 3 + 1]; mz += w[i] * X[i * 3 + 2]; mu += w[i] * uv[i * 2]; mv += w[i] * uv[i * 2 + 1]; }
  mx /= sw; my /= sw; mz /= sw; mu /= sw; mv /= sw; let a = 0, b = 0, q = 0, p = 0;   // rotation dans l'image et taille
  for (let i = 0; i < n; i++) { const x = X[i * 3] - mx, y = X[i * 3 + 1] - my, u = uv[i * 2] - mu, v = uv[i * 2 + 1] - mv; a += w[i] * (x * u + y * v); b += w[i] * (x * v - y * u); q += w[i] * (x * x + y * y); }
  const s = Math.hypot(a, b) / q, c = a / Math.hypot(a, b), d = b / Math.hypot(a, b), R = [c, -d, 0, d, c, 0, 0, 0, 1], D = 1 / s, o = turn(R, mx, my, mz);
  return { R, t: [mu * D - o[0], mv * D - o[1], -D - o[2]] };
}
// Ou est la tete : R, t tels que ses points tombent sur ce qui est vu. uv : directions (x/profondeur, y/profondeur) ; sd : doute de chacune, meme unite ; e : l'expression, cherchee avec si E est donne
export function pose(X, uv, sd, from, { rounds = 6, hub = 2, E = null, ke = 0, e = null, keep = null, use = null } = {}) {
  let R = from.R.slice(), t = from.t.slice(); const n = X.length / 3, m = 6 + ke, H = new Float64Array(m * m), g = new Float64Array(m), J = new Float64Array(2 * m); let good = 0; e = ke ? (e ? Float64Array.from(e) : new Float64Array(ke)) : null;
  for (let it = 0; it < rounds; it++) {
    H.fill(0); g.fill(0); good = 0; let all = 0;
    for (let i = 0; i < n; i++) {
      if (use && !use[i]) continue; const j = i * 3; let x = X[j], y = X[j + 1], z = X[j + 2];
      if (ke) for (let k = 0; k < ke; k++) { x += E[j * ke + k] * e[k]; y += E[(j + 1) * ke + k] * e[k]; z += E[(j + 2) * ke + k] * e[k]; }
      const ax = R[0] * x + R[1] * y + R[2] * z, ay = R[3] * x + R[4] * y + R[5] * z, az = R[6] * x + R[7] * y + R[8] * z, Px = ax + t[0], Py = ay + t[1], D = -(az + t[2]); if (D < 50) continue;
      const q = 1 / D, u = Px * q, v = Py * q, ru = u - uv[i * 2], rv = v - uv[i * 2 + 1], r = Math.hypot(ru, rv) / sd[i], w = (r > hub ? hub / r : 1) / (sd[i] * sd[i]); all++; if (r < 3) good++;
      // du = (dPx + u dPz) q, dv = (dPy + v dPz) q ; dP = -[a] dw + dt
      J[0] = u * ay * q; J[1] = (az - u * ax) * q; J[2] = -ay * q; J[3] = q; J[4] = 0; J[5] = u * q;
      J[m] = (-az + v * ay) * q; J[m + 1] = -v * ax * q; J[m + 2] = ax * q; J[m + 3] = 0; J[m + 4] = q; J[m + 5] = v * q;
      for (let k = 0; k < ke; k++) { const ex = E[j * ke + k], ey = E[(j + 1) * ke + k], ez = E[(j + 2) * ke + k], dx = R[0] * ex + R[1] * ey + R[2] * ez, dy = R[3] * ex + R[4] * ey + R[5] * ez, dz = R[6] * ex + R[7] * ey + R[8] * ez; J[6 + k] = (dx + u * dz) * q; J[m + 6 + k] = (dy + v * dz) * q; }
      for (let a = 0; a < m; a++) { const Ja = J[a] * w, Jb = J[m + a] * w; g[a] += Ja * ru + Jb * rv; for (let b = 0; b <= a; b++) H[a * m + b] += Ja * J[b] + Jb * J[m + b]; }
    }
    for (let k = 0; k < ke; k++) { H[(6 + k) * m + 6 + k] += 1; g[6 + k] += e[k]; }
    if (keep) { for (let a = 0; a < 6; a++) H[a * m + a] += keep[a]; }
    for (let a = 0; a < m; a++) { H[a * m + a] *= 1 + 1e-6; for (let b = 0; b < a; b++) H[b * m + a] = H[a * m + b]; }
    const d = solve(H, m, g); R = around(R, [-d[0], -d[1], -d[2]]); t = [t[0] - d[3], t[1] - d[4], t[2] - d[5]]; for (let k = 0; k < ke; k++) e[k] -= d[6 + k];
    good /= Math.max(1, all); if (it > 1 && Math.hypot(d[0], d[1], d[2]) < 2e-5 && Math.hypot(d[3], d[4], d[5]) < .02) break;
  }
  return { R, t, e, good };
}

// La forme de la tete, a partir de plusieurs images a la fois. views : [{uv, sd, R, t, e, w, depth: [{D, sd, at}]}] ; depth : distance mesuree d'un endroit de la tete (l'iris, la carte bancaire).
// L'ecart des yeux, s'il est connu : pd {mm, sd}. Rend c ; les places dans les images sont corrigees en meme temps.
export function shape(head, P, views, { c = null, rounds = 5, pd = null, hub = 2, loose = 1 } = {}) {
  const { ki, ke } = head, K = P.K, m = 6 + ke, n = P.n, G = new Float64Array(ki * ki), gg = new Float64Array(ki), X = new Float64Array(n * 3), row = new Float64Array(2 * (m + ki)); c = c ? Float64Array.from(c) : new Float64Array(ki);
  for (let it = 0; it < rounds; it++) {
    G.fill(0); gg.fill(0); for (let k = 0; k < ki; k++) { G[k * ki + k] = loose; gg[k] = loose * c[k]; }
    if (pd) { const [a, b] = head.eyes(c), r = Math.abs(a[0] - b[0]) - pd.mm, w = 1 / pd.sd ** 2, s = Math.sign(a[0] - b[0]), J = head.eyesBasis.map(v => s * (v[0] - v[3])); for (let i = 0; i < ki; i++) { gg[i] += w * J[i] * r; for (let k = 0; k < ki; k++) G[i * ki + k] += w * J[i] * J[k]; } }
    const later = [];
    for (const V of views) {
      const { uv, sd, R, t } = V, W = V.w ?? 1; V.e ??= new Float64Array(ke); shaped(P, ki, c, V.e, X);
      const L = new Float64Array(m * m), l = new Float64Array(m), C = new Float64Array(m * ki), w_ = m + ki;
      const put = (o, w, r) => { for (let a = 0; a < m; a++) { const v = row[o + a] * w; if (!v) continue; l[a] += v * r; for (let b = 0; b <= a; b++) L[a * m + b] += v * row[o + b]; for (let b = 0; b < ki; b++) C[a * ki + b] += v * row[o + m + b]; } for (let a = 0; a < ki; a++) { const v = row[o + m + a] * w; gg[a] += v * r; for (let b = 0; b <= a; b++) G[a * ki + b] += v * row[o + m + b]; } };
      for (let i = 0; i < n; i++) {
        const j = i * 3, x = X[j], y = X[j + 1], z = X[j + 2], ax = R[0] * x + R[1] * y + R[2] * z, ay = R[3] * x + R[4] * y + R[5] * z, az = R[6] * x + R[7] * y + R[8] * z, D = -(az + t[2]); if (!(D > 50)) continue;
        const q = 1 / D, u = (ax + t[0]) * q, v = (ay + t[1]) * q, ru = u - uv[i * 2], rv = v - uv[i * 2 + 1], r = Math.hypot(ru, rv) / sd[i], w = W * (r > hub ? hub / r : 1) / (sd[i] * sd[i]);
        row[0] = u * ay * q; row[1] = (az - u * ax) * q; row[2] = -ay * q; row[3] = q; row[4] = 0; row[5] = u * q; row[w_] = (-az + v * ay) * q; row[w_ + 1] = -v * ax * q; row[w_ + 2] = ax * q; row[w_ + 3] = 0; row[w_ + 4] = q; row[w_ + 5] = v * q;
        const o0 = j * K, o1 = o0 + K, o2 = o1 + K, a0 = (R[0] + u * R[6]) * q, a1 = (R[1] + u * R[7]) * q, a2 = (R[2] + u * R[8]) * q, b0 = (R[3] + v * R[6]) * q, b1 = (R[4] + v * R[7]) * q, b2 = (R[5] + v * R[8]) * q;
        for (let k = 0; k < K; k++) { const ex = P.B[o0 + k], ey = P.B[o1 + k], ez = P.B[o2 + k], p = k < ki ? m + k : 6 + k - ki; row[p] = a0 * ex + a1 * ey + a2 * ez; row[w_ + p] = b0 * ex + b1 * ey + b2 * ez; }
        put(0, w, ru); put(w_, w, rv);
      }
      for (const d of V.depth || []) {   // la distance d'un endroit de la tete, mesuree
        const Y = d.at ? [d.at.base[0], d.at.base[1], d.at.base[2]] : [0, 0, 0], jb = k => d.at ? [d.at.B[k], d.at.B[K + k], d.at.B[2 * K + k]] : [0, 1, 2].map(a => (head.eyesBasis[k][a] + head.eyesBasis[k][3 + a]) / 2);
        if (!d.at) for (let a = 0; a < 3; a++) Y[a] = (head.eyes0[a] + head.eyes0[3 + a]) / 2; for (let k = 0; k < ki; k++) { const b = jb(k); for (let a = 0; a < 3; a++) Y[a] += b[a] * c[k]; }
        const a = turn(R, ...Y), r = -(a[2] + t[2]) - (d.at ? 0 : IRIS_AHEAD) - (d.ahead || 0) - d.D; row.fill(0); row[0] = -a[1]; row[1] = a[0]; row[5] = -1; for (let k = 0; k < ki; k++) { const b = jb(k); row[m + k] = -(R[6] * b[0] + R[7] * b[1] + R[8] * b[2]); } put(0, 1 / d.sd ** 2, r);
      }
      for (let k = 0; k < ke; k++) { L[(6 + k) * m + 6 + k] += 1; l[6 + k] += V.e[k]; }
      for (let a = 0; a < m; a++) { L[a * m + a] = L[a * m + a] * (1 + 1e-9) + 1e-9; for (let b = 0; b < a; b++) L[b * m + a] = L[a * m + b]; }
      // on enleve la place et l'expression de cette image : il reste ce qu'elle dit de la forme
      const M = new Float64Array(m * (ki + 1)); for (let a = 0; a < m; a++) { for (let b = 0; b < ki; b++) M[a * (ki + 1) + b] = C[a * ki + b]; M[a * (ki + 1) + ki] = l[a]; } solve(L, m, M, ki + 1);
      for (let a = 0; a < ki; a++) for (let s = 0; s < m; s++) { const v = C[s * ki + a]; if (!v) continue; gg[a] -= v * M[s * (ki + 1) + ki]; for (let b = 0; b <= a; b++) G[a * ki + b] -= v * M[s * (ki + 1) + b]; }
      later.push([V, M]);
    }
    for (let a = 0; a < ki; a++) for (let b = 0; b < a; b++) G[b * ki + a] = G[a * ki + b];
    const d = solve(G, ki, gg); let big = 0;
    for (let k = 0; k < ki; k++) { c[k] -= d[k]; big = Math.max(big, Math.abs(d[k])); }
    for (const [V, M] of later) { const s = new Float64Array(m); for (let a = 0; a < m; a++) { s[a] = M[a * (ki + 1) + ki]; for (let b = 0; b < ki; b++) s[a] -= M[a * (ki + 1) + b] * d[b]; } V.R = around(V.R, [-s[0], -s[1], -s[2]]); V.t = [V.t[0] - s[3], V.t[1] - s[4], V.t[2] - s[5]]; for (let k = 0; k < ke; k++) V.e[k] -= s[6 + k]; }
    if (it > 1 && big < .004) break;
  }
  return c;
}
