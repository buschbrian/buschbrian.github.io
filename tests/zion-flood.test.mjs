import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { gunzipSync } from "node:zlib";
import test from "node:test";

const root = new URL("../", import.meta.url), home = new URL("projects/zion-flood/", root), data = new URL("data/", home).href;
registerHooks({ resolve: (name, context, next) => next(name === "three" ? new URL("projects/30-day-map-challenge-explorer/three/build/three.module.js", root).href : name, context) });
globalThis.location ??= new URL("https://example.org/");
const { packed } = await import(new URL("projects/grand-wash-flood/data.js", root).href);
const real = globalThis.fetch;
globalThis.fetch = async (address) => (String(address).startsWith("file:") ? new Response(await readFile(new URL(address))) : real(address));
const json = async (name) => JSON.parse(await readFile(new URL(name + ".json", data), "utf8"));
const meta = await json("meta"), river = await json("river_flow"), creek = await json("pine_creek_flow"), gauge = await json("gauge");

test("the Zion ground unpacks to whole grids, and the fine ground lies on the coarse ground", async () => {
  const row = meta.tile / meta.fine + 1, wide = meta.width / meta.coarse + 1, tall = meta.height / meta.coarse + 1;
  const fine = await packed("fine", row, Uint16Array, data), coarse = await packed("coarse", wide, Uint16Array, data);
  assert.equal(fine.length, meta.tiles.length * row * row);
  assert.equal(coarse.length, wide * tall);
  const off = meta.tiles.map(([c, r], k) => Math.abs(fine[k * row * row] - coarse[(r * meta.tile / meta.coarse) * wide + c * meta.tile / meta.coarse]) * meta.scale).sort((a, b) => a - b);
  assert.ok(off[off.length >> 1] < 3, "half of the tile corners are within 3 m, not " + off[off.length >> 1]);
});

test("a bigger flood is never drawn lower, and both streams fall toward the gauge", () => {
  for (const line of [meta.stations, meta.creek.stations]) {
    for (const [i, s] of line.entries()) {
      const rise = s.slice(8);
      assert.ok(rise[0] > 0 && rise.every((v, k) => k === 0 || v >= rise[k - 1]), "rise at " + s[0]);
      if (i) assert.ok(s[3] >= line[i - 1][3] - 0.01, "bed at " + s[0]);
    }
  }
});

test("every drawn section has a speed for each flow", () => {
  for (const { stations, speeds, flows } of [meta, meta.creek]) {
    assert.equal(speeds.length, stations.length);
    for (const [i, v] of speeds.entries()) assert.ok(v.length === flows.length && v.every((s) => s > 0 && s < 8), "speed at " + stations[i][0]);
  }
});

test("the plants match their count, and each has a height and a known kind", async () => {
  const b = gunzipSync(await readFile(new URL("plants.gz", data))), n = meta.tiles.length, { count } = meta.plants;
  assert.equal(new Uint16Array(b.buffer, b.byteOffset, n).reduce((a, v) => a + v, 0), count);
  assert.equal(b.length, 2 * n + 5 * count);
  const plane = (k) => b.subarray(2 * n + k * count, 2 * n + (k + 1) * count);
  assert.ok(plane(2).every((h) => h > 0 && h / 8 <= 28), "heights");
  assert.ok(plane(4).every((k) => k < 6), "kinds");
});

test("the page's flows match its data", () => {
  assert.equal(Math.max(...gauge.cfs), 5920);
  assert.equal(Math.round(Math.max(...creek.q_cfs[0]) / 100) * 100, 5600);
  const near = river.km_above_temple.reduce((b, v, i, all) => (Math.abs(v - meta.gauge_km) < Math.abs(all[b] - meta.gauge_km) ? i : b), 0);
  assert.equal(Math.round(Math.max(...river.q_cfs[near]) / 100) * 100, 7600);
});

test("the draft stays out of search until it is ready", async () => {
  assert.match(await readFile(new URL("index.html", home), "utf8"), /<meta name="robots" content="noindex">/);
});
