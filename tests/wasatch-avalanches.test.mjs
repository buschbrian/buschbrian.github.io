import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = name => JSON.parse(readFileSync(new URL(`../projects/wasatch-avalanches/${name}.json`, import.meta.url)));
const { meta, paths } = read("paths");
const { highwayIntersectionStats: stats } = read("sources");

test("Wasatch crossings exclude polygons that only approach the highway", () => {
  for (const route of [210, 190]) {
    const nearby = paths.filter(p => p.highway === `SR-${route}`);
    const crossings = nearby.filter(p => p.intersects_highway);
    assert.equal(nearby.length, stats[`sr${route}_30m`]);
    assert.equal(crossings.length, stats[`sr${route}_0m`]);
    assert.ok(nearby.some(p => !p.intersects_highway));
    assert.ok(crossings.every(p => p.dist_hw_m === 0));
  }
  assert.ok(paths.every(p => !p.intersects_highway || p.highway));
});

test("Wasatch profiles retain cumulative distance along the full terrain trace", () => {
  assert.equal(paths.length, meta.count);
  for (const [index, p] of paths.entries()) {
    assert.equal(p.id, index + 1);
    const trace = p.centerline;
    assert.equal(trace[0][3], 0, p.name);
    assert.ok(trace[0][2] > trace.at(-1)[2], p.name);
    assert.ok(Math.abs(trace.at(-1)[3] - p.horiz_m) <= 0.5, p.name);
    assert.ok(trace.every(([x, y, z, d], i) =>
      x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM &&
      z >= 1300 && z <= 3600 && (!i || d > trace[i - 1][3])
    ), p.name);
  }
});

test("Wasatch canyon buildings, ski lifts, and lakes stay inside terrain bounds", () => {
  const { stats: bstats, buildings } = read("buildings");
  const { lifts, lakes } = read("context");
  const { counts } = read("sources");
  assert.equal(buildings.length, counts.canyonBuildings);
  assert.equal(bstats.in_path, counts.canyonBuildingsInPaths);
  assert.equal(buildings.filter(b => b.in === 1).length, bstats.in_path);
  const sourceCounts = { lidar: 0, osm: 0, est: 0 };
  for (const b of buildings) {
    assert.ok(["lidar", "osm", "est"].includes(b.s), b.n || "unnamed");
    sourceCounts[b.s] += 1;
    assert.ok(Number.isFinite(b.h) && b.h >= 2.5 && b.h <= 55);
  }
  assert.equal(sourceCounts.lidar, bstats.lidar_heights);
  assert.equal(sourceCounts.osm, bstats.osm_heights);
  assert.equal(sourceCounts.est, bstats.est_heights);
  assert.equal(sourceCounts.lidar, counts.canyonBuildingsLidarHeight);
  assert.equal(sourceCounts.osm, counts.canyonBuildingsOsmHeight);
  assert.equal(sourceCounts.est, counts.canyonBuildingsEstHeight);
  assert.equal(sourceCounts.lidar + sourceCounts.osm + sourceCounts.est, buildings.length);
  const cliff = buildings.filter(b => b.n === "Cliff Lodge");
  assert.equal(cliff.length, 2);
  assert.ok(cliff.every(b => b.s === "lidar" && b.h >= 2.5 && b.h <= 55));
  assert.ok(Math.max(...cliff.map(b => b.h)) >= 30);
  assert.equal(lifts.length, counts.cottonwoodSkiLifts);
  assert.equal(lakes.length, counts.alpineLakes);
  for (const line of [...lifts.flatMap(l => l.lines), ...lakes.flatMap(l => l.rings)]) {
    assert.ok(line.length >= 2);
    for (const [x, y] of line) {
      assert.ok(x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM);
    }
  }
  for (const b of buildings) {
    assert.ok(b.r.length >= 3);
    for (const [x, y] of b.r) {
      assert.ok(x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM);
    }
  }
});
