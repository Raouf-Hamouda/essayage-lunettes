// Les fichiers .petit : un lecteur MediaPipe dont les grandes tables sont sur quelques bits (outils/petit.py). Ici on refait le fichier d'origine, a la meme taille.
const F = new Float32Array(1), U = new Uint32Array(F.buffer);
function half(v) {   // un nombre sur 16 bits, au plus proche
  F[0] = v; const x = U[0], s = x >>> 16 & 0x8000, e = (x >>> 23 & 255) - 112, m = x & 0x7fffff;
  if (e >= 31) return s | 0x7bff; if (e <= 0) return e < -10 ? s : s | Math.round((m | 0x800000) / 2 ** (14 - e)); return s | Math.min(0x7bff, (e << 10) + Math.round(m / 8192));
}
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n; });
export async function unzip(url) { const r = await fetch(url); if (!r.ok) throw new Error('fichier absent : ' + url); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
// le modele de tete : sa grande table est ecrite d'un point au suivant (outils/tete_petit.py)
export async function openTete(url) {
  const b = await unzip(url), n = new DataView(b).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))), [, , at, size] = h.parts.find(p => p[0] === 'basis'), K = h.ki + h.ke, N = h.n, d = new Int8Array(b, 8 + n + at, size), o = new Int8Array(size);
  for (let a = 0; a < 3; a++) for (let k = 0; k < K; k++) { let s = 0; for (let i = 0, r = a * K + k, w = k * N * 3 + a; i < N; i++, r += 3 * K, w += 3) o[w] = s = s + d[r] << 24 >> 24; }
  d.set(o); return b;
}
export async function openSmall(url) {
  const b = new Uint8Array(await unzip(url)), n = new DataView(b.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), out = new Uint8Array(h.size), view = new DataView(out.buffer);
  let at = 4 + n, to = 0; for (const [a, k, ty] of h.tables) { out.set(b.subarray(at, at + a - to), to); at += a - to; to = a + k * (ty ? 2 : 4); } out.set(b.subarray(at, at + h.size - to), to); at += h.size - to;
  for (const [a, k, ty, bits, C, first] of h.tables) {
    if (!bits) continue; const K = 1 << bits, f = new Float32Array(b.slice(at, at + 4 * (K + C)).buffer); at += 4 * (K + C);
    const T = ty ? new Uint16Array(K * C) : new Float32Array(K * C); for (let c = 0; c < C; c++) for (let q = 0; q < K; q++) { const v = f[q] * f[K + c]; T[c * K + q] = ty ? half(v) : v; }
    const per = k / C, V = ty ? new Uint16Array(k) : new Float32Array(k); let acc = 0, have = 0;
    for (let i = 0; i < k; i++) { if (have < bits) { acc = (acc << 8 | b[at++]) & 0xffff; have += 8; } have -= bits; V[i] = T[(first ? i / per | 0 : i % C) * K + (acc >> have & K - 1)]; }
    out.set(new Uint8Array(V.buffer), a);
  }
  for (const [a, len, p, q] of h.crc) { let c = -1; for (let i = a, e = a + len; i < e; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8; c = ~c >>> 0; view.setUint32(p, c, true); view.setUint32(q, c, true); }
  return out;
}
