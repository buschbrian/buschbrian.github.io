// The ground as numbers, with no drawing. Scene meters: x east, y up, z south, from ORIGIN in UTM zone 12N.
import { skyMatrix, horizontal } from "../where-utah-gets-dark/astro.js";

export const ORIGIN = [622000, 4259000];
export const FEET = 1 / 0.3048;
const smooth = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

// save_grid in pipeline/build.py stores each cell as the error of a guess from its neighbors.
export function unpack(bytes, cols, rows) {
  const n = cols * rows;
  if (bytes.length !== n * 2) throw new Error("Incomplete elevation grid");
  const out = new Int32Array(n), down = new Int32Array(cols);
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0, across = 0; c < cols; c++, i++) {
      const code = bytes[i] << 8 | bytes[n + i];
      down[c] += code >>> 1 ^ -(code & 1);
      across += down[c];
      out[i] = across;
    }
  }
  return out;
}

export class Grid {
  constructor(info, bytes, margin, origin = ORIGIN) {
    const whole = unpack(bytes, info.cols, info.rows);
    this.z = new Float32Array(whole.length);
    for (let i = 0; i < whole.length; i++) this.z[i] = info.base + whole[i] * info.unit;
    Object.assign(this, { cols: info.cols, rows: info.rows, step: info.step, margin });
    this.left = info.west - origin[0];
    this.top = origin[1] - info.north;
    this.width = info.cols * info.step;
    this.height = info.rows * info.step;
  }

  // 1 inside, falling to 0 at the border, so two grids meet without a step.
  weight(x, z) {
    const edge = Math.min(x - this.left, z - this.top, this.left + this.width - x, this.top + this.height - z);
    return smooth(edge / this.margin);
  }

  at(x, z) {
    const u = Math.min(this.cols - 1.001, Math.max(0, (x - this.left) / this.step - 0.5));
    const v = Math.min(this.rows - 1.001, Math.max(0, (z - this.top) / this.step - 0.5));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * this.cols + i, d = this.z;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + this.cols] * (1 - a) + d[k + this.cols + 1] * a) * b;
  }
}

// Grids from coarse to fine. The finest grid that covers a point wins.
export class Ground {
  constructor(grids) { this.grids = grids; }

  at(x, z) {
    let h = this.grids[0].at(x, z);
    for (let i = 1; i < this.grids.length; i++) {
      const w = this.grids[i].weight(x, z);
      if (w > 0) h += (this.grids[i].at(x, z) - h) * w;
    }
    return h;
  }

  slope(x, z, d = 1) {
    return Math.atan(Math.hypot(this.at(x + d, z) - this.at(x - d, z), this.at(x, z + d) - this.at(x, z - d)) / (2 * d)) * 180 / Math.PI;
  }

  // The lowest ground inside a circle, on the finest grid when it covers the whole circle.
  lowest(x, z, reach = 50) {
    const fine = this.grids[this.grids.length - 1];
    const inside = x - reach > fine.left && z - reach > fine.top && x + reach < fine.left + fine.width && z + reach < fine.top + fine.height;
    const step = inside ? fine.step : Math.max(4, fine.step);
    const cx = Math.floor((x - fine.left) / step), cz = Math.floor((z - fine.top) / step), r = Math.round(reach / step);
    let best = { y: Infinity, x, z };
    for (let j = -r; j <= r; j++) {
      const half = Math.floor(Math.sqrt(r * r - j * j));
      for (let i = -half; i <= half; i++) {
        const px = fine.left + (cx + i + 0.5) * step, pz = fine.top + (cz + j + 0.5) * step;
        const y = inside ? fine.z[(cz + j) * fine.cols + cx + i] : this.at(px, pz);
        if (y < best.y) best = { y, x: px, z: pz };
      }
    }
    return { ...best, drop: this.at(x, z) - best.y };
  }

  // Where a ray first meets the ground, or null.
  hit(o, d, far = 120000) {
    let t = 0, before = 0;
    for (let n = 0; n < 900 && t < far; n++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const gap = y - this.at(x, z);
      if (gap < 0) {
        let a = before, b = t;
        for (let i = 0; i < 14; i++) {
          const m = (a + b) / 2;
          if (o.y + d.y * m < this.at(o.x + d.x * m, o.z + d.z * m)) b = m;
          else a = m;
        }
        return { x: o.x + d.x * b, y: o.y + d.y * b, z: o.z + d.z * b, t: b };
      }
      if (y > 4200 && d.y >= 0) return null;
      before = t;
      t += Math.max(0.35 + t * 0.0012, Math.min(gap * 0.3, 40 + t * 0.02));
    }
    return null;
  }
}

// Where the Sun stands. Azimuth is clockwise from true north, and both angles are in degrees.
export function sunAt(ms, lat = 38.55, lon = -109.65) {
  const n = ms / 86400000 + 2440587.5 - 2451545, rad = Math.PI / 180;
  const g = (357.528 + 0.9856003 * n) * rad;
  const l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = 23.439 * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / rad, dec = Math.asin(Math.sin(e) * Math.sin(l)) / rad;
  // The formulas give the position for the date. skyMatrix wants J2000, and the difference, about 0.4 degrees, is not visible here.
  return horizontal(skyMatrix(ms, lat, lon), ra, dec);
}

export const feet = (m) => Math.round(m * FEET);
