// What the parts of the trail share about its land: where the canyon's dressing stops, places to cut the ground lower, and how
// much sky the floor sees. The data is in trail_ground.bin.gz (pipeline/pack_trail_ground.py).
import * as THREE from "three";
import { unzip } from "./data.js";
const { min, max, floor, hypot, ceil, sqrt } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v));

// where Grand Wash meets the highway, trail-mouth.js dresses the ground. 0 there, 1 in the canyon, and a soft change between.
// The canyon places no stones, plants or blocks where this is under 1
export const MOUTH = { x: 1160, y: 920, from: 210, to: 250 };
export const outside = (x, y) => {
  const t = cl((hypot(x - MOUTH.x, y - MOUTH.y) - MOUTH.from) / (MOUTH.to - MOUTH.from));
  return t * t * (3 - 2 * t);
};
export const OUTSIDE = `float outside(vec2 p){return smoothstep(${MOUTH.from}.,${MOUTH.to}.,distance(p,vec2(${MOUTH.x}.,${MOUTH.y}.)));}\n`;

// Places where the drawn ground should be lower than the lidar, such as the ends of a culvert. Add to this list when the module
// loads, before any view is built. Each one is { x, y, r, z }: inside r meters the ground is no higher than z, with a soft edge
// 1.5 m wide. T.hAt keeps the lidar height. { hole: true } leaves out every triangle inside r
export const CUTS = [];

let land = null;
export const trailLand = (T) =>
  (land ??= (async () => {
    const b = await unzip("trail_ground.bin.gz"),
      n = new Uint32Array(b, 0, 1)[0],
      H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    let at = 4 + n;
    const take = (k) => new Uint8Array(b, at, (at += k) && k),
      runs = (a, w) => {
        for (let i = 0; i < a.length; i++) if (i % w) a[i] += a[i - 1];
        return a;
      },
      c = H.lay,
      // 33 by 33 for each tile, 2 m apart: 20 times the height above the nearest channel, then how much ground drains through
      lay = runs(take(2 * c * 1089).slice(), 33),
      // 17 by 17 for each tile, 4 m apart: the share of open sky at the ground
      open = runs(take(c * 289).slice(), 17),
      p = take(H.plants * 5),
      two = (o, i) => p[o + 2 * i] + 256 * p[o + 2 * i + 1],
      plants = Array.from({ length: H.plants }, (_, i) => [T.X0 + two(0, i) / 16, T.Y1 - two(2 * H.plants, i) / 16, p[4 * H.plants + i] / 25]),
      s = take(4 * H.walls),
      off = new Int8Array(take(H.walls)),
      walls = new Uint32Array(H.walls),
      [np, nt] = H.seen,
      bits = take(np * ceil(nt / 8)),
      [hx, hy, hw, hh, hs] = H.hills,
      q = take(2 * hw * hh),
      hills = new Float32Array(hw * hh);
    for (let i = 0, k = 0; i < H.walls; i++)
      walls[i] = k += s[i] + (s[H.walls + i] << 8) + (s[2 * H.walls + i] << 16) + s[3 * H.walls + i] * 16777216;
    for (let i = 0; i < hills.length; i++) hills[i] = (((q[i] + (q[hw * hh + i] << 8)) << 16) >> 16) / 5;
    const tileAt = (x, y) => {
        const i = floor((x - T.X0) / T.T),
          j = floor((T.Y1 - y) / T.T);
        return i < 0 || j < 0 || i >= T.NX || j >= T.NY ? -1 : T.slot[j * T.NX + i];
      },
      grid = (a, w, m, x, y) => {
        const t = tileAt(x, y);
        if (t < 0) return -1;
        const u = ((x - T.X0) % T.T) / m,
          v = ((T.Y1 - y) % T.T) / m,
          i = u | 0,
          j = v | 0,
          e = u - i,
          f = v - j,
          k = t * w * w + j * w + i;
        return (a[k] * (1 - e) + a[k + 1] * e) * (1 - f) + (a[k + w] * (1 - e) + a[k + w + 1] * e) * f;
      },
      rills = lay.subarray(c * 1089),
      // the share of open sky at the ground: 1 in the open, about 0.2 in the Narrows
      skyAt = (x, y) => {
        const v = grid(open, 17, 4, x, y);
        return v < 0 ? 1 : v / 255;
      },
      // height above the nearest channel, 12.7 m at most, and how much ground drains through a place, 0 to 1
      upAt = (x, y) => {
        const v = grid(lay, 33, 2, x, y);
        return v < 0 ? 12.7 : v / 20;
      },
      rillAt = (x, y) => max(0, grid(rills, 33, 2, x, y)) / 255,
      seenFrom = (d) => {
        const k = cl(floor(d / 10), 0, np - 1) * ceil(nt / 8);
        return (t) => (bits[k + (t >> 3)] >> (t & 7)) & 1;
      };
    // the same for shaders: float trSky(vec2 p). It needs T.GLSL and T.U
    const cols = ceil(sqrt(c)),
      rows = ceil(c / cols),
      d = new Uint8Array(cols * 17 * rows * 17);
    for (let t = 0; t < c; t++)
      for (let r = 0; r < 17; r++)
        d.set(open.subarray(t * 289 + r * 17, t * 289 + r * 17 + 17), (floor(t / cols) * 17 + r) * cols * 17 + (t % cols) * 17);
    const tex = new THREE.DataTexture(d, cols * 17, rows * 17, THREE.RedFormat);
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const U = { trO: { value: tex } },
      GLSL = `uniform sampler2D trO;float trSky(vec2 p){vec2 f;float s=trSlot(p,f).r-1.;if(s<-.5)return 1.;return texture2D(trO,(vec2(mod(s,${cols}.),floor(s/${cols}.))*17.+.5+f*16.)/vec2(${cols * 17}.,${rows * 17}.)).r;}\n`;
    return { lay, open, plants, walls, off, hills: { x: hx, y: hy, w: hw, h: hh, s: hs, z: hills }, skyAt, upAt, rillAt, seenFrom, U, GLSL };
  })());
