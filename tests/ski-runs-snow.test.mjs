import assert from "node:assert/strict";
import test from "node:test";

import { STATIONS, TYPICAL_DAYS, latestReading, readDepth, snowSurface } from "../projects/utah-ski-runs-3d/snow.js";

// A 15 degree hillside with a gully and a rib, each about 4 m deep or high.
const cols = 160;
const rows = 160;
const cell = 2;
const middle = 80;
const gully = 45;
const rib = 115;
const z = new Float32Array(cols * rows);
for (let row = 0; row < rows; row++) {
  for (let col = 0; col < cols; col++) {
    const dip = Math.exp(-(((col - gully) * cell) ** 2) / 200);
    const rise = Math.exp(-(((col - rib) * cell) ** 2) / 200);
    z[row * cols + col] = 3000 - row * cell * 0.268 - 4 * dip + 4 * rise;
  }
}
const hill = { z, cols, rows, cell, x0: -160, y0: 160 };
const snowAt = (top, col, row = middle) => top.z[row * cols + col] - z[row * cols + col];
const meanSnow = (top) => top.z.reduce((sum, value, i) => sum + value - z[i], 0) / z.length;

test("no snow returns the ground in a new grid", () => {
  const top = snowSurface(hill, 0);
  assert.deepEqual(top.z, z);
  assert.notEqual(top.z, z);
  for (const key of ["cols", "rows", "cell", "x0", "y0"]) assert.equal(top[key], hill[key]);
});

test("every cell has some snow and no gaps", () => {
  for (const depth of [0.05, 1, 4]) {
    const top = snowSurface(hill, depth);
    assert.ok(top.z.every((value, i) => Number.isFinite(value) && value > z[i]));
  }
});

test("the surface changes smoothly with depth", () => {
  let before = snowSurface(hill, 0);
  for (let depth = 0.05; depth <= 4; depth += 0.05) {
    const top = snowSurface(hill, depth);
    const step = top.z.reduce((most, value, i) => Math.max(most, Math.abs(value - before.z[i])), 0);
    assert.ok(step < 0.12, `a step of ${step} m at ${depth} m`);
    before = top;
  }
});

test("the mean depth stays close to the depth asked for", () => {
  for (const depth of [0.5, 1, 2]) {
    const ratio = meanSnow(snowSurface(hill, depth)) / depth;
    assert.ok(ratio > 0.8 && ratio < 1.2, `${ratio} at ${depth} m`);
  }
});

test("a hollow gains more snow than a ridge", () => {
  const top = snowSurface(hill, 1.5);
  assert.ok(snowAt(top, gully) > 1.3 * snowAt(top, 80));
  assert.ok(snowAt(top, rib) < 0.8 * snowAt(top, 80));
});

test("steep and southwest ground holds less", () => {
  const plane = (east, north) => ({ ...hill, z: z.map((_, i) => 3000 + (i % cols) * cell * east - Math.floor(i / cols) * cell * north) });
  const depthOn = (ground) => snowSurface(ground, 2).z[middle * cols + middle] - ground.z[middle * cols + middle];
  assert.ok(Math.abs(depthOn(plane(0, 0)) - 2) < 0.02);
  assert.ok(depthOn(plane(0, 1.2)) < depthOn(plane(0, 0.4)));
  assert.ok(depthOn(plane(0.3, 0.3)) < depthOn(plane(-0.3, -0.3)));
});

test("each resort has two stations with a typical depth for each day", () => {
  assert.equal(Object.keys(STATIONS).length, 14);
  for (const list of Object.values(STATIONS)) {
    assert.equal(list.length, 2);
    for (const station of list) {
      assert.match(station.id, /^\d+:(UT|ID):SNTL$/);
      assert.equal(station.typical.length, TYPICAL_DAYS.length);
      assert.ok(station.typical.every((metres) => metres > 0 && metres < 5));
    }
  }
});

test("a missing day uses the last good one, and a silent station the next", async (t) => {
  assert.equal(latestReading([{ date: "2026-01-02", value: null }, { date: "2026-01-01", value: 40 }]).date, "2026-01-01");
  assert.equal(latestReading([{ date: "2026-01-02", value: -99 }]), null);
  assert.equal(latestReading(), null);
  const second = STATIONS.alta[1];
  let answer = [{ stationTriplet: second.id, data: [{ values: [{ date: "2026-01-01", value: 100 }] }] }];
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => answer }));
  const reading = await readDepth("alta", "2026-01-03");
  assert.equal(reading.station, second);
  assert.equal(reading.metres.toFixed(2), "2.54");
  answer = [];
  await assert.rejects(readDepth("alta", "2026-01-03"));
  await assert.rejects(readDepth("nowhere"));
});
