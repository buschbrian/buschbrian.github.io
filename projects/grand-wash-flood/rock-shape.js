// The shape of the cliffs without any drawing code, so that a worker can use it too. rock.js draws the same beds.
// Bed heights are in meters in the trailhead's frame: x east, y north, z above 1600 m, from 481000 E 4235000 N.
const { min, max, hypot, floor, abs } = Math;
export const TILT = [0.1136, 0.0766], // meters down for each meter east and north
  TOPS = { wingate: 108, kayenta: 215, navajo: 480 };

// The same joints, ledges and crossbeds as real shape, for walls close to the camera. Matches the shader's height, without its fine parts.
const fr = (v) => v - floor(v);
export const gh = (x, y) => {
    let a = fr(x * 0.1031),
      b = fr(y * 0.1031),
      c = a;
    const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    return fr((a + d + b + d) * (c + d));
  },
  gn = (x, y) => {
    const i = floor(x),
      j = floor(y);
    let f = x - i,
      g = y - j;
    f = f * f * (3 - 2 * f);
    g = g * g * (3 - 2 * g);
    return (gh(i, j) * (1 - f) + gh(i + 1, j) * f) * (1 - g) + (gh(i, j + 1) * (1 - f) + gh(i + 1, j + 1) * f) * g;
  },
  st = (a, b, v) => {
    const t = min(1, max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  },
  gn3 = (x, y, z) => {
    const i = floor(z),
      f = st(0, 1, z - i);
    return gn(x + i * 37, y + i * 17) * (1 - f) + gn(x + (i + 1) * 37, y + (i + 1) * 17) * f;
  };
const joint = (x, y, z, nx, ny, dx, dy, gap, seed) => {
  const t =
      (x * dx + y * dy) / gap +
      (gn(x * 0.021 + seed, y * 0.021 + seed) - 0.5) * 0.9 +
      (gn(z * 0.09 + seed, seed) - 0.5) * 0.1,
    i = floor(t),
    d = (t - i - 0.5 - 0.6 * (gh(i, seed) - 0.5)) * gap,
    see = 1 - st(0.7, 0.93, abs(nx * dx + ny * dy) / max(hypot(nx, ny), 0.05)),
    k = st(-0.12, 0.12, d);
  return (gh(i, seed + 5) * (1 - k) + gh(i + 1, seed + 5) * k - 0.5) * see;
};
export function relief(x, y, z, nx, ny, off) {
  const b = z + TILT[0] * (x + off[0]) + TILT[1] * (y + off[1]) + (gn(x * 0.012, y * 0.012) - 0.5) * 3,
    wg = 1 - st(-1.5, 1.5, b - TOPS.wingate + (gn(x * 0.035, y * 0.035) - 0.5) * 4),
    nv = st(-2, 2, b - TOPS.kayenta + (gn(x * 0.03 + 9, y * 0.03 + 9) - 0.5) * 5),
    ka = 1 - wg - nv,
    j = joint(x, y, z, nx, ny, 0.97, 0.24, 11, 3) + joint(x, y, z, nx, ny, -0.42, 0.91, 15, 8);
  let h = j * (0.75 * wg + 0.45 * ka + 0.7 * nv);
  if (ka > 0.01) {
    const k = b * 0.4 + (gn(b * 0.16, 3) - 0.5) * 2.2 + (gn(x * 0.014 + 5, y * 0.014 + 5) - 0.5) * 1.3,
      i = floor(k),
      e = st(0, 0.12, k - i);
    h += ka * 1.1 * (gh(i - 1, 31) * (1 - e) + gh(i, 31) * e - 0.5);
  }
  if (nv > 0.01) {
    const k = b / 14 + (gn(x * 0.009 + 6, y * 0.009 + 6) - 0.5) * 1.1;
    h -= nv * 0.35 * (1 - st(0, 0.07, k - floor(k)));
  }
  return h + (gn3(x * 0.11 + 5, y * 0.11 + 5, b * 0.085) - 0.5) * 0.9;
}

