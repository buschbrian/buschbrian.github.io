import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { isPacked, unpack } from "../projects/30-day-map-challenge-explorer/web/packed.js";

const base = new URL("../projects/30-day-map-challenge-explorer/", import.meta.url);
const json = async name => JSON.parse(await readFile(new URL("assets/" + name, base), "utf8"));
const parts = await json("parts.json");
async function open(name) {
  const count = parts["assets/" + name];
  const names = count ? Array.from({ length: count }, (_, i) => name.replace(".bin", `.${String(i + 1).padStart(2, "0")}.bin`)) : [name];
  const data = gunzipSync(Buffer.concat(await Promise.all(names.map(part => readFile(new URL("assets/" + part, base))))));
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
  assert.ok(isPacked(buffer), name);
  return unpack(buffer);
}

test("the base terrain fills its grid and keeps the heights of the West", async () => {
  const { cols, rows } = await json("terrain.json");
  const heights = new Float32Array(await open("heights.bin"));
  assert.equal(heights.length, cols * rows);
  let low = Infinity, high = -Infinity;
  for (const h of heights) { low = Math.min(low, h); high = Math.max(high, h); }
  assert.ok(low >= 0 && Math.abs(high - 4211.6) < .5, `${low} to ${high} m`);
});

test("the lidar points stay in their tiles", async () => {
  const { n, tiles, q } = await json("explore/day14.json");
  const data = await open("explore/day14-points.bin");
  assert.equal(data.byteLength, n * 10);
  const xyz = new Uint16Array(data, 0, n * 3);
  for (let t = 0; t < tiles.nx * tiles.ny; t++) {
    const x0 = (t % tiles.nx) * tiles.size, y0 = Math.floor(t / tiles.nx) * tiles.size;
    for (let i = tiles.offsets[t]; i < tiles.offsets[t + 1]; i += 97) {
      const x = xyz[3 * i] / q[0], y = xyz[3 * i + 1] / q[1];
      assert.ok(x >= x0 - 1 && x <= x0 + tiles.size + 1 && y >= y0 - 1 && y <= y0 + tiles.size + 1, `tile ${t}: ${x}, ${y}`);
    }
  }
});

test("the splats have the count and extent that the scene expects", async () => {
  const { kinds } = await json("explore/day25/day25.json");
  const { n, bytes, p01, p99 } = kinds.clean, data = await open("explore/day25/day25-clean.bin");
  assert.equal(data.byteLength, bytes);
  const xyz = new Float32Array(data, 0, n * 3);
  for (let axis = 0; axis < 3; axis++) {
    const sorted = xyz.filter((_, i) => i % 3 === axis).sort();
    assert.ok(Math.abs(sorted[Math.floor(n * .01)] - p01[axis]) < .01 && Math.abs(sorted[Math.floor(n * .99)] - p99[axis]) < .01);
  }
});
