import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { openNear } from "../projects/utah-ski-runs-3d/near.js";
import { CODES, balls, codes, shape, strip, surface } from "../projects/utah-ski-runs-3d/pull.js";
import { openRuns } from "../projects/utah-ski-runs-3d/runs.js";

// A run 300 m long that goes south, down a 20 degree slope. So the skier's right is west and the left is east.
const DEG = Math.PI / 180, cell = 2, cols = 201, rows = 301, x0 = -200, y0 = 200;
const ground = f => ({ z: Float32Array.from({ length: cols * rows }, (_, i) => f(x0 + (i % cols) * cell, y0 - Math.floor(i / cols) * cell)), cols, rows, cell, x0, y0 });
const line = Array.from({ length: 61 }, (_, i) => [0, 150 - i * 5]), stations = strip({ line, left: line.map(() => 15), right: line.map(() => 15) });
const down = y => y * Math.tan(20 * DEG), read = grid => ({ shape: shape(surface(grid, stations)), codes: codes(surface(grid, stations)), balls: balls(grid, stations) });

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
  assert.equal(s.side, 1);
  assert.ok(b.every(v => v.out >= 0) && b.filter(v => v.out === 1).length > b.length / 2);
});
test("a trough gathers the balls and a ridge sheds them on both sides", () => {
  const trough = read(ground((x, y) => 500 + down(y) + x * x / 100)), ridge = read(ground((x, y) => 500 + down(y) - x * x / 100));
  assert.equal(trough.shape.kind, "trough");
  assert.ok(trough.balls.every(v => v.out === 0));
  assert.equal(ridge.shape.kind, "ridge");
  assert.ok(ridge.balls.some(v => v.out === 1) && ridge.balls.some(v => v.out === -1));
});
test("the kinds along a run change where the ground changes, and one odd row does not count", () => {
  const { codes: c } = read(ground((x, y) => 500 + down(y) + (y > 0 ? x * x / 100 : -x * Math.tan(15 * DEG))));
  assert.equal(c.length, stations.length);
  assert.equal(CODES[c[10]], "trough");
  assert.equal(CODES[c[50]], "left");
  assert.equal(c.filter((v, i) => i && v !== c[i - 1]).length, 1);
});

const data = new URL("../projects/utah-ski-runs-3d/data/", import.meta.url), bytes = async name => { const b = await readFile(new URL(name, data)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const table = JSON.parse(await readFile(new URL("runs.json", data), "utf8")), resorts = openRuns(table, await bytes("runs.bin")), pulls = JSON.parse(await readFile(new URL("pull.json", data), "utf8"));
const pulled = pulls.runs.map(row => Object.fromEntries(pulls.columns.map((name, i) => [name, row[i]])));

test("every run has edges, and the trees stand beside runs", async () => {
  let k = 0;
  for (const { slug, runs } of resorts) {
    const near = openNear(await bytes(`near/${slug}.bin`), runs); // throws when the bytes do not match the runs
    for (const { line, left, right, sure } of near.ways) {
      assert.ok(line.length === left.length && line.length === right.length && line.length === sure.length);
      assert.ok([...left, ...right].every(v => v > 0 && v <= 32));
      assert.equal(pulled[k++].codes.length, Math.ceil(line.length / 2));
    }
    const { line } = near.ways[0], trees = near.trees(line, 110);
    assert.ok(trees.every(([x, y, tall]) => tall >= 2 && tall < 70 && line.some(p => Math.hypot(p[0] - x, p[1] - y) < 230)), slug);
  }
  assert.equal(k, 1608);
});
test("the sorted runs add up, and the shares are the ones in the text of the page", async () => {
  const runs = resorts.flatMap(r => r.runs), all = runs.reduce((sum, r) => sum + r.length, 0), page = (await readFile(new URL("../index.html", data), "utf8")).replace(/\s+/g, " ");
  for (const r of pulled) assert.ok(Math.abs(pulls.kinds.reduce((sum, k) => sum + r[k], 0) - 100) <= 2);
  const [straight, sideways, trough, ridge] = pulls.kinds.map(k => Math.round(runs.reduce((sum, r, i) => sum + r.length * pulled[i][k], 0) / all));
  assert.ok(page.includes(`about ${straight}% of the runs is straight, ${sideways}% sideways, ${trough}% trough and ${ridge}% ridge`));
  const friend = pulled[runs.findIndex(r => r.name === "Devil's Friend")];
  assert.equal(pulls.kinds[friend.kind], "ridge");
});
