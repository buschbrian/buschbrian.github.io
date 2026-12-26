// Measures every posted run against the ground.   node measure.mjs CACHE
// Reads CACHE/matched.json and the terrain grids. Writes CACHE/measured.json. scale.mjs has the evidence for RADIUS.
import { readFileSync, writeFileSync } from "node:fs";
import { compare, downhill, fallLine, sample, smooth } from "../slope.js";
import { RAD, apart, divide, downward, eachResort, lengthOf, longest, middle, openGrid, posted } from "./lines.mjs";

const RADIUS = 10, FLAT = 5, LEFT = 30, SPACING = 20;
const [cache, only] = process.argv.slice(2), resorts = JSON.parse(readFileSync(`${cache}/matched.json`));
const degrees = tan => Math.atan(tan) / RAD, tan = angle => Math.tan(angle * RAD);

const toPart = ([x, y], line) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
};

// The mean slope of 100 m of a line, for every place that 100 m can start. The heights give the pitch of the posted
// method; the other two come from the slope of the ground and the off angle at each point.
function windows(raw, line, points, step) {
  const k = Math.max(Math.round(100 / step), 1), z = line.map(p => sample(raw, ...p)), out = [];
  for (let i = 0; i + k < line.length; i++) {
    const inside = points.slice(i, i + k + 1), mean = f => inside.reduce((sum, p, j) => sum + f(p) * (j % k ? 1 : .5), 0) / k;
    out.push({ rise: (z[i] - z[i + k]) / (k * step), ground: mean(p => tan(p.slope)), off: middle(inside.map(p => p.off)), at: line[i + (k >> 1)] });
  }
  return out;
}
const top = (list, value) => list.reduce((best, w) => !best || value(w) > value(best) ? w : best, undefined);

// Follows the ground down from the first place near the top that is steep enough to have a clear way down.
function follow(ground, main, parts) {
  const long = lengthOf(main), line = divide(main, Math.max(Math.round(long / 5), 2)), step = long / (line.length - 1);
  const start = line.findIndex(p => downhill(ground, ...p).slope >= FLAT);
  if (start < 0) return null;
  const path = fallLine(ground, ...line[start], { step: 5, length: long - start * step });
  const left = path.findIndex(p => Math.min(...parts.map(part => toPart(p, part))) > LEFT);
  const gone = (path.length - 1) * 5, beside = line[Math.min(line.length - 1, start + Math.round(gone / step))];
  return { start: Math.round(start * step), leaves: left < 0 ? null : left * 5, length: gone, full: gone + 10 > long - start * step, apart: Math.round(apart(path.at(-1), beside)) };
}

function measure(raw, ground, run) {
  const parts = run.parts.map(part => downward(raw, part)), main = longest(raw, parts), all = [], spans = [];
  let up = 0;
  for (const part of parts) {
    const line = posted(part), points = compare(ground, line), step = lengthOf(part) / (line.length - 1), z = line.map(p => sample(raw, ...p));
    points.forEach((p, i) => all.push({ ...p, ...downhill(ground, ...line[i]), at: line[i], z: z[i], metres: step * (i && i < line.length - 1 ? 1 : .5) }));
    // Climbs, without the ups and downs of less than 3 m.
    let low = z[0], high = z[0];
    for (const h of z) { if (h < low) { up += high - low > 3 ? high - low : 0; low = high = h; } else high = Math.max(high, h); }
    up += high - low > 3 ? high - low : 0;
    spans.push(...windows(raw, line, points, step));
  }
  const clear = all.filter(p => p.slope >= FLAT), sum = list => list.reduce((total, p) => total + p.metres, 0);
  const share = limit => clear.length ? sum(clear.filter(p => p.off <= limit)) / sum(clear) : null;
  const best = top(spans, w => Math.abs(w.rise)), steepest = top(spans, w => w.ground), worst = top(all, p => p.slope);
  const east = clear.reduce((s, p) => s + p.dx * p.metres, 0), north = clear.reduce((s, p) => s + p.dy * p.metres, 0);
  // Ways drawn from the bottom to the top. OpenStreetMap asks for the direction of travel.
  const uphill = run.ways.filter((_, i) => sample(raw, ...run.wayLines[i].at(-1)) - sample(raw, ...run.wayLines[i][0]) > 5);
  return {
    index: run.index, name: run.name, rating: run.rating, ways: run.ways, tags: run.tags, uphill,
    posted: { length: run.length_ft * .3048, drop: run.drop_ft * .3048, pitch: run.pitch },
    length: sum(all), drop: Math.max(...all.map(p => p.z)) - Math.min(...all.map(p => p.z)), up,
    pitch: degrees(Math.abs(best.rise)), pitchUp: best.rise < 0, pitchAt: best.at, ground: degrees(best.ground), pitchOff: best.off,
    ground100: degrees(steepest.ground), max: worst.slope, maxAt: worst.at,
    slope: middle(all.map(p => p.slope), all.map(p => p.metres)),
    off: clear.length ? middle(clear.map(p => p.off), clear.map(p => p.metres)) : null, within15: share(15), within30: share(30), clear: sum(clear) / sum(all),
    aspect: clear.length ? (Math.atan2(east, north) / RAD + 360) % 360 : null,
    fall: follow(ground, main, parts), main: lengthOf(main),
    lines: parts.map(part => {
      const n = Math.max(Math.round(lengthOf(part) / SPACING), 1), points = compare(ground, divide(part, 2 * n)).filter((_, i) => i % 2 === 0);
      return { points: part, samples: points.map(p => [Math.round(p.slope * 10) / 10, p.slope >= FLAT ? Math.round(p.off * 10) / 10 : null]) };
    }),
  };
}

if (only) {
  const raw = openGrid(cache, only), ground = smooth(raw, RADIUS), { runs, lifts, ...resort } = resorts.find(r => r.slug === only);
  console.log(JSON.stringify({ ...resort, lifts, runs: runs.map(run => measure(raw, ground, run)) }));
} else {
  const all = await eachResort(import.meta.url, cache, resorts.map(r => r.slug));
  writeFileSync(`${cache}/measured.json`, JSON.stringify(all));
  console.log(all.reduce((n, r) => n + r.runs.length, 0), "runs");
}
