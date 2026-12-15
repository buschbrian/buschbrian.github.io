import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clampOffset, meshBounds, profileExtent, profileLayout, sectionRange, sectionSegments, tickStep,
} from "../projects/grosvenor-arch/lib/section.mjs";
import {
  describeMeasurement, distanceSqToTriangle, distanceToMesh, formatLength, measureParts, planProjector, thin, verifyEndpoints,
} from "../projects/grosvenor-arch/lib/measure.mjs";

const meta = JSON.parse(readFileSync(new URL("../projects/grosvenor-arch/assets/scene-meta.json", import.meta.url), "utf8"));
const span = meta.transform.arch_span_three;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// A closed box from (x0, y0, z0) to (x1, y1, z1), as 12 triangles.
function box(x0, y0, z0, x1, y1, z1, base = 0) {
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const f = [
    [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1],
    [3, 2, 6], [3, 6, 7], [0, 3, 7], [0, 7, 4], [1, 5, 6], [1, 6, 2],
  ];
  return { positions: p.flat(), indices: f.flat().map(i => i + base) };
}

function merge(...meshes) {
  const positions = [];
  const indices = [];
  for (const m of meshes) {
    const base = positions.length / 3;
    positions.push(...m.positions);
    indices.push(...m.indices.map(i => i + base));
  }
  return { positions, indices };
}

test("a north-south plane through a box gives its rectangle outline", () => {
  const { positions, indices } = box(-2, 0, -3, 2, 10, 3);
  const segs = sectionSegments(positions, indices, "ns", 0.5);
  assert.ok(segs.length >= 4);
  for (const s of segs) {
    close(s[4], 0.5);
    close(s[6], 0.5);
  }
  const e = profileExtent(segs);
  close(e.uMin, -3);
  close(e.uMax, 3);
  close(e.yMin, 0);
  close(e.yMax, 10);
});

test("the profile coordinate runs south to north for ns and west to east for ew", () => {
  const { positions, indices } = box(10, 0, -20, 14, 5, -16);
  const ns = profileExtent(sectionSegments(positions, indices, "ns", 12));
  close(ns.uMin, 16);
  close(ns.uMax, 20);
  const ew = profileExtent(sectionSegments(positions, indices, "ew", -18));
  close(ew.uMin, 10);
  close(ew.uMax, 14);
});

test("a plane that misses the mesh gives no segments", () => {
  const { positions, indices } = box(-2, 0, -3, 2, 10, 3);
  assert.deepEqual(sectionSegments(positions, indices, "ns", 5), []);
  assert.equal(profileExtent([]), null);
  assert.equal(profileLayout([], 400, 200), null);
});

// Segments as sorted, rounded endpoint pairs in profile coordinates (u, y).
const segKeys = segs => segs.map(([u0, y0, u1, y1]) => {
  const a = `${u0.toFixed(6)},${y0.toFixed(6)}`;
  const b = `${u1.toFixed(6)},${y1.toFixed(6)}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}).sort();
const key = (u0, y0, u1, y1) => segKeys([[u0, y0, u1, y1]])[0];

test("a vertex that only touches the plane gives no segment", () => {
  assert.deepEqual(sectionSegments([0, 0, 0, 1, 0, -1, 1, 1, 1], [0, 1, 2], "ns", 0), []);
});

test("an edge lying in the plane gives one segment, whichever side the third vertex is on", () => {
  for (const third of [1, -1]) {
    const segs = sectionSegments([0, 0, 0, 0, 1, 0, third, 0, 0], [0, 1, 2], "ns", 0);
    assert.deepEqual(segKeys(segs), [key(0, 0, 0, 1)], `third vertex at x=${third}`);
  }
});

test("an edge in the plane shared by triangles on both sides is given once", () => {
  const positions = [0, 0, 0, 0, 1, 0, 1, 0, 0, -1, 0, 0];
  const segs = sectionSegments(positions, [0, 1, 2, 1, 0, 3], "ns", 0);
  assert.deepEqual(segKeys(segs), [key(0, 0, 0, 1)]);
});

test("a vertex on the plane with the others on both sides gives one segment", () => {
  const segs = sectionSegments([0, 0, 0, 1, 2, 0, -1, 2, 0], [0, 1, 2], "ns", 0);
  assert.deepEqual(segKeys(segs), [key(0, 0, 0, 2)]);
});

test("a box face in the plane gives its outline once, on both sides of the box", () => {
  const { positions, indices } = box(-2, 0, -3, 2, 10, 3);
  const outline = [key(-3, 0, 3, 0), key(-3, 10, 3, 10), key(-3, 0, -3, 10), key(3, 0, 3, 10)].sort();
  for (const x of [-2, 2]) {
    const keys = segKeys(sectionSegments(positions, indices, "ns", x));
    assert.deepEqual(keys, outline, `face at x=${x}`);
    assert.equal(new Set(keys).size, keys.length);
  }
});

test("a flat patch of two faces in the plane gives its outline without the shared diagonal", () => {
  const positions = [0, 0, 0, 0, 0, 2, 0, 2, 2, 0, 2, 0];
  const segs = sectionSegments(positions, [0, 1, 2, 0, 2, 3], "ns", 0);
  assert.deepEqual(segKeys(segs), [key(0, 0, -2, 0), key(-2, 0, -2, 2), key(-2, 2, 0, 2), key(0, 0, 0, 2)].sort());
});

test("a plane through the middle of a box gives each crossing once", () => {
  const { positions, indices } = box(-2, 0, -3, 2, 10, 3);
  const keys = segKeys(sectionSegments(positions, indices, "ns", 0.5));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 8);
});

test("a gap between two pieces stays open", () => {
  const { positions, indices } = merge(box(-1, 0, -10, 1, 4, -6), box(-1, 0, 6, 1, 4, 10));
  const segs = sectionSegments(positions, indices, "ns", 0);
  for (const [u0, , u1] of segs) {
    const lo = Math.min(u0, u1);
    const hi = Math.max(u0, u1);
    assert.ok(hi <= -6 + 1e-9 || lo >= 6 - 1e-9, `segment ${lo}..${hi} crosses the gap`);
  }
});

test("the offset range stays inside the mesh bounds and near the arch", () => {
  const { positions } = box(-120, 0, -30, 80, 60, 25);
  const b = meshBounds(positions);
  const ns = sectionRange(b, "ns", span, 60);
  close(ns.min, Math.max(-120, span[0] - 60));
  close(ns.max, Math.min(80, span[0] + 60));
  close(ns.center, span[0]);
  const ew = sectionRange(b, "ew", span, 60);
  close(ew.min, -30);
  close(ew.max, 25);
  assert.equal(clampOffset(ew, 999), 25);
  assert.equal(clampOffset(ew, Number.NaN), ew.center);
  assert.equal(sectionRange(meshBounds(box(500, 0, 500, 600, 1, 600).positions), "ns", span, 60), null);
});

test("the profile keeps one scale for both axes", () => {
  const { positions, indices } = box(-2, 0, -30, 2, 10, 30);
  const layout = profileLayout(sectionSegments(positions, indices, "ns", 0), 600, 300, 20);
  const w = layout.sx(layout.extent.uMax) - layout.sx(layout.extent.uMin);
  const h = layout.sy(layout.extent.yMin) - layout.sy(layout.extent.yMax);
  close(w / 60, h / 10, 1e-9);
  assert.ok(w <= 560 + 1e-9 && h <= 260 + 1e-9);
  assert.match(layout.path, /^M[\d.]+ [\d.]+L/);
});

test("tick steps are round numbers", () => {
  assert.equal(tickStep(55), 20);
  assert.equal(tickStep(9), 2);
  assert.equal(tickStep(0), 1);
});

test("measurement splits direct, horizontal and rise lengths", () => {
  const p = measureParts([0, 0, 0], [3, 4, 4]);
  close(p.horizontal, 5);
  close(p.rise, 4);
  close(p.direct, Math.hypot(3, 4, 4));
  assert.equal(formatLength(10, "m"), "10.0 m");
  assert.equal(formatLength(10, "ft"), "33 ft");
  const d = describeMeasurement([0, 0, 0], [0, 10, 0], "m", ["arch model", "terrain"]);
  assert.match(d.text, /^Estimate from the model\./);
  assert.match(d.text, /Rise 10\.0 m/);
  assert.match(d.text, /terrain/);
});

test("distance to a triangle covers the face, edges and corners", () => {
  const a = [0, 0, 0];
  const b = [4, 0, 0];
  const c = [0, 0, 4];
  close(distanceSqToTriangle([1, 2, 1], a, b, c), 4);
  close(distanceSqToTriangle([-3, 0, -4], a, b, c), 25);
  close(distanceSqToTriangle([2, 0, -1], a, b, c), 1);
  close(distanceSqToTriangle([3, 0, 3], a, b, c), 2);
  close(distanceSqToTriangle([1, 0, 1], a, [1, 0, 1], [2, 0, 2]), 0);
});

test("distance to a mesh finds the nearest face and skips far triangles", () => {
  const { positions, indices } = box(-2, 0, -3, 2, 10, 3);
  close(distanceToMesh(positions, indices, [0, 5, 3]), 0);
  close(distanceToMesh(positions, indices, [0, 5, 4.5]), 1.5);
  close(distanceToMesh(positions, indices, [0, 12, 0]), 2);
  assert.equal(distanceToMesh(positions, indices, [50, 5, 0], 0.25), Infinity);
  assert.equal(distanceToMesh([], [], [0, 0, 0]), Infinity);
});

test("shared endpoints are kept only on the loaded surface they name", () => {
  const arch = box(-2, 0, -3, 2, 10, 3);
  const terrain = { ...box(-200, -5, -200, 200, 0, 200), innerCut: 0 };
  const onArch = { surface: "arch", pos: [0, 10, 0] };
  const onTerrain = { surface: "terrain", pos: [100, 0, 100] };
  const both = verifyEndpoints([onArch, onTerrain], { arch, terrain });
  assert.deepEqual(both.kept, [onArch, onTerrain]);
  assert.deepEqual(both.dropped, []);

  const noTerrain = verifyEndpoints([onArch, onTerrain], { arch, terrain: null });
  assert.deepEqual(noTerrain.kept, [onArch]);
  assert.deepEqual(noTerrain.dropped.map(d => d.reason), ["unavailable"]);

  const forged = verifyEndpoints([{ surface: "arch", pos: [100, 0, 100] }, { surface: "terrain", pos: [0, 40, 0] }], { arch, terrain });
  assert.deepEqual(forged.kept, []);
  assert.deepEqual(forged.dropped.map(d => d.reason), ["off-surface", "off-surface"]);

  const nothing = verifyEndpoints([onArch], { arch: null, terrain: null });
  assert.deepEqual(nothing.dropped.map(d => d.reason), ["unavailable"]);
});

test("an older endpoint with no surface matches whichever surface holds it", () => {
  const arch = box(-2, 0, -3, 2, 10, 3);
  const terrain = { ...box(-200, -5, -200, 200, 0, 200), innerCut: 0 };
  const r = verifyEndpoints([{ surface: null, pos: [0, 10, 0] }, { surface: null, pos: [50, 0.1, 50] }], { arch, terrain });
  assert.deepEqual(r.kept.map(p => p.surface), ["arch", "terrain"]);
  assert.deepEqual(r.kept[1].pos, [50, 0.1, 50]);
  const unknown = verifyEndpoints([{ surface: null, pos: [50, 30, 50] }], { arch, terrain: null });
  assert.deepEqual(unknown.dropped.map(d => d.reason), ["unavailable"]);
});

test("terrain inside the inner cut is not a valid endpoint", () => {
  const terrain = { ...box(-200, -5, -200, 200, 0, 200), innerCut: 50 };
  const r = verifyEndpoints([{ surface: "terrain", pos: [10, 0, 10] }], { arch: null, terrain });
  assert.deepEqual(r.dropped.map(d => d.reason), ["off-surface"]);
});

test("the locator plan puts north at the top", () => {
  const points = Object.values(meta.flights).flatMap(f => f.points).concat(meta.photos.map(p => p.pos));
  const project = planProjector(points, 300, 300);
  const north = project([0, 0, -100]);
  const south = project([0, 0, 100]);
  assert.ok(north[1] < south[1]);
  for (const p of points) {
    const [x, y] = project(p);
    assert.ok(x >= 0 && x <= 300 && y >= 0 && y <= 300);
  }
  assert.equal(thin([1, 2, 3, 4, 5], 2).at(-1), 5);
  assert.equal(Object.keys(meta.flights).length, 3);
  assert.equal(meta.photos.length, 8);
});
