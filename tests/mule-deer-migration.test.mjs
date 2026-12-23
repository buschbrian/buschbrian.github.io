import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../projects/mule-deer-migration/" + path, import.meta.url), "utf8");
const scene = JSON.parse(read("data/scene.json"));
const paper = JSON.parse(read("data/paper.json"));
const note = read("../../notes/south-for-the-winter/index.html");

test("The deer pages give the same trip and deer counts as the data", () => {
  const deer = new Set(scene.routes.map(route => route.d)).size;
  assert.ok(read("index.html").includes(`${scene.routes.length} trips by ${deer} collared deer`));
  assert.ok(note.includes(`${scene.routes.length} trips by ${deer} deer`));
});

test("The note counts the trips that met US 89 on the open stretch", () => {
  // Each crossing holds its time, mile, season and trip.
  const trips = scene.hits.map(([t, mile, fall, trip]) => {
    const { f, a, b } = scene.routes[trip];
    assert.equal(f, fall);
    assert.ok(t > a - 0.01 && t < b + 0.01);
    return [trip, mile];
  });
  const all = new Set(trips.map(([trip]) => trip)).size;
  const open = new Set(trips.filter(([, mile]) => mile >= 48.6 && mile < 55.8).map(([trip]) => trip)).size;
  assert.ok(note.includes(`Of the ${all} tracked trips that met US 89 east of Kanab, ${open} did so`), `${open} of ${all}`);
});

test("The 2024 map lands on the corners of Utah", () => {
  // Local kilometers for the southwest, northwest and southeast corners, then their pixels on the 2024 map.
  const [a, b, c, d, e, f, g, h, i] = paper.m;
  for (const [x, z, u, v] of [[-125.36, 27.63, 79.3, 1479.7], [-105.84, -526.65, 478.7, 226], [320.04, 30.34, 1306, 1728.3]]) {
    const w = g * x + h * z + i;
    const miss = Math.hypot(((a * x + b * z + c) / w) * paper.w - u, ((d * x + e * z + f) / w) * paper.h - v);
    assert.ok(miss < 1, `${miss} pixels`);
  }
});

test("tracks are brightest where the most trips pass, and never outside 0 to 1", async () => {
  const text = read("herd.js").match(/export function shared[\s\S]*?\n}\n/)[0].replace("export ", "");
  const shared = new Function(text + "return shared;")();
  const line = (f, z) => ({ f, p: [[0, z], [10, z]] });
  const use = shared([line(1, 0), line(1, 0), line(1, 0), line(1, 6), line(0, 6), line(0, 6)]);
  assert.equal(use(1, 4.8, 0), 1);
  assert.equal(use(1, 4.8, 6), 0);
  assert.ok(use(0, 4.8, 6) > 0.5, "each season is counted by itself");
  const routes = scene.routes.map((q) => ({ f: q.f, p: Array.from({ length: q.p.length / 2 }, (_, i) => [q.p[2 * i], q.p[2 * i + 1]]) }));
  const all = shared(routes),
    seen = routes.flatMap((q) => q.p.map(([x, z]) => all(q.f, x, z)));
  assert.ok(Math.min(...seen) >= 0 && Math.max(...seen) <= 1);
  assert.ok(Math.max(...seen) > 0.85);
});

test("the small deer on the map can use the skinning of the life-size ones", () => {
  // herd.js swaps this name for a row of its own
  assert.match(read("deer.js").match(/export const SKIN =[\s\S]*?;\n(?=\/\/|const|export)/)[0], /gl_InstanceID/);
  // and none of its own attributes may hide a function the shared code calls
  const names = [...read("herd.js").matchAll(/each\("(\w+)"/g)].map((m) => m[1]);
  assert.equal(names.length, 3);
  for (const name of names) assert.doesNotMatch(read("deer.js"), new RegExp(`\\b${name}\\(`));
});

test("the deer viewer and the film give the model's own counts", async () => {
  const { BONES, V } = await import("../projects/mule-deer-migration/body.js");
  assert.ok(read("turntable.js").includes(`"${BONES.length} bones.`));
  assert.ok(read("turntable.js").includes(`"${V.length} rounded parts`));
  assert.ok(read("pipeline/film.js").includes(`"${V.length} body parts"`));
});
