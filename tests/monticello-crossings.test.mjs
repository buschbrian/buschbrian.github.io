import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import test from "node:test";

const at = path => new URL("../projects/monticello-crossings/" + path, import.meta.url);
const read = path => readFileSync(at(path), "utf8");
const counts = JSON.parse(read("data/counts.json"));
const scene = JSON.parse(read("data/scene.json"));
const { stops } = JSON.parse(read("data/close.json"));
const page = read("index.html");
const code = read("scene.js");
const sum = list => list.reduce((a, b) => a + b, 0);
const gap = ([a, b], [c, d]) => Math.hypot(a - c, b - d);
const feet = value => value / 0.3048;

test("The weekly counts add up to the printed totals", () => {
  assert.deepEqual([counts.arch.total, counts.arch.passed], [22947, 22528]);
  assert.deepEqual([counts.culvert.total, counts.culvert.passed], [5900, 2830]);
  for (const { seen, through, total, passed } of [counts.arch, counts.culvert]) {
    assert.equal(seen.length, counts.weeks.length);
    assert.equal(through.length, counts.weeks.length);
    assert.ok(seen.every((value, week) => through[week] <= value && through[week] >= 0));
    assert.ok(Math.abs(sum(seen) / total - 1) < 0.015, `${sum(seen)} of ${total}`);
    assert.ok(Math.abs(sum(through) / passed - 1) < 0.015, `${sum(through)} of ${passed}`);
  }
});

test("The weeks run in order from February 2018 to July 2019", () => {
  assert.deepEqual(counts.weeks[0], [2018, 5]);
  counts.weeks.slice(1).forEach(([year, week], i) => {
    const [y, w] = counts.weeks[i];
    assert.ok((year === y && week === w + 1) || (year === y + 1 && week === 1 && w >= 52), `${y} ${w} to ${year} ${week}`);
  });
  for (const [year, week] of counts.off.arch) {
    const i = counts.weeks.findIndex(([y, w]) => y === year && w === week);
    assert.equal(counts.arch.seen[i], 0);
  }
});

test("The scene gives the totals from the report", () => {
  const say = name => code.match(new RegExp(`${name}: "([^"]+)"`))[1];
  assert.ok(say("arch").includes("Of 22,947 passes on camera, 22,528 went through"));
  assert.ok(say("culvert").includes("Of 5,900 passes, 2,830 went through"));
});

test("Every crossing sits on the road, and the paths meet the two that were watched", () => {
  for (const { name, xz } of scene.under) assert.ok(Math.min(...scene.road.map(p => gap(p, xz))) < 0.2, `${name} is off the road`);
  ["arch", "culvert"].forEach((name, i) => {
    assert.ok(scene.ways[name].length > 10);
    for (const way of scene.ways[name]) assert.ok(Math.min(...way.map(p => gap(p, scene.under[i].xz))) < 0.3, name);
  });
});

test("The fence and the wanted stretch end at the published miles", () => {
  const near = (point, mile) => {
    const [a, b] = [scene.miles[Math.floor(mile)], scene.miles[Math.floor(mile) + 1]], f = mile % 1;
    assert.ok(gap(point, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]) < 0.45, `mile ${mile}`);
  };
  near(scene.fence[0], 62.6);
  near(scene.fence.at(-1), 69.4);
  near(scene.wanted[0], 72);
  near(scene.wanted.at(-1), 89);
});

test("The crossings have their published sizes", () => {
  // length is at the crown, and the ends of the arch and the culvert lean out from there to the floor
  const size = Object.fromEntries(stops.map(({ name, arch: { kind, rise, span, length, bevel = 0 } }) => [name, [kind, ...[rise, span, length, length + 2 * bevel * rise].map(value => +feet(value).toFixed(1))]]));
  assert.deepEqual(size, { arch: ["arch", 10, 15, 59, 94], culvert: ["pipe", 7, 7.5, 60, 81], elk: ["box", 14.5, 26, 54, 54] });
});

test("Each walk meets its crossing on ground the scene has", () => {
  for (const { name, bed, arch, fine } of stops) {
    const off = Math.min(...bed.slice(1).map(([x, z], i) => {
      const [a, b] = bed[i], u = Math.max(0, Math.min(1, ((arch.x - a) * (x - a) + (arch.z - b) * (z - b)) / ((x - a) ** 2 + (z - b) ** 2)));
      return gap([a + (x - a) * u, b + (z - b) * u], [arch.x, arch.z]);
    }));
    // the culvert deer turns back at the mouth
    assert.ok(off < (name === "culvert" ? arch.length / 2 + 8 : arch.span / 2), `${name} ${off}`);
    for (const [x, z] of bed) assert.ok(Math.max(Math.abs(x - fine.cx), Math.abs(z - fine.cz)) < fine.n / 2, `${name} leaves the fine ground`);
  }
});

test("The page says what is counted and what is drawn in", () => {
  for (const words of ["The weekly counts are real", "I measured the bars", "not tracks of real deer", "half are drawn each way", "three times as tall"]) assert.ok(page.includes(words), words);
  assert.match(code, /EX = 3,/);
  assert.match(code, /EACH = 50,/);
});

test("Crash records stay out of the scene", () => {
  for (const file of [...readdirSync(at("pipeline")).map(name => "pipeline/" + name), "index.html", "scene.js", "data/scene.json", "data/close.json", "data/counts.json"])
    if (statSync(at(file)).isFile()) assert.doesNotMatch(read(file), /crash|collision|carcass|roadkill/i, file);
});

test("Every file the scene asks for is there", () => {
  const names = ["heights.bin", "ground.webp", "ground-lite.webp", "corridors.webp", ...stops.flatMap(({ name }) => [`stop-${name}.bin`, `stop-${name}.webp`, `fine-${name}.bin`])];
  for (const name of names) assert.ok(statSync(at("data/" + name)).size > 0, name);
  assert.equal(statSync(at("data/heights.bin")).size, scene.gw * scene.gh * 2);
});
