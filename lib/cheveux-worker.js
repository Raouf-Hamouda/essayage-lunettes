// Ou il y a des cheveux, dans le carre droit autour de la tete. A part du suivi, pour ne jamais le ralentir.
import { ImageSegmenter, FilesetResolver } from '../vendor/mediapipe/vision_bundle.mjs?v=2712-0914';
import { openSmall } from './petit.mjs?v=2712-0914';
let finder = null, before = null;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      const vision = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href, true), o = { baseOptions: { modelAssetBuffer: await openSmall(new URL('../vendor/hair_segmenter.petit?v=2712-0914', import.meta.url).href), delegate: 'GPU' }, canvas: new OffscreenCanvas(512, 512), runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true };
      try { finder = await ImageSegmenter.createFromOptions(vision, o); } catch { o.baseOptions.delegate = 'CPU'; finder = await ImageSegmenter.createFromOptions({ ...vision, wasmLoaderPath: vision.wasmLoaderPath + '?instance=2' }, o); }
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'look') {
      const t0 = performance.now(); if (data.fresh) before = null;
      finder.segmentForVideo(data.bitmap, data.now, r => {
        const m = r.confidenceMasks[r.confidenceMasks.length - 1], f = m.getAsFloat32Array(), n = f.length, out = new Uint8Array(n);
        if (!before || before.length !== n) before = Float32Array.from(f); else for (let i = 0; i < n; i++) before[i] += (f[i] - before[i]) * .6;   // le carre suit la tete : d'une image a l'autre, les cheveux sont a la meme place
        for (let i = 0; i < n; i++) out[i] = before[i] * 255; self.postMessage({ type: 'hair', mask: out, w: m.width, h: m.height, now: data.now, ms: performance.now() - t0 }, [out.buffer]);
      });
      data.bitmap.close();
    }
  } catch (e) { self.postMessage({ type: 'error', message: e.message }); }
};
