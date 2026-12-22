// Each key is a moment in the tour: seconds, years ago, yaw, pitch, distance, then the time solid
// (0 to 1), the camera target in grid cells and the lifted block (0 to 1). The page glides between them.
const keys = [
  [0, -76, 182, 47, .34, 0, 60, 400, 0],
  [10, -76, 190, 42, .74, 0, 20, 160, 0],
  [18, -76, 196, 42, 1.30, 0, 0, 0, 0],
  [20, 35000, 196, 42, 1.30, 0, 0, 0, 0],
  [35, 18500, 204, 38, .84, 0, 0, -90, 0],
  [42, 18200, 169, 38, .052, 0, 208, 890, 0],
  [47, 18200, 179, 46, .080, 0, 200, 920, 0],
  [50, 18199.25, 186, 47, .165, 0, 135, 985, 0],
  [52, 18199, 186, 47, .18, 0, 135, 985, 0],
  [60, 15000, 192, 44, .90, 0, 0, -90, 0],
  [65, 11600, 192, 44, .90, 0, 0, -90, 0],
  [70, -76, 192, 42, .90, 0, 0, -90, 0],
  [75, 18500, 200, 17, .96, 0, 0, 0, 1],
  [82, 18500, 222, 16, .92, 0, 0, 0, 1],
  [90, -76, 236, 18, .92, 0, 0, 0, 1],
  [94, -76, 232, 26, .98, 0, 0, 0, 0],
  [104, -76, 210, 20, 1, 1, 0, 0, 0],
  [110, -76, 240, 20, 1, 1, 0, 0, 0]
];

export const LENGTH = keys.at(-1)[0];
// Still views for readers who turned motion off.
export const stills = [110, 104, 90, 82, 70, 65, 60, 52, 47, 42, 35, 20, 18, 10, 0];

export const presets = {
  lake: { yaw: 200, pitch: 37, dist: .66, dx: -10, dy: -110, lift: 0, raise: 0 },
  view: { yaw: 180, pitch: 89.999, dist: 1.02, dx: 0, dy: 0, lift: 0, raise: 0 },
  weight: { yaw: 208, pitch: 17, dist: .94, dx: 0, dy: 0, lift: 0, raise: 1 },
  deep: { yaw: 216, pitch: 22, dist: .99, dx: 0, dy: 0, lift: 1, raise: 0 }
};

export function ease(t) {
  return t * t * (3 - 2 * t);
}

export function fly(from, to, t) {
  const shot = {};
  for (const key of Object.keys(to)) {
    let delta = to[key] - from[key];
    if (key === "yaw") delta -= 360 * Math.round(delta / 360);
    shot[key] = from[key] + ease(t) * delta;
  }
  // Cover distance evenly. Going from 1,000 km to 50 km in equal steps would rush the landing.
  if (from.dist > 0 && to.dist > 0) shot.dist = from.dist * (to.dist / from.dist) ** ease(t);
  return shot;
}

export function tourShot(seconds) {
  const time = Math.min(LENGTH, Math.max(0, seconds));
  const i = Math.max(1, keys.findIndex(k => k[0] >= time));
  const a = keys[i - 1], b = keys[i];
  const u = ease((time - a[0]) / (b[0] - a[0]));
  const [, age, yaw, pitch, dist, lift, dx, dy, raise] = a.map((v, j) => j === 4 ? v * (b[j] / v) ** u : v + u * (b[j] - v));
  return { age, shot: { yaw, pitch, dist, lift, dx, dy, raise } };
}
