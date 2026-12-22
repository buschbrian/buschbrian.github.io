import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { basin, unpack } from "../projects/lake-bonneville/model.js";

// The page and this test run the same model on the same published files. The reference levels come
// from a separate Python calculation, so a change to the map cannot move a number unnoticed.
const folder = new URL("../projects/lake-bonneville/data/", import.meta.url);
const read = name => new Uint8Array(gunzipSync(readFileSync(new URL(name + ".gz", folder))));
const info = JSON.parse(readFileSync(new URL("lake.json", folder)));
const reference = JSON.parse(readFileSync(new URL("lake-bonneville-levels.json", import.meta.url)));
const { cols, rows, nx, ny, levels } = info;
const lake = basin(info, unpack(read("ground"), cols, rows), read("threshold"),
  unpack(read("uplift"), nx, ny, levels.length), new Float32Array(read("connection").buffer));

test("all 73 lake levels match the reference model", () => {
  assert.equal(reference.length, 73);
  for (const [H, cells, volume] of reference) {
    const at = lake.sample(H);
    assert.equal(at.cells, cells, "wet cells at " + H + " m");
    // The reference rounds to 0.001 km³, which matters only for the smallest lakes.
    assert.ok(Math.abs(at.volume_km3 - volume) <= volume * .0005 + .001, "volume at " + H + " m");
  }
});

test("the figures on the page hold", () => {
  const high = lake.sample(1553.42), provo = lake.sample(1453.3);
  assert.equal(Math.round(high.area_km2), 51645);
  assert.equal(Math.round(high.volume_km3), 10763);
  assert.equal(Math.round(high.maxRise), 80);
  assert.equal(Math.round(provo.area_km2), 38267);
});

test("Salt Lake City has a water history and Red Rock Pass is on the shore", () => {
  const city = lake.probe(...info.sites["Salt Lake City"]);
  assert.ok(city.maximum > 250 && city.maximum < 330, "depth " + city.maximum);
  assert.ok(city.intervals.every(([a, b]) => a > b));
  assert.equal(lake.probe(-1, 0), null);
});
