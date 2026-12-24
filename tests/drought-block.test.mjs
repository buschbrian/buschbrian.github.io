import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { COLS, ROWS, buildVolume, core, dateOf, player, readBasins, readEdge, readLines, readShares, readWeeks, runsOf, weekOf } from "../projects/drought-block/model.js";

const base = new URL("../projects/drought-block/", import.meta.url);
const bytes = async (name) => new Uint8Array(gunzipSync(await readFile(new URL(`data/${name}.gz`, base))));
const facts = JSON.parse(await readFile(new URL("data/facts.json", base), "utf8")), page = await readFile(new URL("index.html", base), "utf8");
const posted = JSON.parse(await readFile(new URL("../assets/data/day-3-drought.json", import.meta.url), "utf8"));
const edge = readEdge(await bytes("edge")), weeks = readWeeks(await bytes("weeks"), facts, edge), shares = readShares(await bytes("shares"), facts), basinAt = readBasins(await bytes("basins"));
const at = (day) => weekOf(facts, day), B = facts.basins.length, OCT = at("2026-10-27");
const basinsWith = (cls, w, least) => facts.basins.filter((_, b) => shares.basin(b, cls, w) >= least);

test("the record has every week from January 4, 2000 through December 15, 2026", () => {
  assert.equal(facts.weeks, 1407);
  assert.equal(facts.first, "2000-01-04");
  assert.equal(facts.last, "2026-12-15");
  assert.equal(dateOf(facts, facts.weeks - 1).toISOString().slice(0, 10), facts.last);
  assert.ok(page.includes("1,407 weekly maps from January 4, 2000 through December 15, 2026"));
});

test("October 27, 2026 matches the posted map", () => {
  assert.equal(B, 75);
  assert.equal(basinsWith(3, OCT, 0.1).length, 21);
  assert.equal(facts.basins_with_some_d3["2026-10-27"], 21);
  assert.equal(Math.round(shares.west(2, OCT)), 23);
  assert.equal(basinsWith(2, OCT, 50).length, 15);
  const of = (name) => shares.basin(facts.basins.findIndex((b) => b.name === name), 2, OCT);
  assert.equal(Math.round(of("Jordan")), 98);
  assert.equal(Math.round(of("Middle Snake-Powder")), 96);
  for (const row of posted.basins) {
    const b = facts.basins.findIndex((v) => v.huc6 === row.huc6);
    assert.ok(Math.abs(shares.basin(b, 2, OCT) - row.d2_or_worse_pct) < 0.25, `${row.name}: ${shares.basin(b, 2, OCT)} against ${row.d2_or_worse_pct}`);
    assert.ok(Math.abs(shares.basin(b, 3, OCT) - row.d3_or_worse_pct) < 0.25, row.name);
  }
});

test("the highest weeks match the posted note", () => {
  let best = at("2016-11-01");
  for (let w = best; w <= OCT; w++) if (shares.west(2, w) > shares.west(2, best)) best = w;
  assert.equal(best, at("2021-07-27"));
  assert.equal(Math.round(shares.west(2, best)), 88);
  assert.equal(Math.round(shares.west(2, at("2026-08-04"))), 47);
  for (let w = 0; w < facts.weeks; w++) assert.ok(shares.west(2, w) <= shares.west(2, best)); // also the highest since 2000
});

test("the drawn maps agree with the measured shares", () => {
  const play = player(weeks), land = edge.reduce((a, d) => a + (d > 0), 0);
  let worst = 0;
  for (let w = 0; w < facts.weeks; w += 13) {
    const map = play.seek(w), n = new Float64Array(6);
    for (let i = 0; i < map.length; i++) if (edge[i] > 0) n[map[i]]++;
    for (let cls = 0, sum = land - n[0]; cls < 5; sum -= n[cls + 1], cls++) worst = Math.max(worst, Math.abs(sum / land * 100 - shares.west(cls, w)));
  }
  assert.ok(worst < 1.6, `${worst} points`); // the measured land also has some coastal water, about 1% of the area
});

test("any week can be opened from any other, and a core reads the same classes", () => {
  const a = player(weeks), b = player(weeks), cells = [[141, 693], [420, 330], [600, 700]].filter(([x, y]) => edge[y * COLS + x] > 0), cores = cells.map(([x, y]) => core(weeks, x, y));
  assert.ok(cells.length > 1);
  for (const w of [1406, 0, 700, 699, 1100, 26, 25]) {
    const map = a.seek(w);
    cells.forEach(([x, y], i) => assert.equal(cores[i][w], map[y * COLS + x]));
  }
  for (let w = 0; w <= 700; w++) b.seek(w);
  assert.deepEqual(a.seek(700), b.seek(700));
  assert.deepEqual(runsOf([0, 3, 3, 0, 4, 5, 3, 0], 2), { count: 5, share: 62.5, longest: 3, from: 4, to: 6 });
});

test("the block of numbers keeps the classes and never skips a solid part", () => {
  const { data, size: [nx, ny, nz], blocks, blockSize: [bx, by] } = buildVolume(weeks, edge, 4, 4);
  assert.equal(nz, Math.ceil(1407 / 4));
  let missed = 0;
  for (let z = 0; z < nz; z += 3) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (data[(z * ny + y) * nx + x] > 51 && edge[Math.min(ROWS - 1, y * 4 + 2) * COLS + Math.min(COLS - 1, x * 4 + 2)] > 0 && blocks[((z >> 3) * by + (y >> 3)) * bx + (x >> 3)] < data[(z * ny + y) * nx + x]) missed++;
  assert.equal(missed, 0);
});

test("the outlines, basins and cities are in place", async () => {
  const lines = readLines(await bytes("lines"), facts);
  for (const group of Object.values(lines)) for (const line of group) for (const [x, y] of line) assert.ok(x >= 0 && x <= 1560 && y >= 0 && y <= 2184);
  const name = (city) => facts.basins[basinAt(...facts.cities[city].map((v) => Math.floor(v / 2))) - 1].name;
  assert.equal(name("Salt Lake City"), "Jordan");
  assert.equal(name("Portland"), "Willamette");
});

test("the sentences about large masses match their dates", () => {
  for (const m of facts.masses) {
    assert.equal(at(m.last) - at(m.first) + 1, m.weeks);
    assert.ok(Object.values(m.states).reduce((a, b) => a + b, 0) <= 100.3);
  }
  const find = (first) => facts.masses.find((m) => m.first === first);
  assert.deepEqual([find("2002-04-09").weeks, find("2012-06-26").weeks, find("2020-04-21").weeks], [167, 243, 161]);
});
