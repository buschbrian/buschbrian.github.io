import assert from "node:assert/strict";
import test from "node:test";
import { balls, shape, strip, surface } from "../projects/utah-ski-runs-3d/pull.js";

// A run 300 m long that goes south, down a 20 degree slope. So the skier's right is west and the left is east.
const DEG = Math.PI / 180, cell = 2, cols = 201, rows = 301, x0 = -200, y0 = 200;
const ground = f => ({ z: Float32Array.from({ length: cols * rows }, (_, i) => f(x0 + (i % cols) * cell, y0 - Math.floor(i / cols) * cell)), cols, rows, cell, x0, y0 });
const line = Array.from({ length: 61 }, (_, i) => [0, 150 - i * 5]), stations = strip({ line, left: line.map(() => 15), right: line.map(() => 15) });
const down = y => y * Math.tan(20 * DEG), read = grid => ({ shape: shape(surface(grid, stations)), balls: balls(grid, stations) });

test("a plain slope pulls to neither side, and every ball stays", () => {
  const { shape: s, balls: b } = read(ground((x, y) => 500 + down(y)));
  assert.equal(s.kind, "straight");
  assert.ok(Math.abs(s.center) < .1);
  assert.ok(b.length > 40 && b.every(v => v.out === 0));
});
test("ground that falls to the west pulls a skier going south to the right", () => {
  const { shape: s, balls: b } = read(ground((x, y) => 500 + down(y) + x * Math.tan(15 * DEG)));
  assert.equal(s.kind, "sideways");
  assert.ok(Math.abs(s.center - 15) < .2);
  assert.ok(b.every(v => v.out >= 0) && b.filter(v => v.out === 1).length > b.length / 2);
});
test("a trough gathers the balls and a ridge sheds them on both sides", () => {
  const trough = read(ground((x, y) => 500 + down(y) + x * x / 100)), ridge = read(ground((x, y) => 500 + down(y) - x * x / 100));
  assert.equal(trough.shape.kind, "trough");
  assert.ok(trough.balls.every(v => v.out === 0));
  assert.equal(ridge.shape.kind, "ridge");
  assert.ok(ridge.balls.some(v => v.out === 1) && ridge.balls.some(v => v.out === -1));
});
