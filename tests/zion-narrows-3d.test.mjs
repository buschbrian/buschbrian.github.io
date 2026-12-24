import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url), home = new URL("projects/zion-narrows-3d/", root), data = new URL("data/", home), large = new URL("local/web/", home);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("/projects/") ? new URL("." + name, root).href : name, context) });
const { Reader } = await import(new URL("data.js", home).href);
const { River } = await import(new URL("river.js", home).href);
const { sunAt, timeOf, makeBounce } = await import(new URL("sun.js", home).href);
const json = (name) => JSON.parse(readFileSync(new URL(name, data))), open = (name, from = data) => gunzipSync(readFileSync(new URL(name, from)));
const river = new River(json("river.json"), open("river.bin.gz")), mesh = json("mesh.json"), manifest = json("../pipeline/manifest.json");
const page = readFileSync(new URL("index.html", home), "utf8");

test("the river falls all the way down, and the miles match the note", () => {
  for (let i = 1; i < river.n; i++) assert.ok(river.level[i] >= river.level[i - 1] - 0.011, "the water rises downstream at " + i);
  for (const [name, miles] of [["Temple of Sinawava", 0], ["End of the Riverside Walk", 0.9], ["Mystery Canyon", 1.2], ["Orderville Canyon", 2.5]]) {
    const p = river.places.find((p) => p.name === name);
    assert.ok(Math.abs(river.mile(p.k) - miles) < 1e-6, name);
  }
});

test("a visitor can stand at every place on the walk", () => {
  const stuck = [];
  for (let k = 0; k <= river.last; k++) {
    const f = river.floor(k, river.at(river.way, k));
    if (f === null || f > 2.4) stuck.push(k);
  }
  assert.deepEqual(stuck, []);
});

// One part of the rock: its points in whole steps of 1/128 m, and its triangles.
function part(bytes, m, at = 0) {
  const r = new Reader(bytes, at), p = r.u16(m.v, 3), points = new Int32Array(m.v * 3), scale = 128 / m.grid;
  r.plain(m.v, 2); r.u8(m.v, 5); r.u8(m.v, 15);
  const corners = r.corners(m.t);
  for (let i = 0; i < points.length; i++) points[i] = p[i] * scale + m.lo[i % 3] * 128;
  return { m, points, corners, end: r.at };
}
// The rock is in the bucket, not in Git. "python pipeline/bucket.py pull" gets it.
test("every part of the rock unpacks to whole triangles inside its box", { skip: !existsSync(new URL("block.bin.gz", large)) }, () => {
  const block = open("block.bin.gz", large), outer = part(block, mesh.far[0], mesh.far[0].at), near = Object.entries(mesh.near).map(([i, m]) => part(open(`near${i.padStart(2, "0")}.bin.gz`, large), m));
  for (const p of [outer, ...near]) {
    assert.ok(p.corners.every((c) => c < p.m.v));
    for (let i = 0; i < p.points.length; i++) assert.ok(p.points[i] >= p.m.lo[i % 3] * 128 && p.points[i] <= p.m.hi[i % 3] * 128);
  }
  assert.equal(near.at(-1).end, open(`near${String(near.length - 1).padStart(2, "0")}.bin.gz`, large).length);
});

test("the rough copy that opens the page unpacks and fills the same box as the full rock", () => {
  const rough = part(open("rough.bin.gz"), json("rough.json")), full = mesh.far[0];
  assert.equal(rough.end, open("rough.bin.gz").length);
  assert.ok(rough.corners.every((c) => c < rough.m.v));
  for (let i = 0; i < 3; i++) assert.ok(rough.m.lo[i] >= full.lo[i] - 5 && Math.abs(rough.m.hi[i] - full.hi[i]) <= 5);
});

test("the water unpacks and lies at the river's level", () => {
  const w = river.info.water, r = new Reader(open("water.bin.gz")), p = r.u16(w.v, 4);
  r.u8(w.v, 4);
  const corners = r.corners(w.t);
  assert.equal(r.at, r.data.length);
  assert.ok(corners.every((c) => c < w.v));
  for (let i = 0; i < w.v; i += 7) assert.ok(Math.abs(p[4 * i + 2] / 500 - river.level[p[4 * i + 3]]) < 0.6, "at " + i);
});

test("the sun stands where an almanac puts it", () => {
  // June 21 and December 21, 2026: the height at solar noon is 90 - latitude +/- 23.44 degrees.
  const top = (day) => { let best = { alt: -90 }; for (let m = 600; m < 900; m++) { const s = sunAt(timeOf(day, m)); if (s.alt > best.alt) best = s; } return best; };
  assert.ok(Math.abs(top(172).alt - (90 - 37.297 + 23.44)) < 0.05);
  assert.ok(Math.abs(top(355).alt - (90 - 37.297 - 23.44)) < 0.05);
  assert.ok(Math.abs(top(172).az - 180) < 1);
});

test("the bounced light has a value for every hour of the year", () => {
  const mix = makeBounce(json("sun.json"));
  for (let day = 5; day < 365; day += 30) for (let m = 330; m <= 1290; m += 60) {
    const s = sunAt(timeOf(day, m)), out = mix(s);
    if (s.alt > 1) assert.ok(out.every(Number.isFinite) && out.some((v) => v !== 0), `day ${day}, minute ${m}`);
  }
});

test("the page, the small files and the list of large files agree", () => {
  const size = (name) => manifest.files[name]?.[0], two = (i) => String(i).padStart(2, "0"), sum = (names) => names.reduce((all, name) => all + size(name), 0) / 1e6;
  for (const [i, m] of Object.entries(mesh.near)) assert.equal(size(`near${two(i)}.bin.gz`), m.bytes);
  const dots = json("dots.json"), leaves = json("leaves.json");
  for (const [i, m] of Object.entries(dots.near)) assert.equal(size(`dots${two(i)}.bin.gz`), m.bytes);
  assert.equal(size("dots.bin.gz"), dots.all.bytes);
  for (const i of Object.keys(leaves.near)) assert.ok(size(`leaf${two(i)}.bin.gz`), "leaf " + i);
  assert.match(readFileSync(new URL("data.js", home), "utf8"), new RegExp(`VERSION = "${manifest.version}"`));

  // The sizes on the page. The first one also counts the code, about 0.6 MB.
  const names = Object.keys(manifest.files), [, first, river3, walk, points] = page.match(/opens with about (\d+) MB, then loads about (\d+) MB for the river\. The whole walk loads about (\d+) MB more as you go, and the lidar points add (\d+) MB/);
  const here = (names) => names.reduce((all, name) => all + statSync(new URL(name, data)).size, 0) / 1e6, scans = ["cliff_side", "marble_cliff_05", "river_stones", "rock_surface"];
  const small = here(["rough.bin.gz", "river.bin.gz", "water.bin.gz", "level.bin.gz", "riverlight.bin.gz", "sun.json", "mesh.json", "photo-small.webp", "far-small.webp", ...scans.map((n) => `rock/${n}-small.webp`)]);
  assert.ok(Math.abs(sum(["far.bin.gz"]) + small + 0.6 - first) < 1);
  assert.ok(Math.abs(sum(["block.bin.gz", "leaffar.bin.gz", "leafmid.bin.gz", "photo.webp", "far.webp"]) + here(scans.map((n) => `rock/${n}.jpg`)) - river3) < 1.5);
  assert.ok(Math.abs(sum(names.filter((n) => /^(near|leaf)\d/.test(n))) - walk) < 1);
  assert.ok(Math.abs(sum(names.filter((n) => n.startsWith("dots"))) - points) < 1);
  assert.equal(Number(page.match(/id="place"[^>]*max="(\d+)"/)[1]), river.last);
});
