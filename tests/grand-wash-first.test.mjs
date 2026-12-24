import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";

const root = new URL("../", import.meta.url), home = new URL("projects/grand-wash-flood/", root), data = new URL("data/", home);
registerHooks({ resolve: (name, context, next) => next(name === "three" ? new URL("projects/30-day-map-challenge-explorer/three/build/three.module.js", root).href : name, context) });
globalThis.location ??= new URL("https://example.org/");
const { packed } = await import(new URL("data.js", home).href);
const real = globalThis.fetch;
globalThis.fetch = async (address) => (String(address).startsWith("file:") ? new Response(await readFile(new URL(address))) : real(address));

const meta = JSON.parse(await readFile(new URL("canyon.json", data), "utf8")), { near, far, water, photos } = meta;

test("the files that open the Grand Wash canyon unpack to whole grids", async () => {
  const heights = await packed("near_z", near.nx), wide = await packed("far_z", far.nx), level = await packed("level", water.nx * water.ny);
  assert.equal(heights.length, near.nx * near.ny);
  assert.equal(wide.length, far.nx * far.ny);
  assert.equal(level.length, water.nx * water.ny * water.n);
  assert.equal((await packed("near_ao", near.nx, Uint8Array)).length, near.nx * near.ny);
  assert.equal((await packed("far_ao", far.nx, Uint8Array)).length, far.nx * far.ny);
  assert.equal((await packed("flow", water.nx)).length, water.nx * water.ny * 2);
  for (const [name, photo] of Object.entries(photos)) assert.equal((await packed("depth_" + name, photo.w)).length, photo.w * photo.h);

  // The near ground lies on the wide ground: at the middle of the near grid both give the same height within a few meters.
  const x = near.x0 + near.s * 450, y = near.y0 + near.s * 280, i = Math.floor((x - far.x0) / far.s), j = Math.floor((far.y1 - y) / far.s);
  assert.ok(Math.abs(heights[280 * near.nx + 450] / 100 - (wide[j * far.nx + i] / 100 + far.low)) < 8);
});

test("the trailhead's plants are not part of the first download", () => assert.equal(meta.lot, undefined));
