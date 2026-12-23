import { unpack } from "/projects/lake-bonneville/model.js";
import { radiusOf, spread } from "./vessels.js";

const VERSION = "1";
const DAY = "/projects/30-day-map-challenge-explorer/assets/explore/day01.json?reservoirs=" + VERSION;
const file = name => new URL("./data/" + name + "?v=" + VERSION, import.meta.url);
export const FT = .3048;

export const REGIONS = {
  17: { name: "Columbia and the Northwest coast", short: "Columbia and Northwest", at: [-545, 560] },
  18: { name: "California", short: "California", at: [-790, -190] },
  16: { name: "Great Basin", short: "Great Basin", at: [-395, -10] },
  14: { name: "Upper Colorado River", short: "Upper Colorado", at: [255, -110] },
  15: { name: "Lower Colorado River", short: "Lower Colorado", at: [-40, -560] }
};
// These lakes cross a state line, and the data gives each one a single point.
export const SHARED = {
  "Lake Mead": "Nevada and Arizona", "Lake Mohave": "Nevada and Arizona", "Lake Powell": "Utah and Arizona", "Flaming Gorge": "Utah and Wyoming",
  "Lake Tahoe": "California and Nevada", "Topaz Lake": "California and Nevada", "Bear Lake": "Idaho and Utah", "Navajo Reservoir": "New Mexico and Colorado",
  "Palisades Reservoir": "Idaho and Wyoming", "Hells Canyon Reservoir": "Idaho and Oregon", "Cabinet Gorge Reservoir": "Idaho and Montana",
  "Lake Wallula": "Washington and Oregon", "Lake Umatilla": "Washington and Oregon", "Lake Celilo": "Washington and Oregon"
};
export const STATES = { WA: "Washington", OR: "Oregon", CA: "California", NV: "Nevada", ID: "Idaho", MT: "Montana", WY: "Wyoming", UT: "Utah", CO: "Colorado", AZ: "Arizona", NM: "New Mexico" };

async function get(url, as = "arrayBuffer") {
  const response = await fetch(url);
  if (!response.ok) throw Error(url + " " + response.status);
  return response[as]();
}
async function grid(name, cols, rows) {
  const packed = new Response((await get(file(name), "blob")).stream().pipeThrough(new DecompressionStream("gzip")));
  return unpack(new Uint8Array(await packed.arrayBuffer()), cols, rows);
}
export const picture = async name => createImageBitmap(await get(file(name), "blob"), { colorSpaceConversion: "none", premultiplyAlpha: "none" });

// A reservoir shows its own month. Between two months it moves from one to the other, but only
// when both were reported, so a gap stays a gap.
export function valueAt(series, month) {
  const k = Math.min(series.length - 1, Math.floor(month + 1e-6)), t = month - k;
  const a = series[k], b = series[Math.min(series.length - 1, k + 1)];
  if (t < 1e-3) return a;
  return a == null || b == null ? null : a + (b - a) * t;
}

function sum(list) {
  const cap = list.reduce((s, r) => s + r.cap, 0);
  return { cap, series: list[0].series.map((_, k) => list.reduce((s, r) => s + r.series[k], 0)), count: list.length };
}

export function prepare(day) {
  const twice = new Set(), seen = new Set();
  for (const { n } of day.res) (seen.has(n) ? twice : seen).add(n);
  const reservoirs = day.res.map((r, i) => ({ i, name: r.n, x: r.x, y: r.y, cap: r.cap, series: r.m, region: r.r, state: r.s,
    label: twice.has(r.n) ? `${r.n}, ${STATES[r.s]}` : r.n, r: radiusOf(r.cap), whole: !r.m.includes(null) }));
  spread(reservoirs).forEach((at, i) => { reservoirs[i].stand = at; });
  // Totals use only the reservoirs with all eleven months, so the group never changes.
  const whole = reservoirs.filter(r => r.whole);
  const regions = Object.entries(REGIONS).map(([code, region]) => ({ code, ...region, ...sum(whole.filter(r => r.region === code)) }));
  return { months: day.months, reservoirs, whole, regions, all: { name: "All five river regions", ...sum(whole) } };
}

export async function loadWest() {
  const [day, scene] = await Promise.all([get(DAY, "json"), get(file("scene.json"), "json")]);
  const [, , cols, rows] = scene.west.frame;
  const [ground, light, lines, regions] = await Promise.all([grid("west.gz", cols, rows), picture("west-light.webp"), picture("west-lines.webp"), picture("west-regions.webp")]);
  return { ...prepare(day), ...scene, ground, pictures: { light, lines, regions } };
}

// Heights are stored in quarter meters under the full lake and in whole meters above it.
export function metersOf(code, { zero, knee }) {
  const under = (knee - zero) * 4;
  return code <= under ? zero + code / 4 : knee + code - under;
}

// Every cell that the full lake can reach from the dam. Low ground below the dam stays dry.
export function reachOf(heights, info, full) {
  const { cols, rows, seed: [c0, r0] } = info, out = new Uint8Array(cols * rows), stack = [r0 * cols + c0];
  out[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop(), c = i % cols, r = (i - c) / cols;
    for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
      for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
        const j = y * cols + x;
        if (!out[j] && heights[j] <= full) { out[j] = 1; stack.push(j); }
      }
    }
  }
  return out;
}

export async function loadLake(name, info) {
  const [codes, light] = await Promise.all([grid(name + ".gz", info.cols, info.rows), picture(name + "-light.webp")]);
  const heights = new Float32Array(codes.length);
  for (let i = 0; i < heights.length; i++) heights[i] = metersOf(codes[i], info);
  return { name, info, heights, light, reach: reachOf(heights, info, info.full * FT + info.datum) };
}

// Read a table of [feet, acre-feet, acres] at any level.
export function curveAt(curve, feet, column) {
  let k = 0;
  while (k < curve.length - 2 && feet > curve[k + 1][0]) k++;
  const a = curve[k], b = curve[k + 1], t = Math.min(1, Math.max(0, (feet - a[0]) / (b[0] - a[0])));
  return a[column] + (b[column] - a[column]) * t;
}
