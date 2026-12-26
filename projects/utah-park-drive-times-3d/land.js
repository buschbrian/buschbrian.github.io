// The shape of the land in hours. Each cell of the time grid gets two smooth numbers: its ring (1 to 20) and its
// distance in km from the place where the land ends. The shader cuts the steps from them, so an edge is a clean line
// between cells. No edge moves by more than about one cell.
import * as THREE from "three";
import { data2d, halves } from "/projects/lake-bonneville/grids.js";
import { STEP } from "./model.js";

export const RINGS = 20, PAD = [1088, 960], LODS = 6, FAR = 120;
// The Utah boundary (UGRC) in the projection of the grid, km.
const UTAH = [-44.4, 223.5, -99.4, 223.3, -154.4, 223.6, -168.3, 224.5, -168.8, 193.8, -170.1, 144.8, -171.4, 95.8, -172.7, 46.8, -174.0, -6.3, -175.4, -59.5, -176.7, -112.7, -178.0, -165.8, -178.8, -204.1, -179.5, -242.4, -180.0, -248.8, -180.5, -266.6, -181.1, -299.6, -181.7, -332.6, -130.3, -333.5, -78.9, -334.2, -27.5, -334.5, 23.9, -334.5, 75.3, -334.2, 121.3, -333.3, 133.8, -333.1, 135.7, -333.8, 177.8, -332.9, 219.9, -331.8, 261.9, -330.5, 260.6, -290.2, 260.2, -267.7, 259.0, -234.6, 257.9, -201.4, 255.9, -188.0, 254.4, -139.2, 254.3, -121.3, 253.5, -91.6, 252.0, -43.3, 250.4, 5.0, 248.8, 53.4, 248.4, 72.1, 246.8, 115.8, 231.5, 115.5, 188.0, 113.8, 144.4, 112.5, 112.1, 112.1, 79.8, 111.8, 79.2, 167.9, 78.6, 223.9, 32.9, 223.3, -12.7, 223.0, -14.3, 223.5, -44.4, 223.5];
export const boundary = [];
for (let i = 0; i < UTAH.length; i += 2) boundary.push([UTAH[i], UTAH[i + 1]]);

// The index of the nearest cell where mask is 1, and the distance to it. Two sweeps over the grid.
function nearest(mask, w, h) {
  const n = w * h, near = new Int32Array(n).fill(-1), far = new Float32Array(n).fill(1e9);
  for (let i = 0; i < n; i++) if (mask[i]) { near[i] = i; far[i] = 0; }
  const look = (i, c, r, j) => {
    const k = near[j];
    if (k < 0) return;
    const kr = k / w | 0, dx = k - kr * w - c, dy = kr - r, d = dx * dx + dy * dy;
    if (d < far[i]) { far[i] = d; near[i] = k; }
  };
  for (const back of [false, true]) for (let a = 0; a < h; a++) {
    const r = back ? h - 1 - a : a, up = back ? w : -w, edge = back ? h - 1 : 0;
    for (let b = 0; b < w; b++) {
      const c = back ? w - 1 - b : b, i = r * w + c;
      if (r !== edge) {
        look(i, c, r, i + up);
        if (c) look(i, c, r, i + up - 1);
        if (c < w - 1) look(i, c, r, i + up + 1);
      }
      if (b) look(i, c, r, back ? i + 1 : i - 1);
    }
    for (let b = w - 2; b >= 0; b--) {
      const c = back ? w - 1 - b : b;
      look(r * w + c, c, r, r * w + c + (back ? -1 : 1));
    }
  }
  return [near, far];
}

function blur(values, w, h, times) {
  const other = new Float32Array(values.length);
  for (; times--;) {
    for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) other[i] = (values[c ? i - 1 : i] + 2 * values[i] + values[c < w - 1 ? i + 1 : i]) / 4;
    for (let r = 0, i = 0; r < h; r++) {
      const n = r ? w : 0, s = r < h - 1 ? w : 0;
      for (let c = 0; c < w; c++, i++) values[i] = (other[i - n] + 2 * other[i] + other[i + s]) / 4;
    }
  }
  return values;
}

// Islands and holes of a few cells would stand as poles and wells, so they join the land around them.
const SPECK = 14;
function tidy(mask, w, h) {
  const seen = new Uint8Array(mask.length), queue = new Int32Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (seen[i]) continue;
    let a = 0, b = 1;
    queue[0] = i;
    seen[i] = 1;
    while (a < b) {
      const j = queue[a++], c = j % w;
      for (const k of [c ? j - 1 : -1, c < w - 1 ? j + 1 : -1, j - w, j + w]) if (k >= 0 && k < mask.length && !seen[k] && mask[k] === mask[i]) { seen[k] = 1; queue[b++] = k; }
    }
    if (b < SPECK) for (let j = 0; j < b; j++) mask[queue[j]] = 2 + mask[i];
  }
  for (let i = 0; i < mask.length; i++) if (mask[i] > 1) mask[i] = 3 - mask[i];
}

// ring[i]: 1 to 20, or 0 where the drive is longer than five hours.
function smooth(ring, w, h) {
  const n = w * h, mask = new Uint8Array(n), out = new Uint8Array(n);
  const known = ring.map(v => v ? 1 : 0), [near] = nearest(known, w, h);
  mask.set(known);
  tidy(mask, w, h);
  for (let i = 0; i < n; i++) out[i] = 1 - mask[i];
  const [, away] = nearest(mask, w, h), [, inside] = nearest(out, w, h);
  const level = new Float32Array(n), edge = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    level[i] = near[i] < 0 ? RINGS : ring[near[i]];
    edge[i] = Math.max(-FAR, Math.min(FAR, mask[i] ? Math.sqrt(inside[i]) - .5 : .5 - Math.sqrt(away[i])));
  }
  return { level: blur(level, w, h, 2), edge: blur(edge, w, h, 2) };
}

// Smaller copies: averages for soft light, or maxima to skip empty air in the shader.
function copies(source, w, h, k, count, join) {
  const out = [{ data: halves(source), width: w, height: h }];
  let from = source;
  for (let l = 0; l < count; l++) {
    const nw = w >> 1, nh = h >> 1, next = new Float32Array(nw * nh * k);
    for (let r = 0, i = 0; r < nh; r++) for (let c = 0; c < nw; c++) for (let j = 0; j < k; j++, i++) {
      const o = (2 * r * w + 2 * c) * k + j;
      next[i] = join(from[o], from[o + k], from[o + w * k], from[o + w * k + k]);
    }
    [from, w, h] = [next, nw, nh];
    out.push({ data: halves(from), width: w, height: h });
  }
  return out;
}
const mean = (a, b, c, d) => (a + b + c + d) / 4, most = (a, b, c, d) => Math.max(a, b, c, d);
const FORMAT = { 1: THREE.RedFormat, 2: THREE.RGFormat, 4: THREE.RGBAFormat };
function texture(levels, k, peak) {
  const t = data2d(levels[0].data, levels[0].width, levels[0].height, FORMAT[k], THREE.HalfFloatType);
  if (levels.length > 1) t.mipmaps = levels;
  if (peak) { t.minFilter = THREE.NearestMipmapNearestFilter; t.magFilter = THREE.NearestFilter; }
  else if (levels.length > 1) t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
// The highest value in and around each cell, padded so that every smaller copy covers the grid.
function peaks(columns, w, h) {
  const [pw, ph] = PAD, k = columns.length, out = new Float32Array(pw * ph * k).fill(-FAR);
  columns.forEach((v, j) => {
    const across = new Float32Array(w * h);
    for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) across[i] = Math.max(v[c ? i - 1 : i], v[i], v[c < w - 1 ? i + 1 : i]);
    for (let r = 0, i = 0; r < h; r++) {
      const n = r ? w : 0, s = r < h - 1 ? w : 0;
      for (let c = 0; c < w; c++, i++) out[(r * pw + c) * k + j] = Math.max(across[i - n], across[i], across[i + s]) + .02;
    }
  });
  return texture(copies(out, pw, ph, k, LODS, most), k, true);
}
const weave = columns => {
  const k = columns.length, out = new Float32Array(columns[0].length * k);
  columns.forEach((v, j) => { for (let i = 0; i < v.length; i++) out[i * k + j] = v[i]; });
  return out;
};

export function shapes(land) {
  const { w, h, n } = land, ready = new Map();
  // -1 is all five parks, 0 to 4 is one.
  function get(k) {
    if (ready.has(k)) return ready.get(k);
    const ring = new Uint8Array(n), five = land.reach[land.parks.length - 1];
    for (let i = 0; i < n; i++) { const m = k < 0 ? five[i] : land.at(k, i); ring[i] = m === Infinity ? 0 : m / STEP; }
    const { level, edge } = smooth(ring, w, h);
    const shape = { k, level, edge, field: texture(copies(weave([level, edge]), w, h, 2, 6, mean), 2), peak: peaks([level, edge], w, h) };
    ready.set(k, shape);
    return shape;
  }
  // Rings where 1, 2, 3 and 4 parks come into reach, for the colors of the view with all five.
  function counts() {
    return texture([{ data: halves(weave(land.reach.slice(0, 4).map(v => blur(v.map(m => m === Infinity ? RINGS + 2 : m / STEP), w, h, 2)))), width: w, height: h }], 4);
  }
  return { get, counts, all: ready };
}

// Meters become km, with the slope and the height above the ground nearby.
export function relief(meters, w, h) {
  const km = Float32Array.from(meters, m => m / 1000), wide = blur(km.slice(), w, h, 12), out = new Float32Array(w * h * 4);
  for (let r = 0, i = 0; r < h; r++) {
    const n = r ? w : 0, s = r < h - 1 ? w : 0;
    for (let c = 0; c < w; c++, i++) {
      const a = c ? 1 : 0, b = c < w - 1 ? 1 : 0;
      out[4 * i] = km[i];
      out[4 * i + 1] = (km[i + b] - km[i - a]) / (a + b);
      out[4 * i + 2] = (km[i + s] - km[i - n]) / ((n ? 1 : 0) + (s ? 1 : 0));
      out[4 * i + 3] = km[i] - wide[i];
    }
  }
  return { km, ground: texture(copies(out, w, h, 4, 5, mean), 4), peak: peaks([km], w, h) };
}

// The distance to the nearest line, in pixels of a half or a third of a km. One byte for each kind: interstates, highways, the state line and
// the edges of the parks. A distance draws a sharp line at any zoom.
export const LINE_REACH = 2.5;
export function lines(land, kinds, k) {
  const W = land.w * k, H = land.h * k, out = new Uint8Array(W * H * 4), R = LINE_REACH * k;
  kinds.forEach((set, j) => {
    for (const line of set) for (let i = 2; i < line.length; i += 2) {
      const ax = (line[i - 2] - land.x0) * k, ay = (land.ytop - line[i - 1]) * k, dx = (line[i] - land.x0) * k - ax, dy = (land.ytop - line[i + 1]) * k - ay, long = dx * dx + dy * dy || 1e-9;
      const c0 = Math.max(0, Math.floor(Math.min(ax, ax + dx) - R)), c1 = Math.min(W - 1, Math.ceil(Math.max(ax, ax + dx) + R));
      const r0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - R)), r1 = Math.min(H - 1, Math.ceil(Math.max(ay, ay + dy) + R));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const x = c + .5 - ax, y = r + .5 - ay, t = Math.max(0, Math.min(1, (x * dx + y * dy) / long)), d = (x - t * dx) ** 2 + (y - t * dy) ** 2;
        if (d >= R * R) continue;
        const v = 255 * (1 - Math.sqrt(d) / R), o = 4 * (r * W + c) + j;
        if (v > out[o]) out[o] = v;
      }
    }
  });
  return data2d(out, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
}
