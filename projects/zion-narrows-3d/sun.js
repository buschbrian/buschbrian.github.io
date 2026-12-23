// Where the sun is over the Narrows, and the light that the rock passes on.
import { fromMountain } from "../where-utah-gets-dark/astro.js";
const RAD = Math.PI / 180, DAY = 86400000;
export const LAT = 37.297, LON = -112.948;
const { sin, cos, asin, atan2, exp, min, max } = Math;

// Angles in degrees. ha is the hour angle: 0 when the sun is due south, negative in the morning.
export function sunAt(ms) {
  const n = ms / DAY + 2440587.5 - 2451545, g = (357.528 + 0.9856003 * n) * RAD;
  const l = (280.46 + 0.9856474 * n + 1.915 * sin(g) + 0.02 * sin(2 * g)) * RAD, e = (23.439 - 0.0000004 * n) * RAD;
  const ra = atan2(cos(e) * sin(l), cos(l)), dec = asin(sin(e) * sin(l));
  let h = ((280.46061837 + 360.98564736629 * n + LON) * RAD - ra) % (2 * Math.PI);
  if (h > Math.PI) h -= 2 * Math.PI;
  if (h < -Math.PI) h += 2 * Math.PI;
  const f = LAT * RAD, up = sin(f) * sin(dec) + cos(f) * cos(dec) * cos(h);
  const east = -cos(dec) * sin(h), north = cos(f) * sin(dec) - sin(f) * cos(dec) * cos(h);
  return { dec: dec / RAD, ha: h / RAD, alt: asin(up) / RAD, az: (atan2(east, north) / RAD + 360) % 360, dir: [east, up, -north] };
}
// day: day of the year in 2026, from 1. minutes: after midnight, on the clocks in Zion.
export function timeOf(day, minutes) {
  const d = new Date(Date.UTC(2026, 0, day)), date = d.toISOString().slice(0, 10);
  return fromMountain(date, Math.floor(minutes / 60), minutes % 60);
}
export const dayName = (day) => new Date(Date.UTC(2026, 0, day)).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
export const clock = (m) => { m = Math.round(m); const h = Math.floor(m / 60); return `${(h + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`; };

// Color and strength of the sunlight that comes through the air, and of the blue sky.
export function daylight(alt) {
  const s = max(0.02, sin(max(alt, 0.5) * RAD)), m = 1 / (s + 0.15 * (max(alt, 0.5) + 3.885) ** -1.253), up = min(1, max(0, (alt + 0.9) / 1.8));
  const sun = [0.075, 0.13, 0.26].map((t) => exp(-t * m) * 1.12 * up);
  const day = 1 / (1 + exp(-(alt + 2.6) / 2.1)), low = exp(-(((alt - 0.5) / 7) ** 2));
  const sky = [0.105 + 0.05 * low, 0.150 + 0.005 * low, 0.232 - 0.04 * low].map((v) => v * (0.03 + day * (0.42 + 0.58 * min(1, max(0, alt) / 40))));
  return { sun, sky, day, low: low * day };
}

// Mixes the stored patterns for a sun place. The result has 16 colors: an offset and one for each of 15 weights.
export function makeBounce(table) {
  const { dec, ha, nodes, coef } = table, at = new Map(nodes.map(([d, h], i) => [Math.round((d - dec[0]) / (dec[1] - dec[0])) + "," + h, i]));
  const out = new Float32Array(48), dh = ha[1] - ha[0];
  return (sun) => {
    out.fill(0);
    const u = min(dec.length - 1.001, max(0, (sun.dec - dec[0]) / (dec[1] - dec[0]))), a = Math.floor(u), v = (sun.ha - ha[0]) / dh, b = Math.floor(v);
    let all = 0;
    for (const [i, wi] of [[a, 1 - u + a], [a + 1, u - a]]) for (const [j, wj] of [[b, 1 - v + b], [b + 1, v - b]]) {
      const k = at.get(i + "," + (ha[0] + j * dh)), w = wi * wj;
      if (k === undefined || w <= 0) continue;
      all += w;
      for (let c = 0; c < 48; c++) out[c] += coef[k][c] * w;
    }
    if (all > 0) for (let c = 0; c < 48; c++) out[c] /= all;
    return out;
  };
}
