// What the page knows about the river line: levels, horizons, the ground you can walk on, and the walls.
import { Reader } from "./data.js";
const { min, max, floor, hypot } = Math;
const clamp = (v, a, b) => min(b, max(a, v));

export class River {
  constructor(info, data) {
    const r = new Reader(data), { n, hor, off } = info;
    Object.assign(this, { info, n, count: hor, last: info.last });   // last: where the walk ends
    const p = r.u16(n, 3);
    this.horizon = r.u8(hor, 180);     // half degrees, every 2 degrees of azimuth from north
    this.roof = r.u8(hor, 180);        // the top of the opening, less than 90 degrees under an overhang
    this.ground = r.u8(n, off);        // 4 cm steps from 1.2 m below the water. 255: rock
    this.wide = r.u16(n, 1);
    this.high = r.u16(n / 2, 1);
    this.way = Float32Array.from(r.u8(n, 1), (v) => (v - 128) / 8);   // a clear way beside the line, in meters to the left
    this.open = r.u8(hor, 1);
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.level = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = p[3 * i] / 20; this.z[i] = -p[3 * i + 1] / 20; this.level[i] = p[3 * i + 2] / 100; }
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    const w = 3;
    for (let i = 0; i < n; i++) {
      const a = max(0, i - w), b = min(n - 1, i + w), x = this.x[b] - this.x[a], z = this.z[b] - this.z[a], l = hypot(x, z) || 1;
      this.tx[i] = x / l; this.tz[i] = z / l;
    }
    this.places = info.places;
  }
  at(list, k) { k = clamp(k, 0, this.n - 1.001); const i = floor(k), f = k - i; return list[i] * (1 - f) + list[i + 1] * f; }
  // The nearest place on the line, looking near k first.
  nearest(x, z, k = null) {
    let best = 0, d = Infinity;
    const a = k === null ? 0 : max(0, floor(k) - 30), b = k === null ? this.n : min(this.n, floor(k) + 30);
    for (let i = a; i < b; i++) { const q = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (q < d) { d = q; best = i; } }
    const i = clamp(best, 0, this.n - 1), along = clamp(((x - this.x[i]) * this.tx[i] + (z - this.z[i]) * this.tz[i]) / 2, -0.5, 0.5);
    return { k: clamp(i + along, 0, this.n - 1.001), side: (x - this.x[i]) * this.tz[i] - (z - this.z[i]) * this.tx[i] };
  }
  // Height of the ground above the water, or null in the rock. side is positive to the left, looking upstream.
  floor(k, side) {
    const { off } = this.info, u = side + (off - 1) / 2;
    if (u < 0 || u > off - 1.001) return null;
    const i = floor(clamp(k, 0, this.n - 1.001)), j = floor(u), f = clamp(k - i, 0, 1), g = u - j;
    let sum = 0, w = 0;
    for (const [a, b, q] of [[i, j, (1 - f) * (1 - g)], [i, j + 1, (1 - f) * g], [i + 1, j, f * (1 - g)], [i + 1, j + 1, f * g]]) {
      const v = this.ground[a * off + b];
      if (v < 255) { sum += v * q; w += q; }
    }
    return w > 0.6 ? sum / w * 0.04 - 1.2 : null;
  }
  // Whether the sky is open in a direction, in degrees, from the water at a place. i: every second station.
  sees(i, az, alt) {
    const a = az / 2, j = floor(a) % 180, f = a - floor(a), o = i * 180, p = (j + 1) % 180;
    return alt > (this.horizon[o + j] * (1 - f) + this.horizon[o + p] * f) / 2 && alt < (this.roof[o + j] * (1 - f) + this.roof[o + p] * f) / 2 + 0.01;
  }
  mile(k) {
    const p = this.places;
    let i = 0;
    while (i < p.length - 2 && k > p[i + 1].k) i++;
    return p[i].mi + (k - p[i].k) / (p[i + 1].k - p[i].k) * (p[i + 1].mi - p[i].mi);
  }
}
