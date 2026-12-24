// The walk as numbers, with no drawing: places on the trail, the path of the eye, and what an eye can see.
export const EYE = 1.7, REACH = 8000, BEND = 14882400; // meters: eye height, how far the model looks, and the curve of the Earth less the bending of light
export const MILE = 1609.344, FEET = 1 / 0.3048;
const { min, max, hypot, floor } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));

export class Walk {
  // walk: distance, east, north, ground, square meters in sight, and square meters of that first seen in the last 15 m.
  constructor(info, toScene, ground) {
    this.info = info;
    this.spots = info.walk.map(([s, e, n, y, area, late]) => { const [x, z] = toScene(e, n); return { s, x, y, z, area, late }; });
    this.length = this.spots.at(-1).s;
    this.ground = ground;
    // The camera's own path. The lidar ground drops where the trail crosses gaps on a bridge, so those are spanned first. Then
    // each height becomes the average of the highest ground close by, which is smooth and never under the ground.
    const n = Math.ceil(this.length) + 1, raw = Array.from({ length: n }, (_, i) => { const p = this.middle(min(i, this.length)); return max(this.at(min(i, this.length)).y, ground ? ground.at(p.x, p.z) : 0); });
    const over = (a, r, f) => a.map((_, i) => f(...a.slice(max(0, i - r), i + r + 1))), mean = (...a) => a.reduce((x, y) => x + y) / a.length;
    this.height = over(over(over(over(raw, 7, max), 7, min), 5, max), 5, mean);
  }

  index(s) { let i = 0; while (i < this.spots.length - 1 && this.spots[i + 1].s <= s + 0.01) i++; return i; }

  at(s) {
    const i = min(this.index(s), this.spots.length - 2), a = this.spots[i], b = this.spots[i + 1], f = clamp((s - a.s) / (b.s - a.s));
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  }

  // The middle of a few meters of trail, so the camera does not jerk at each bend of the line.
  middle(s) {
    let x = 0, z = 0, n = 0;
    const r = clamp(min(s, this.length - s), 0, 3);
    for (let k = -3; k <= 3; k++) { const p = this.at(s + r * k / 3); x += p.x; z += p.z; n++; }
    return { x: x / n, z: z / n };
  }

  eye(s) {
    const i = min(this.height.length - 2, floor(clamp(s, 0, this.length))), f = clamp(s - i);
    return { ...this.middle(s), y: this.height[i] * (1 - f) + this.height[i + 1] * f + EYE };
  }

  nearest(x, z) {
    let best = { gap: Infinity, s: 0 };
    for (let i = 1; i < this.spots.length; i++) {
      const a = this.spots[i - 1], b = this.spots[i], vx = b.x - a.x, vz = b.z - a.z, f = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1));
      const gap = hypot(x - a.x - vx * f, z - a.z - vz * f);
      if (gap < best.gap) best = { gap, s: a.s + (b.s - a.s) * f };
    }
    return best;
  }
}

// Is a point in sight from the eye?
export function sees(ground, eye, p, spare = 0.002) {
  const dx = p.x - eye.x, dz = p.z - eye.z, far = hypot(dx, dz), rise = (p.y - eye.y - far * far / BEND) / far;
  for (let d = 4; d < far - max(30, far * 0.02); d += max(2, d * 0.006)) {
    if ((ground.at(eye.x + dx / far * d, eye.z + dz / far * d) - eye.y - d * d / BEND) / d > rise + spare) return false;
  }
  return true;
}

// Where to look on the walk. A walker looks ahead, but on this trail the rock ahead is often a few steps away, so the
// view turns toward the open side. The turns are spread along the whole walk to keep them slow.
export function outlook(walk, ground) {
  const STEP = 2, TURN = 10, BIAS = Math.PI / 180, n = Math.floor(walk.length / STEP) + 1, m = 360 / TURN;
  const cost = new Float64Array(n * m);
  for (let i = 0; i < n; i++) {
    const s = min(i * STEP, walk.length - 14), p = walk.eye(i * STEP), a = walk.at(max(0, s - 3)), b = walk.at(s + 14), on = Math.atan2(b.x - a.x, a.z - b.z);
    const far = Array.from({ length: m }, (_, k) => {
      const x = Math.sin(k * TURN * BIAS), z = -Math.cos(k * TURN * BIAS);
      let d = 1.5;
      while (d < 1500 && ground.at(p.x + x * d, p.z + z * d) < p.y - 0.04 * d) d *= 1.12;
      return Math.log(d);
    });
    for (let k = 0; k < m; k++) {
      const off = Math.abs(Math.atan2(Math.sin(k * TURN * BIAS - on), Math.cos(k * TURN * BIAS - on)));
      cost[i * m + k] = off * off * 1.1 - (far[k] * 2 + far[(k + 1) % m] + far[(k + m - 1) % m] + (far[(k + 2) % m] + far[(k + m - 2) % m]) / 2) * 0.22;
    }
  }
  // The cheapest way through all the places, where a turn of 10 degrees in 2 m has a price.
  const best = cost.slice(0, m), from = new Int16Array(n * m);
  for (let i = 1; i < n; i++) {
    const last = best.slice();
    for (let k = 0; k < m; k++) {
      let low = Infinity;
      for (let t = -3; t <= 3; t++) { const j = (k + t + m) % m, c = last[j] + t * t * 0.9; if (c < low) { low = c; from[i * m + k] = j; } }
      best[k] = low + cost[i * m + k];
    }
  }
  let k = best.indexOf(min(...best));
  const yaw = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { yaw[i] = k * TURN * BIAS; if (i) k = from[i * m + k]; }
  for (let i = 1; i < n; i++) while (Math.abs(yaw[i] - yaw[i - 1]) > Math.PI) yaw[i] += yaw[i] < yaw[i - 1] ? 2 * Math.PI : -2 * Math.PI;
  const calm = yaw.map((_, i) => { let sum = 0, w = 0; for (let j = max(0, i - 14); j <= min(n - 1, i + 14); j++) { const g = Math.exp(-(((j - i) / 6) ** 2)); sum += yaw[j] * g; w += g; } return sum / w; });
  return (s) => { const t = min(n - 1.001, max(0, s / STEP)), i = Math.floor(t); return calm[i] + (calm[i + 1] - calm[i]) * (t - i); };
}

// Square meters of ground in sight within 8 km, counted along 1,440 directions.
export function areaFrom(ground, eye) {
  let sum = 0;
  for (let i = 0; i < 1440; i++) {
    const a = (i + 0.5) / 720 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    let top = -Infinity;
    for (let d = 1, wide = 2; d < REACH; d += wide) {
      wide = max(1.5, d * 0.003);
      const t = (ground.at(eye.x + c * d, eye.z + s * d) - eye.y - d * d / BEND) / d;
      if (t >= top) { top = t; sum += d * wide; }
    }
  }
  return sum * Math.PI / 720;
}
