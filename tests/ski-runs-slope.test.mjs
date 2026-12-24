import assert from "node:assert/strict";
import test from "node:test";
import { compare, downhill, fallLine, sample, smooth } from "../projects/utah-ski-runs-3d/slope.js";

const RAD = Math.PI / 180;
const near = (value, want, within, text) => assert.ok(Math.abs(value - want) <= within, `${text ?? "value"}: ${value}, not ${want}`);
// A square grid 400 m across, 2 m cells, centred on 0, 0.
function surface(height, cell = 2, cols = 201, rows = 201) {
  const x0 = -(cols - 1) / 2 * cell, y0 = (rows - 1) / 2 * cell, z = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) z[j * cols + i] = height(x0 + i * cell, y0 - j * cell);
  return { z, cols, rows, cell, x0, y0 };
}
// A plane that falls to the south-east at 30 degrees.
const fall = Math.tan(30 * RAD), plane = surface((x, y) => 1000 + (y - x) * Math.SQRT1_2 * fall);
const cone = surface((x, y) => 1000 - Math.hypot(x, y) * Math.tan(35 * RAD));
const bowl = surface((x, y) => (x * x + y * y) / 400);
const ridge = surface((x, y) => 1000 - Math.abs(x) * .6 + y * .2);

test("a height comes from the cells around the point, with north at the top", () => {
  near(sample(plane, 13.3, -41.7), 1000 + (-41.7 - 13.3) * Math.SQRT1_2 * fall, 1e-3);
  assert.ok(sample(plane, 0, 100) > sample(plane, 0, -100), "the plane falls to the south");
  near(sample(plane, 200, -200), 1000 - 400 * Math.SQRT1_2 * fall, 1e-3, "the last cell");
  for (const [x, y] of [[200.1, 0], [-200.1, 0], [0, 200.1], [0, -200.1], [NaN, 0]]) assert.ok(Number.isNaN(sample(plane, x, y)));
});

test("the steepest way down a plane is the same everywhere", () => {
  for (const [x, y] of [[0, 0], [51.5, -77.2], [-120, 33]]) {
    const d = downhill(plane, x, y);
    near(d.slope, 30, .01, "slope"); near(d.dx, Math.SQRT1_2, 1e-3, "east"); near(d.dy, -Math.SQRT1_2, 1e-3, "south");
  }
  const flat = surface(() => 500);
  assert.deepEqual(downhill(flat, 0, 0), { slope: 0, dx: 0, dy: 0 });
  assert.ok(Number.isNaN(downhill(plane, 200, 0).slope), "no answer at the edge");
});

test("the off angle and the pitch agree with the angle that a line takes across a plane", () => {
  for (const turn of [0, 20, 45, 60, 90, 135, 180]) {
    const a = (-45 + turn) * RAD, line = Array.from({ length: 10 }, (_, k) => [Math.cos(a) * 10 * k, Math.sin(a) * 10 * k]);
    for (const { pitch, slope, off } of compare(plane, line)) {
      near(off, turn, .1, "off angle"); near(slope, 30, .01, "slope");
      near(pitch, Math.atan(Math.tan(30 * RAD) * Math.cos(turn * RAD)) / RAD, .05, "pitch");
    }
    const drop = (sample(plane, ...line[0]) - sample(plane, ...line[9])) / 90;
    near(Math.atan(drop) / RAD, compare(plane, line)[4].pitch, .05, "pitch from the drop in height");
  }
  assert.ok(Number.isNaN(compare(surface(() => 0), [[0, 0], [10, 0]])[0].off), "level ground has no fall line");
});

test("around a cone a level path is 90 degrees off, and a straight path down is 0", () => {
  const around = Array.from({ length: 37 }, (_, k) => [100 * Math.cos(k * 10 * RAD), 100 * Math.sin(k * 10 * RAD)]).slice(1, -1);
  for (const { off, slope } of compare(cone, around).slice(1, -1)) { near(off, 90, 1, "off angle"); near(slope, 35, .3, "slope"); }
  const path = fallLine(cone, 30, 40, { step: 5, length: 100 });
  assert.equal(path.length, 21);
  for (const [x, y] of path) near(y / x, 4 / 3, .02, "the fall line of a cone is a radius");
  near(Math.hypot(path.at(-1)[0], path.at(-1)[1]), 150, .1, "distance from the top");
});

test("a fall line stops in a hollow, on level ground and at the edge", () => {
  const down = fallLine(bowl, 150, -60, { step: 4 }), [x, y] = down.at(-1);
  assert.ok(Math.hypot(x, y) < 6, `it stops near the bottom: ${x}, ${y}`);
  assert.ok(down.every((p, i) => !i || p[2] < down[i - 1][2]), "it always goes down");
  assert.equal(fallLine(surface(() => 10), 0, 0).length, 1);
  const off = fallLine(plane, 150, -150, { step: 5 });
  assert.ok(off.at(-1)[0] > 190 && off.at(-1)[0] <= 200, "it stops at the edge");
  assert.deepEqual(fallLine(plane, 900, 0), []);
});

test("a run along a ridge leaves the fall line on both sides", () => {
  const along = Array.from({ length: 11 }, (_, k) => [20, -k * 10]);
  for (const { off } of compare(ridge, along)) near(off, Math.atan2(.6, .2) / RAD, .1, "off angle beside the crest");
  near(compare(ridge, along.map(([, y]) => [0, y]))[5].off, 0, .1, "the crest itself falls to the south");
  const [a, b] = [fallLine(ridge, 4, 0, { length: 100 }), fallLine(ridge, -4, 0, { length: 100 })];
  assert.ok(a.at(-1)[0] - b.at(-1)[0] > 180, "two fall lines from either side of a crest separate");
});

test("smoothing keeps a plane, removes small bumps and leaves the input alone", () => {
  const same = smooth(plane, 20);
  for (const [x, y] of [[0, 0], [90, -60]]) near(sample(same, x, y), sample(plane, x, y), .01);
  const bumpy = surface((x, y) => -y * .5 + Math.sin(x * 2 * Math.PI / 8)), before = bumpy.z.slice();
  assert.ok(downhill(bumpy, 0, 0).slope > 35, "the bumps are steep");
  near(downhill(smooth(bumpy, 20), 0, 0).slope, Math.atan(.5) / RAD, .2, "slope without the bumps");
  assert.deepEqual(bumpy.z, before);
  assert.equal(smooth(plane, 0), plane);
});
