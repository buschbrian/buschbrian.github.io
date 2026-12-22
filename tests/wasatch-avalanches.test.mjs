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

test("Wasatch paths carry their watershed's canyon and the page counts match", () => {
  const { counts } = read("sources");
  const page = readFileSync(new URL("../projects/wasatch-avalanches/index.html", import.meta.url), "utf8");
  const inCanyon = name => paths.filter(p => p.canyon === name).length;
  const other = inCanyon("Neffs Canyon") + inCanyon("Parleys Canyon");
  assert.equal(inCanyon("Little Cottonwood"), counts.littleCottonwoodPaths);
  assert.equal(inCanyon("Big Cottonwood"), counts.bigCottonwoodPaths);
  assert.equal(inCanyon("Mill Creek"), counts.millCreekPaths);
  for (const name of ["Alexander's Basin", "Wilson Glades", "Gobblers Knob – West Face"]) {
    assert.equal(paths.find(p => p.name === name)?.canyon, "Mill Creek", name);
  }
  const shown = [...page.matchAll(/data-canyon="([^"]+)"[^>]*>[^<]*<small>(\d+)</g)].map(m => [m[1], Number(m[2])]);
  assert.deepEqual(shown, [
    ["all", paths.length],
    ["Mill Creek", counts.millCreekPaths],
    ["Big Cottonwood", counts.bigCottonwoodPaths],
    ["Little Cottonwood", counts.littleCottonwoodPaths],
    ["other", other]
  ]);
});

test("Wasatch SR-190 follows the Brighton loop and leaves out Guardsman Pass Road", () => {
  const { roads } = read("context");
  const points = roads["SR-190"].flat();
  // The Guardsman Pass switchbacks climb east of the Brighton loop
  assert.ok(Math.max(...points.map(([x]) => x)) < 18500);
  // The south end of the loop
  assert.ok(points.some(([x, y]) => Math.hypot(x - 17971, y - 10234) < 30));
  assert.ok(roads["Mill Creek Canyon Road"].length);
});

test("The canyon drive passes every SR-210 crossing except those only on the bypass", () => {
  const { drive } = read("context");
  const page = readFileSync(new URL("../projects/wasatch-avalanches/index.html", import.meta.url), "utf8");
  const { points, crossings } = drive;
  assert.equal(points[0][2], 0);
  assert.equal(points.at(-1)[2], drive.length_m);
  assert.ok(points.every(([x, y, d], i) =>
    x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM && (!i || d > points[i - 1][2])
  ));
  // From the canyon mouth east to Alta
  assert.ok(points.at(-1)[0] - points[0][0] > 12000);

  const crossed = new Set(crossings.map(([id]) => id));
  const mapped = paths.filter(p => p.highway === "SR-210" && p.intersects_highway);
  assert.ok([...crossed].every(id => mapped.some(p => p.id === id)));
  const missed = mapped.filter(p => !crossed.has(p.id)).map(p => p.name);
  assert.deepEqual(missed, ["Blackjack", "Lower Blackjack"]);
  assert.ok(missed.every(name => page.includes(name)));

  let inside = 0;
  let reach = 0;
  for (const [id, from, to] of crossings) {
    assert.ok(from >= 0 && from < to && to <= drive.length_m, String(id));
    inside += Math.max(0, to - Math.max(from, reach));
    reach = Math.max(reach, to);
  }
  assert.ok(Math.abs(inside - drive.inside_m) < 5);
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
  // x marks a roof found in the lidar with no county footprint
  const county = buildings.filter(b => !b.x);
  assert.equal(county.length, counts.canyonBuildings);
  assert.equal(bstats.in_path, counts.canyonBuildingsInPaths);
  assert.equal(county.filter(b => b.in === 1).length, bstats.in_path);
  assert.equal(lifts.length, counts.cottonwoodSkiLifts);
  assert.equal(lakes.length, counts.alpineLakes);
  for (const line of [...lifts.flatMap(l => l.lines), ...lakes.flatMap(l => l.rings)]) {
    assert.ok(line.length >= 2);
    for (const [x, y] of line) {
      assert.ok(x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM);
    }
  }
  for (const b of buildings) {
    assert.ok(b.r.length >= 3 && b.h >= 2.5 && b.h <= 60);
    for (const [x, y] of b.r) {
      assert.ok(x >= 0 && y >= 0 && x <= meta.spanM && y <= meta.spanM);
    }
  }
});

test("Wasatch roofs come from a named survey and the notes give the same totals", () => {
  const { stats: s, buildings } = read("buildings");
  const page = readFileSync(new URL("../projects/wasatch-avalanches/index.html", import.meta.url), "utf8").replace(/\s+/g, " ");
  const count = keep => buildings.filter(keep).length;
  for (const year of [2023, 2020, 2018]) assert.equal(count(b => b.y === year), s[`roofs_${year}`]);
  assert.equal(count(b => b.x), s.roofs_unmapped);
  assert.equal(count(b => b.e), s.footprints_bare);
  assert.equal(count(b => !b.f && !b.e), s.roofs_schematic);
  for (const b of buildings) {
    assert.equal(Boolean(b.f), Boolean(b.y));
    assert.ok(!b.x || b.f);
    for (const [outer] of b.f ?? []) assert.ok(outer.length >= 3 && outer.every(v => v.length === 3 && v.every(Number.isFinite)));
  }
  assert.ok(page.includes(`shaped ${count(b => b.f && !b.x)} of the county buildings`));
  assert.ok(page.includes(`plus ${s.roofs_unmapped} roofs`));
  assert.ok(page.includes(`Another ${s.roofs_schematic} buildings`));
});
