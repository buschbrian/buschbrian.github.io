// Packs the measured runs for the page.   node pack.mjs CACHE
//
// data/runs.json: { source, scale, columns, resorts }. Each resort has slug, label, lon0, lat0, peaks ([name, x, y,
// height]), lifts ({ name, type, way, line }) and runs, where each run is a row in the order of `columns`. All
// positions are local metres. `parts` has a pair of counts, [points, samples], for each part of a run.
//
// data/runs.bin has three blocks. The parts come one after another, in the order of the JSON file, in each block:
//   Int16, little endian   x, y of each point, in half metres. A part starts at its top.
//   Uint8                  slope of the ground at each sample, in half degrees
//   Uint8                  off angle at each sample, in degrees. 255 where the ground is flatter than 5 degrees
// The samples of a part are at equal distances along it, about 20 m, from its first point to its last.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const TOLERANCE = 1, [cache] = process.argv.slice(2), out = new URL("../data/", import.meta.url);
const round = (value, digits = 0) => value == null ? null : Number(value.toFixed(digits)), percent = value => value == null ? null : round(value * 100);
const COLUMNS = {
  name: r => r.name, rating: r => r.rating, ways: r => r.ways,
  length: r => round(r.length), drop: r => round(r.drop),
  posted: r => r.posted.pitch,                                    // the pitch as posted on November 21, 2026
  pitch: r => round(r.pitch, 1), pitchAt: r => r.pitchAt.map(v => round(v)),   // steepest 100 m along the line, and its middle
  ground: r => round(r.ground, 1),                                // the ground under that same 100 m
  ground100: r => round(r.ground100, 1), max: r => round(r.max, 1),   // the steepest 100 m of ground, and the steepest place
  slope: r => round(r.slope, 1), off: r => round(r.off, 1),       // medians by length
  within15: r => percent(r.within15), within30: r => percent(r.within30), clear: r => percent(r.clear),   // percent; clear is the share at 5 degrees or more
  aspect: r => round(r.aspect),                                   // compass direction that the ground faces
  leaves: r => r.fall?.leaves ?? null,                            // metres down the fall line from the top until it is over 30 m away
  fall: r => r.fall?.length ?? null, apart: r => r.fall?.apart ?? null,   // length of that fall line, and the distance from its end to the run
  seat: r => r.seat[3],                                           // where lines.py found the line: "on the run", "open ground" and so on
  offset: r => r.seat[5] == null ? null : round(Math.abs(r.seat[5]), 1),   // metres from the middle of the opening in the trees
  lidar: r => r.lidar?.[0] === "on the run" ? round(Math.abs(r.lidar[1]), 1) : null,   // the same distance, from recreate.py's lidar
  trace: r => r.trace,                                            // the middle of the opening, traced from lidar alone: [x, y, x, y, ...]
  official: r => r.official,                                      // "same", the resort's own rating where it differs, or null
  parts: r => r.lines.map(line => [line.points.length, line.samples.length]),
};

// Leaves out the points that are within TOLERANCE of a straight line between the points that stay.
function thin(line) {
  if (line.length < 3) return line;
  const [ax, ay] = line[0], [bx, by] = line.at(-1), dx = bx - ax, dy = by - ay, square = dx * dx + dy * dy;
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [x, y] = line[i], t = square ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / square)) : 0, d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d > far) { far = d; at = i; }
  }
  return far > TOLERANCE ? [...thin(line.slice(0, at + 1)).slice(0, -1), ...thin(line.slice(at))] : [line[0], line.at(-1)];
}

// lines.json keeps the order of the posted runs, and so do the runs of each resort here.
const read = path => JSON.parse(readFileSync(path)), near = file => read(new URL(file, import.meta.url));
const seats = Object.groupBy(Object.entries(near("lines.json").runs), ([, row]) => row[0]);
const official = near("official.json").runs, lidar = near("recreate.json").runs, traced = read(`${cache}/lidar/found.json`);
const measured = read(`${cache}/measured.json`), points = [], slopes = [], offs = [];
const resorts = measured.map(({ slug, label, lon0, lat0, peaks, lifts, runs }) => ({
  slug, label, lon0, lat0, peaks, lifts: lifts.map(lift => ({ ...lift, line: lift.line.map(p => p.map(v => round(v))) })),
  runs: runs.map((run, i) => {
    const [index, seat] = seats[slug][i];
    run.seat = seat;
    if (run.seat[1] !== run.name || run.seat[2] !== run.rating) throw new Error(`${slug} ${run.name} is not ${run.seat[1]}`);
    const own = official[index], pairs = traced[slug]?.pairs[index] || [];
    if (own.name !== run.name) throw new Error(`${slug} ${run.name} is not ${own.name}`);
    run.official = own.steps === null || new Set(own.official).size !== 1 ? null : own.steps ? own.official[0] : "same";
    run.lidar = lidar[index];
    run.trace = pairs.length ? pairs.map(([, line]) => thin(line).flat().map(v => round(v))) : null;
    for (const line of run.lines) {
      line.points = thin(line.points);
      points.push(...line.points.flat().map(v => Math.round(v * 2)));
      for (const [slope, off] of line.samples) { slopes.push(Math.round(slope * 2)); offs.push(off == null ? 255 : Math.round(off)); }
    }
    return Object.values(COLUMNS).map(f => f(run));
  }),
}));
const source = "Runs, lifts, ratings and peaks: OpenStreetMap contributors, ODbL, as of November 2, 2026. Ground: Mapterhorn terrain, zoom 15.";
mkdirSync(out, { recursive: true });
writeFileSync(new URL("runs.json", out), JSON.stringify({ source, scale: 10, columns: Object.keys(COLUMNS), resorts }));
writeFileSync(new URL("runs.bin", out), Buffer.concat([Buffer.from(Int16Array.from(points).buffer), Uint8Array.from(slopes), Uint8Array.from(offs)]));
console.log(points.length / 2, "points", slopes.length, "samples");
