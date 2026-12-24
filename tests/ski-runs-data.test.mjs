import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { openRuns } from "../projects/utah-ski-runs-3d/runs.js";

const data = new URL("../projects/utah-ski-runs-3d/data/", import.meta.url), posted = new URL("../projects/30-day-map-challenge-explorer/assets/explore/day21.json", import.meta.url);
const table = JSON.parse(await readFile(new URL("runs.json", data), "utf8")), file = await readFile(new URL("runs.bin", data));
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length), resorts = openRuns(table, buffer), runs = resorts.flatMap(r => r.runs);
const scene = JSON.parse(await readFile(posted, "utf8"));
const median = list => { const s = list.toSorted((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const longWay = points => points.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);

test("the file has the posted runs, in the posted order", () => {
  assert.equal(runs.length, 1608);
  assert.equal(resorts.length, 14);
  assert.equal(resorts.reduce((n, r) => n + r.lifts.length, 0), 189);
  assert.deepEqual(resorts.flatMap(r => r.runs.map(run => [r.slug, run.name, run.rating, run.posted])).toSorted(), scene.runs.map(r => [r[0], r[1], r[2], r[5]]).toSorted());
  for (const run of runs) assert.ok(run.ways.length > 0, `${run.name} has no way`);
  const ways = runs.flatMap(run => run.ways);
  assert.equal(new Set(ways).size, ways.length, "no way belongs to two runs");
});

test("the bytes run out exactly, and every value is in range", () => {
  const count = k => table.resorts.flatMap(r => r.runs.flatMap(row => row.at(-1))).reduce((n, c) => n + c[k], 0);
  assert.equal(buffer.byteLength, count(0) * 4 + count(1) * 2);
  assert.ok(file.length < 300e3);
  for (const { lines } of runs) for (const { points, slopes, offs } of lines) {
    assert.ok(points.length >= 2 && slopes.length >= 2 && slopes.length === offs.length);
    assert.ok(points.every(([x, y]) => Math.abs(x) < 8000 && Math.abs(y) < 8000));
    assert.ok(slopes.every(v => v < 75) && offs.every((v, i) => v === null ? slopes[i] <= 5 : v <= 180));
  }
});

test("the lines are as long as the runs, with a sample about every 20 m", () => {
  for (const run of runs) {
    const long = run.lines.reduce((sum, line) => sum + longWay(line.points), 0);
    assert.ok(Math.abs(long - run.length) < Math.max(8, run.length * .02), `${run.name}: ${long} and ${run.length}`);
    for (const { points, slopes } of run.lines) if (slopes.length > 2) assert.ok(Math.abs(longWay(points) / (slopes.length - 1) - 20) < 8, run.name);
  }
});

test("the new pitch agrees with the posted pitch, and the ground is steeper than the line", () => {
  assert.ok(runs.filter(r => Math.abs(r.pitch - r.posted) <= 1).length >= 1550);
  assert.ok(runs.filter(r => r.ground > r.pitch - 1.5).length > 1580);
  const ladder = key => ["easy", "intermediate", "advanced", "expert"].map(rating => median(runs.filter(r => r.rating === rating).map(r => r[key])));
  ladder("posted").forEach((value, i) => assert.ok(Math.abs(value - [12.6, 19.7, 28, 34.9][i]) < .06, `${value}`));   // as in the note
  for (const key of ["pitch", "ground", "max", "slope"]) assert.deepEqual(ladder(key).toSorted((a, b) => a - b), ladder(key), key);
});

test("the samples give back the off angle of the run", () => {
  const apart = runs.filter(r => r.length > 400 && r.off !== null).map(r => Math.abs(median(r.lines.flatMap(l => l.offs).filter(v => v !== null)) - r.off));
  assert.ok(median(apart) < 2, `${median(apart)} degrees`);
});

test("the resort ratings and the lidar traces match the results of the pipeline", async () => {
  const read = async name => JSON.parse(await readFile(new URL(`../projects/utah-ski-runs-3d/pipeline/${name}.json`, import.meta.url), "utf8"));
  const [official, lidar] = await Promise.all([read("official"), read("recreate")]), rows = Object.entries(official.runs);
  const own = resorts.flatMap(r => r.runs.map(run => [r.slug, run])).filter(([, run]) => run.official);
  assert.equal(own.length, 1352);
  assert.equal(own.filter(([, run]) => run.official === "same").length, 1291);
  const differ = own.filter(([, run]) => run.official !== "same").map(([slug, run]) => [slug, run.name, run.rating, run.official].join()).toSorted();
  assert.deepEqual(differ, rows.filter(([, r]) => r.steps).map(([, r]) => [r.resort, r.name, r.osm, r.official[0]].join()).toSorted());
  assert.equal(runs.filter(r => r.lidar !== null).length, Object.values(lidar.runs).filter(r => r[0] === "on the run").length);
  // Every trace stays near the run that it belongs to.
  for (const run of runs) for (const flat of run.trace || []) {
    assert.ok(flat.length >= 4 && flat.length % 2 === 0);
    const box = [0, 1].map(k => run.lines.flatMap(l => l.points.map(p => p[k])));
    flat.forEach((v, i) => assert.ok(v > Math.min(...box[i % 2]) - 60 && v < Math.max(...box[i % 2]) + 60, `${run.name} ${v}`));
  }
});
