// La lumiere de la piece, lue sur la peau : d'ou elle vient, si elle est dure ou douce, combien il y en a. Le visage sert de boule temoin :
// sur le front, le nez et les pommettes, la clarte change avec l'orientation de la peau. Le rapport entre cotes clairs et sombres ne depend pas de la couleur de peau.
const W = 160, EVERY = 200, STUDIO = [.6, 1.4, 1.2].map(v => v / Math.hypot(.6, 1.4, 1.2));   // la lumiere du studio, quand le visage n'en dit pas plus
const linear = Float32Array.from({ length: 256 }, (_, i) => { const x = i / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class RoomLight {
  constructor() { this.small = new OffscreenCanvas(W, 120); this.first = this.small.getContext('2d', { alpha: false }); this.canvas = new OffscreenCanvas(W, 120); this.context = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true }); this.reset(); }   // small : l'image est reduite par la puce graphique, seule la petite en revient
  reset() { this.last = -1e9; this.at = null; this.goal = null; }
  skin(bits) { this.list = []; for (let i = 0; i < bits.length; i++) if (bits[i] >> 0 & 1 || bits[i] >> 3 & 1 || bits[i] >> 6 & 1) this.list.push(i); }
  look(source, aspect, { R, t }, focal, V, N, now) {
    if (now - this.last < EVERY || !this.list) return; const dt = (now - this.last) / 1000; this.last = now; const H = Math.round(W / aspect); if (this.canvas.height !== H) this.canvas.height = this.small.height = H;
    this.first.drawImage(source, 0, 0, W, H); this.context.drawImage(this.small, 0, 0); const d = this.context.getImageData(0, 0, W, H).data, S = [], all = [];
    for (let i = 0; i < d.length; i += 28) all.push(.2126 * linear[d[i]] + .7152 * linear[d[i + 1]] + .0722 * linear[d[i + 2]]); all.sort((a, b) => a - b);
    for (const v of this.list) {
      const a = v * 3, nx = R[0] * N[a] + R[1] * N[a + 1] + R[2] * N[a + 2], ny = R[3] * N[a] + R[4] * N[a + 1] + R[5] * N[a + 2], nz = R[6] * N[a] + R[7] * N[a + 1] + R[8] * N[a + 2]; if (nz < .3) continue;
      const D = -(R[6] * V[a] + R[7] * V[a + 1] + R[8] * V[a + 2] + t[2]), x = ((R[0] * V[a] + R[1] * V[a + 1] + R[2] * V[a + 2] + t[0]) / D * focal / aspect + .5) * W | 0, y = (.5 - (R[3] * V[a] + R[4] * V[a + 1] + R[5] * V[a + 2] + t[1]) / D * focal) * H | 0; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = (y * W + x) * 4; S.push([.2126 * linear[d[k]] + .7152 * linear[d[k + 1]] + .0722 * linear[d[k + 2]], nx, ny, nz]);
    }
    if (S.length < 60) return; const ys = S.map(s => s[0]).sort((a, b) => a - b), mid = ys[ys.length >> 1];
    // clarte = fond + orientation . lumiere ; les cheveux, les sourcils et les reflets sont mis de cote au fur et a mesure
    let q = [mid, 0, 0, 0], cut = mid * .8; for (let r = 0; r < 4; r++) {
      const A = new Float64Array(16), b = new Float64Array(4); for (const [Y, x, y, z] of S) { const e = Y - (q[0] + q[1] * x + q[2] * y + q[3] * (z - .8)); if (r && Math.abs(e) > cut || Y < mid * .3) continue; const j = [1, x, y, z - .8]; for (let i = 0; i < 4; i++) { b[i] += j[i] * Y; for (let k = 0; k < 4; k++) A[i * 4 + k] += j[i] * j[k]; } }
      const n = A[0]; if (n < 40) return; A[5] += n * .01; A[10] += n * .01; A[15] += n * .03; q = solve4(A, b); cut = mid * .35;
    }
    const base = Math.max(q[0], 1e-4), g = [q[1] / base, q[2] / base, q[3] / base], side = Math.hypot(g[0], g[1]), hard = clamp(Math.hypot(...g), 0, 1.6), w = clamp(side / .35, 0, 1);   // w : ce que le visage dit vraiment de la direction
    const dir = [0, 1, 2].map(i => STUDIO[i] * (1 - w) + w * [g[0], Math.max(g[1], -.2 * side) + .25 * side, Math.max(g[2], .6 * side)][i] / Math.hypot(...g)), l = Math.hypot(...dir) || 1;
    // combien : la clarte du visage, sans prendre une peau foncee pour une piece sombre (les endroits les plus clairs de l'image le disent)
    const level = clamp(Math.max(base / .30, all[Math.floor(all.length * .96)] / .62) ** .7, .4, 1.15);
    const next = { dir: dir.map(v => v / l), ratio: clamp(.4 * (1 - w) + w * hard, .15, 1.4), level };
    if (!this.at) this.at = next; const s = 1 - Math.exp(-Math.min(dt, 1) / .5), m = (a, b) => a + (b - a) * s; this.at = { dir: this.at.dir.map((v, i) => m(v, next.dir[i])), ratio: m(this.at.ratio, next.ratio), level: m(this.at.level, next.level) };
  }
  // les deux lumieres de la scene : l'entourage et la lampe, au meme total que le studio quand la piece est bien eclairee
  get() { const a = this.at; if (!a) return { dir: STUDIO, around: .85, lamp: .8, shade: 1 }; const e = .745 * a.level / (1 + .5 * a.ratio) / .62, d = Math.min(e, 1); return { dir: a.dir, around: .85 * e / d * d ** .35, lamp: a.ratio * .62 * Math.PI * e / d * d ** .7, shade: clamp(a.ratio / .4, .5, 1.5) }; }   // piece sombre : la monture baisse moins que la piece, sa couleur reste vive
}
function solve4(A, b) { const M = Array.from({ length: 4 }, (_, i) => [...A.slice(i * 4, i * 4 + 4), b[i]]); for (let i = 0; i < 4; i++) { let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < 4; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 5; c++) M[r][c] -= f * M[i][c]; } } return M.map((r, i) => r[4] / r[i]); }
