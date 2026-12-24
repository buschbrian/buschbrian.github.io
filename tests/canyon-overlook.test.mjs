import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { Grid, Ground } from "../projects/moab-exposure/model.js";
import { Walk, areaFrom, sees, EYE } from "../projects/canyon-overlook-3d/walk.js";
import { STOPS, LOOKS, TEXTS } from "../projects/canyon-overlook-3d/story.js";

const base = new URL("../projects/canyon-overlook-3d/", import.meta.url);
const text = (name) => readFile(new URL(name, base), "utf8");
const info = JSON.parse(await text("data/scene.json"));
const posted = JSON.parse(await readFile(new URL("../projects/30-day-map-challenge-explorer/assets/explore/day05.json", import.meta.url), "utf8")).posted;
const ORIGIN = [327300, 4120300], toScene = (e, n) => [e - ORIGIN[0], ORIGIN[1] - n];
// The grids are in Cloudflare R2. "python projects/canyon-overlook-3d/pipeline/bucket.py pull" gets them for the tests that need them.
const here = existsSync(new URL("local/web/near.gz", base)), skip = here ? false : "needs the grids: run bucket.py pull";
const margins = { far: 1000, region: 1500, mid: 300, near: 60 };
const ground = here && new Ground(await Promise.all(Object.keys(margins).map(async (k) => new Grid(info[k], new Uint8Array(gunzipSync(await readFile(new URL(`local/web/${k}.gz`, base)))), margins[k], ORIGIN))));
const walk = new Walk(info, toScene, ground || undefined);

test("the walk has the places and the shape of the posted map", () => {
  assert.equal(walk.spots.length, 155);
  assert.ok(Math.abs(walk.length - 769.5) < 0.1);
  // Both models agree that nearly half of the ground comes into view only in the last 15 m.
  const share = info.rim_only / info.union, was = posted.rim_only_km2 / posted.union_km2;
  assert.ok(share > 0.4 && share < 0.5 && Math.abs(share - was) < 0.04, `${share} against ${was}`);
  assert.ok(Math.abs(info.union / 1e6 / posted.union_km2 - 1) < 0.15);
  // In the first 500 m the view stays below a tenth of the view at the overlook.
  const last = walk.spots.at(-1).area;
  assert.ok(walk.spots.filter((p) => p.s <= 500).every((p) => p.area < last / 10));
});

test("the words fit the numbers", () => {
  const places = [STOPS.map(([, at]) => at), TEXTS.map(([from]) => from)], last = walk.spots.at(-1).area, words = (part) => TEXTS.find(([, t]) => t.includes(part))[0];
  for (const list of places) for (const [i, at] of list.entries()) assert.ok(at >= 0 && at <= walk.length + 0.01 && (!i || at > list[i - 1]));
  for (const k of LOOKS) assert.ok(k.from < k.to && k.bearing >= 0 && k.bearing < 360);
  const tight = walk.spots.reduce((a, b) => (b.area < a.area ? b : a));
  assert.ok(tight.area < last / 100 && tight.s >= words("tightest") && tight.s < words("follows the rock"), `the tightest place is at ${tight.s}`);
  assert.ok(Math.abs(walk.spots[info.rim].s - words("last 50 feet")) < 2);
});

test("the eye moves smoothly and stays above the ground", { skip }, () => {
  let last = walk.eye(0);
  for (let s = 0.5; s <= walk.length; s += 0.5) {
    const p = walk.eye(s);
    assert.ok(p.y - ground.at(p.x, p.z) >= 1.4, `at ${s}`);
    assert.ok(Math.hypot(p.x - last.x, p.z - last.z) < 1.2 && Math.abs(p.y - last.y) < 0.75, `a jump at ${s}: ${p.y - last.y}`);
    last = p;
  }
});

test("the browser's count of ground in sight is close to GDAL's", { skip }, () => {
  // The page shows the browser's count only off the trail. It runs a little high, and a narrow gap can throw it off by more.
  for (const i of [104, 109, 124, 134, 154]) {
    const p = walk.spots[i], area = areaFrom(ground, { x: p.x, y: p.y + EYE, z: p.z });
    assert.ok(p.area > 5e5 && Math.abs(area / p.area - 1) < 0.15, `${p.s} m: ${area / 1e6} against ${p.area / 1e6} km2`);
  }
});

test("the summits on the posted skyline are in sight at the overlook", { skip }, () => {
  const p = walk.spots.at(-1), eye = { x: p.x, y: p.y + EYE, z: p.z }, seen = {};
  for (const [name, e, n] of info.peaks) {
    const [x, z] = toScene(e, n);
    let top = -Infinity, at = null;
    for (let i = -60; i <= 60; i += 6) for (let j = -60; j <= 60; j += 6) { const y = ground.at(x + i, z + j); if (y > top) { top = y; at = { x: x + i, y, z: z + j }; } }
    seen[name] = sees(ground, eye, at);
  }
  assert.deepEqual(seen, { "Bridge Mountain": true, "Bee Hive": true, "The East Temple": false, "The Sundial": true, "The Watchman": false, "The West Temple": true });
});

test("the page names the size of the download and the version in the bucket", async () => {
  const { files, version } = JSON.parse(await text("pipeline/manifest.json")), total = Object.values(files).reduce((sum, [size]) => sum + size, 0) / 1e6;
  assert.equal(Number((await text("index.html")).match(/The scene is about (\d+) MB/)[1]), Math.round(total));
  assert.match(await text("scene.js"), new RegExp(`VERSION = "${version}"`));
});

test("Day 5 in the explorer gives the numbers of this scene", async () => {
  const day = await readFile(new URL("../30-day-map-challenge-explorer/web/days/day05.js", base), "utf8");
  assert.ok(day.includes(`${(info.union / 1e6).toFixed(2)} and ${(info.rim_only / 1e6).toFixed(2)} km²`));
});
