// Le moteur du lecteur de visage : il fait tourner sur la carte graphique (WebGPU) le petit reseau qui trouve les points de la tete.
// Repris de gnm-tracker (github.com/d-nyamkhuu/gnm-tracker, licence MIT) : ses noyaux sont dans noyaux.mjs ; ici il accepte toute taille d'image, tout nombre de points, et des nombres ranges sur peu de bits.
import * as N from './noyaux.mjs?v=2712-0914';
const up = (v, a) => Math.ceil(v / a) * a, div = (a, b) => Math.ceil(a / b);

// f32 -> f16
const F32 = new Float32Array(1), U32 = new Uint32Array(F32.buffer);
export function half(v) { F32[0] = v; const x = U32[0], s = x >>> 16 & 0x8000, e = (x >>> 23 & 255) - 112, m = x & 0x7fffff; if (e >= 31) return s | 0x7c00; if (e <= 0) { if (e < -10) return s; const k = (m | 0x800000) >> 1 - e; return s | k + 0x1000 >> 13; } const r = (e << 10 | m >> 13) + (m >> 12 & 1); return s | r; }

// Un fichier de lecteur : 'LECT', la longueur de la description, la description, puis les nombres. Chaque tableau est en f16/f32 tel quel, ou sur b bits avec un pas par ligne de ce qu'il produit.
export function unpack(buffer) {
  const n = new DataView(buffer).getUint32(4, true), plan = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))), data = 8 + n, out = new Uint8Array(up(plan.weightsBytes, 4)), h16 = new Uint16Array(out.buffer);
  // fichier serre (outils/serrer.py) : les pas en 1/64 de doublement et les nombres entiers, moities basses puis moities hautes
  const q = plan.serre, plane = (at, n) => { const lo = new Uint8Array(buffer, data + at, n), hi = new Uint8Array(buffer, data + at + n, n), o = new Uint16Array(n); for (let i = 0; i < n; i++) o[i] = lo[i] | hi[i] << 8; return o; }, S = q && Float32Array.from(plane(q.steps, q.count), v => 2 ** ((v + q.low) / 64)), plain = q && plane(q.plain, q.plains);
  for (const p of plan.packed) {
    if (!p.bits && q) { h16.set(plain.subarray(p.at, p.at + (p.bytes >> 1)), p.to >> 1); continue; }
    if (!p.bits) { out.set(new Uint8Array(buffer, data + p.at, p.bytes), p.to); continue; }
    // rows x cols nombres de b bits a la suite (le premier en bas de l'octet), avec leur pas : par ligne ou par colonne
    const src = new Uint8Array(buffer, data + p.at, p.loose ? p.rows * p.cols : div(p.rows * p.cols * p.bits, 8)), steps = q ? S.subarray(p.steps, p.steps + (p.by ? p.cols : p.rows)) : new Float32Array(buffer.slice(data + p.steps, data + p.steps + 4 * (p.by ? p.cols : p.rows))), b = p.bits, mask = (1 << b) - 1, low = 1 << b - 1; let bit = 0, o = p.to >> 1;
    const table = new Uint16Array(steps.length << b); for (let r = 0; r < steps.length; r++) for (let q = 0; q <= mask; q++) table[r << b | q] = half((q - low) * steps[r]);
    if (p.loose) { for (let r = 0, i = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) h16[o++] = table[(p.by ? c : r) << b | src[i++]]; continue; }   // un nombre par octet : c'est le zip qui les serre
    for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) { const i = bit >> 3, v = (src[i] | (src[i + 1] ?? 0) << 8) >> (bit & 7) & mask; h16[o++] = table[(p.by ? c : r) << b | v]; bit += b; }
  }
  return { plan, weights: out };
}

export async function openReader(plan, weights, device = null) {
  if (!device) {
    if (!navigator.gpu) throw new Error('pas de WebGPU'); const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) throw new Error('pas de carte graphique pour WebGPU'); if (!a.features.has('shader-f16')) throw new Error('pas de f16'); device = await a.requestDevice({ requiredFeatures: ['shader-f16'] });
  }
  const S = plan.inputSize, points = plan.numLandmarks, B = GPUBufferUsage, buf = (size, usage) => device.createBuffer({ size: Math.max(64, up(size, 16)), usage });
  device.pushErrorScope('validation');
  const pipe = code => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  const [first, fused, dw, gemm, gemm32, pool, norm, mha, join, head] = await Promise.all([N.WGSL_RGBA_CONV3X3_S2_RELU, N.WGSL_FUSED_PW32_DW3X3_S2, N.WGSL_DWCONV3X3, N.WGSL_GEMM_F16, N.WGSL_GEMM_32X32_F16, N.WGSL_SPATIAL_POOL, N.WGSL_LAYERNORM_F16, N.WGSL_MHA_F16, N.WGSL_CONCAT_ROWS_F16, N.WGSL_HEAD_GEMM_F32].map(pipe));
  const O = plan.ops, fuse = (device.limits.maxComputeWorkgroupStorageSize ?? 16384) >= 12800 && O[0].op === 'rgba_conv3x3_s2_relu' && O[1].op === 'gemm_f16' && O[2].op === 'dwconv3x3' && O[1].K === 32 && O[1].N === 192 && O[1].act === 1 && !O[1].skip && O[2].stride === 2 && O[2].padTop === 0 && O[2].padLeft === 0 && O[2].act === 1 && O[1].in === O[0].out && O[2].in === O[1].out && O[1].out !== O[2].out;
  const W = buf(weights.byteLength, B.STORAGE | B.COPY_DST); device.queue.writeBuffer(W, 0, weights.buffer, weights.byteOffset, up(weights.byteLength, 4));
  const mid = fuse ? O[1].out : -1, need = S / 2 * (S / 2) * 32 * 2, act = plan.activationSlots.map((n, i) => buf(i === mid ? Math.max(need, slotMax(O, i, fuse)) : n, B.STORAGE));
  const picture = device.createTexture({ size: [S, S], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }), view = picture.createView();
  const rawP = buf(points * 8, B.STORAGE | B.COPY_SRC), rawV = buf(points * 4, B.STORAGE | B.COPY_SRC), readBack = [0, 1].map(() => buf(points * 12, B.MAP_READ | B.COPY_DST)), zeroIn = buf(64, B.STORAGE), zeroOut = buf(64, B.STORAGE), U = buf(O.length * 256, B.UNIFORM | B.COPY_DST), u8 = new ArrayBuffer(O.length * 256), u = new Uint32Array(u8), f = new Float32Array(u8), steps = [];
  const slot = r => ({ buffer: r === 'raw_coords' ? rawP : r === 'raw_log_vars' ? rawV : act[r] }), w = r => ({ buffer: W, offset: r.offset, size: r.size }), has = v => v !== null && v !== undefined;
  const add = (i, p, size, set, res, x, y, z) => { set.forEach((v, k) => { u[i * 64 + k] = v; }); steps.push({ p, g: device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ buffer: U, offset: i * 256, size }, ...res].map((resource, binding) => ({ binding, resource })) }), x, y, z }); };
  for (let i = 0; i < O.length; i++) {
    const o = O[i], c4 = (o.C ?? 0) >> 2;
    if (o.op === 'rgba_conv3x3_s2_relu') add(i, first, 32, [o.inH, o.inW, o.outH, o.outW, o.cOut >> 2, o.padTop, o.padLeft], [view, w(o.w), w(o.b), slot(fuse ? mid : o.out)], div(o.outW, 8), div(o.outH, 8), o.cOut >> 2);
    else if (fuse && i === 1) { const q = O[2], c = q.C >> 2; add(1, fused, 32, [q.inH, q.inW, q.outH, q.outW, c], [slot(mid), w(o.w), w(o.b), w(q.w), w(q.b), slot(q.out)], div(q.outW, 4), div(q.outH, 4), div(c, 8)); i++; }
    else if (o.op === 'dwconv3x3') add(i, dw, 48, [o.inH, o.inW, o.outH, o.outW, c4, o.stride, o.padTop, o.padLeft, o.act], [slot(o.in), w(o.w), w(o.b), slot(o.out)], div(c4, 16), div(o.outW, 4), o.outH);
    else if (o.op === 'gemm_f16') { const small = o.M <= 800; add(i, small ? gemm32 : gemm, 32, [o.M, o.K, o.N, o.K >> 2, o.N >> 2, (has(o.b) ? 1 : 0) | (has(o.skip) ? 2 : 0), o.act ?? 0], [slot(o.in), w(o.w), has(o.b) ? w(o.b) : { buffer: zeroIn }, has(o.skip) ? slot(o.skip) : { buffer: zeroIn }, slot(o.out)], div(o.N >> 2, small ? 8 : 16), div(o.M, small ? 32 : 64), 1); }
    else if (o.op === 'spatial_pool_h' || o.op === 'spatial_pool_w') { const h = o.op === 'spatial_pool_h'; add(i, pool, 32, [h ? 0 : 1, h ? o.inH : o.outH, o.inW, h ? o.outH : o.outW, c4], [slot(o.in), w(o.w), slot(o.out)], o.outH, h ? o.inW : o.outW, 1); }
    else if (o.op === 'layernorm_f16') { add(i, norm, 16, [o.rows, (has(o.skip) || has(o.skipConst) ? 1 : 0) | (has(o.bias) ? 2 : 0) | (has(o.sumOut) ? 4 : 0)], [slot(o.in), has(o.skip) ? slot(o.skip) : has(o.skipConst) ? w(o.skipConst) : { buffer: zeroIn }, has(o.bias) ? w(o.bias) : { buffer: zeroIn }, w(o.gamma), w(o.beta), slot(o.out), has(o.sumOut) ? slot(o.sumOut) : { buffer: zeroOut }], o.rows, 1, 1); f[i * 64 + 2] = o.eps ?? 1e-6; }
    else if (o.op === 'mha_f16') add(i, mha, 48, [o.Sq, o.Sk, o.numHeads, o.qkHeadDim >> 2, o.vHeadDim >> 2, o.qStride >> 2, o.qOffset >> 2, o.kStride >> 2, o.kOffset >> 2, o.vStride >> 2, o.vOffset >> 2, has(o.bias) ? 1 : 0], [has(o.qConst) ? w(o.qConst) : slot(o.q), slot(o.k), slot(o.v), has(o.bias) ? w(o.bias) : { buffer: zeroIn }, slot(o.out)], div(o.Sq, 4), o.numHeads, 1);
    else if (o.op === 'concat_rows_f16') add(i, join, 16, [o.rowsA, o.rowsB, o.dim >> 2], [slot(o.a), slot(o.b), slot(o.out)], o.rowsA + o.rowsB, 1, 1);
    else if (o.op === 'head_gemm_f32') add(i, head, 16, [o.M, o.K >> 2, o.N, o.accum ? 1 : 0], [slot(o.in), w(o.w), w(o.b), slot(o.out)], div(o.M, 64), 1, 1);
    else throw new Error('etape inconnue ' + o.op);
  }
  device.queue.writeBuffer(U, 0, u8); const bad = await device.popErrorScope(); if (bad) throw new Error(bad.message);
  let turn = 0; const P = new Float32Array(points * 2), V = new Float32Array(points);
  return {
    size: S, points, device,
    // canvas : le carre deja decoupe, S x S. Rend les points en parts du carre (-1..1 = d'un bord a l'autre) et leur doute, meme unite
    async read(canvas) {
      device.queue.copyExternalImageToTexture({ source: canvas }, { texture: picture }, [S, S]);
      const e = device.createCommandEncoder(), p = e.beginComputePass(), out = readBack[turn]; turn = 1 - turn; let last = null; for (const s of steps) { if (s.p !== last) p.setPipeline(last = s.p); p.setBindGroup(0, s.g); p.dispatchWorkgroups(s.x, s.y, s.z); } p.end();
      e.copyBufferToBuffer(rawP, 0, out, 0, points * 8); e.copyBufferToBuffer(rawV, 0, out, points * 8, points * 4); device.queue.submit([e.finish()]); await out.mapAsync(GPUMapMode.READ); const r = new Float32Array(out.getMappedRange()), edge = plan.edges ? 1 : (S - 1) / S;   // Google compte du milieu du premier point au milieu du dernier ; le notre, d'un bord a l'autre
      for (let i = 0; i < points * 2; i++) { const x = r[i], a = Math.abs(x); P[i] = (a <= 1 ? x : Math.sign(x) / (2 - Math.min(a, 1.9999999))) * edge; } for (let i = 0; i < points; i++) V[i] = Math.exp(r[points * 2 + i] / 2);
      out.unmap(); return { P, V };
    },
  };
}
// quand les deux premieres etapes sont fondues en une, le plus gros tableau n'existe plus : la place qu'il faut encore dans ce tiroir
function slotMax(O, i, fuse) { let m = 0; O.forEach((o, k) => { if (fuse && k === 1) return; const n = (o.op === 'dwconv3x3' ? o.outH * o.outW * o.C : o.op === 'gemm_f16' ? o.M * o.N : o.op === 'spatial_pool_h' ? o.outH * o.inW * o.C : o.op === 'spatial_pool_w' ? o.outH * o.outW * o.C : o.op === 'layernorm_f16' ? o.rows * 256 : o.op === 'mha_f16' ? o.Sq * o.numHeads * o.vHeadDim : o.op === 'concat_rows_f16' ? (o.rowsA + o.rowsB) * o.dim : 0) * 2; if (o.out === i || o.sumOut === i) m = Math.max(m, n); }); return m; }
