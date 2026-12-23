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
