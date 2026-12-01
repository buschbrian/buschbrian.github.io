// Back-to-front order for the Day 25 splats, off the main thread. Gets the centres once; for each request (a
// view-projection matrix and a budget) it culls what is behind the eye or well outside the view, thins the rest
// evenly to the budget (a fixed hash per splat, so the same splats drop out frame to frame and the whole canyon stays
// on screen), and counting-sorts what is left far to near on clip-space w.
let centers = null, n = 0, depth = null, idx = null, rank = null, counts = new Uint32Array(65536);

onmessage = (e) => {
  const m = e.data;
  if (m.centers) {
    centers = m.centers; n = centers.length / 3; depth = new Float32Array(n); idx = new Uint32Array(n); rank = new Float32Array(n);
    for (let i = 0; i < n; i++) rank[i] = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
    return;
  }
  if (!centers) return;
  const v = m.viewProj, budget = m.budget;
  let k = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = centers[3 * i], y = centers[3 * i + 1], z = centers[3 * i + 2];
    const w = v[3] * x + v[7] * y + v[11] * z + v[15];
    if (w <= 0.01) continue;
    const cx = v[0] * x + v[4] * y + v[8] * z + v[12], cy = v[1] * x + v[5] * y + v[9] * z + v[13];
    if (cx < -1.3 * w || cx > 1.3 * w || cy < -1.3 * w || cy > 1.3 * w) continue;
    idx[k] = i; depth[k] = w; k++;
    if (w < lo) lo = w; if (w > hi) hi = w;
  }
  const inView = k;
  if (k > budget) {   // thin evenly to the budget
    const frac = budget / k;
    let kk = 0;
    for (let j = 0; j < k; j++) if (rank[idx[j]] < frac) { idx[kk] = idx[j]; depth[kk] = depth[j]; kk++; }
    k = kk;
  }
  const B = 65536, span = Math.max(hi - lo, 1e-6);
  counts.fill(0);
  for (let j = 0; j < k; j++) counts[Math.min(B - 1, ((depth[j] - lo) / span * B) | 0)]++;
  // far to near: prefix offsets from the far end
  const start = new Uint32Array(B);
  let acc = 0;
  for (let b = B - 1; b >= 0; b--) { start[b] = acc; acc += counts[b]; }
  const out = new Float32Array(acc);
  for (let j = 0; j < k; j++) out[start[Math.min(B - 1, ((depth[j] - lo) / span * B) | 0)]++] = idx[j];
  postMessage({ order: out, count: acc, inView, seq: m.seq }, [out.buffer]);
};
