import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { unpack } from "../projects/lake-bonneville/model.js";

const base = new URL("../projects/30-day-map-challenge-explorer/", import.meta.url);

test("the packed lake bed keeps the depth of the lake", async () => {
  const scene = JSON.parse(await readFile(new URL("assets/explore/day08.json", base), "utf8"));
  const { w, h } = scene.grid;
  const codes = unpack(new Uint8Array(gunzipSync(await readFile(new URL("assets/explore/day08-dem.bin", base)))), w, h);
  assert.equal(codes.length, w * h);
  let low = Infinity, high = -Infinity;
  for (const code of codes) { low = Math.min(low, code); high = Math.max(high, code); }
  const bottom = (scene.demDatum + low * .05) / .3048 - scene.offsets.south; // ft, NGVD 29
  assert.ok(Math.abs(bottom - 4167) < 2, `the deepest lake bed is ${bottom.toFixed(1)} ft`);
  assert.ok(high > 320, "the hills use the coarse steps");
});

test("the scene reads the ground from the unpacked grid only", async () => {
  const code = await readFile(new URL("web/days/day08.js", base), "utf8");
  assert.equal(code.match(/\bdemBuf\b/g).length, 2); // where it loads and where it is unpacked
});
