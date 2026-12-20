// Time, age, yaw, pitch, distance, lift and grid offsets follow the C++ camera.
const keys = [
  [0, -76, 184, 60, .36, 0, 70, 410],
  [10, -76, 190, 48, .78, 0, 30, 200],
  [18, -76, 195, 48, 1.55, 0, 0, 0],
  [20, 35000, 195, 48, 1.55, 0, 0, 0],
  [35, 18500, 202, 48, 1, 0, 0, -155],
  [42, 18200, 184, 66, .29, 0, 190, 870],
  [47, 18200, 184, 66, .29, 0, 190, 870],
  [52, 18199, 188, 58, .66, 0, 120, 560],
  [60, 15000, 192, 53, 1.04, 0, 0, -130],
  [65, 11600, 192, 53, 1.04, 0, 0, -130],
  [70, -76, 192, 53, 1.04, 0, 0, -130],
  [85, -76, 210, 20, 1, 1, 0, 0],
  [90, -76, 240, 20, 1, 1, 0, 0]
];

export const presets = {
  lake: { yaw: 195, pitch: 49, dist: .80, dx: -48, dy: -75, lift: 0, surround: 0 },
  view: { yaw: 180, pitch: 89.999, dist: .99, dx: -48, dy: 10, lift: 0, surround: 0 },
  deep: { yaw: 216, pitch: 22, dist: .99, dx: 0, dy: 0, lift: 1, surround: 1 }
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
  return shot;
}

export function tourShot(seconds) {
  const time = Math.min(90, Math.max(0, seconds));
  const i = Math.max(1, keys.findIndex(k => k[0] >= time));
  const a = keys[i - 1], b = keys[i];
  const u = ease((time - a[0]) / (b[0] - a[0]));
  const [, age, yaw, pitch, dist, lift, dx, dy] = a.map((v, j) => v + u * (b[j] - v));
  return { age, shot: { yaw, pitch, dist, lift, dx, dy, surround: 1 } };
}
