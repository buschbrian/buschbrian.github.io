import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// model.js imports from the root of the site, which Node does not know.
const base = new URL("../projects/holmes-zion-3d/", import.meta.url);
const source = (await readFile(new URL("model.js", base), "utf8")).replace("/projects/lake-bonneville/model.js", new URL("../projects/lake-bonneville/model.js", import.meta.url).href).replace("import.meta.url", JSON.stringify(new URL("model.js", base).href));
const { FT, model, sunAt } = await import("data:text/javascript," + encodeURIComponent(source));
const { LABELS, PLACES } = await import(new URL("places.js", base));
const page = await readFile(new URL("index.html", base), "utf8");
const info = JSON.parse(await readFile(new URL("data/scene.json", base), "utf8"));
const open = async name => new Uint8Array(gunzipSync(await readFile(new URL(`data/${name}.gz`, base))));
const land = model(info, await Promise.all(info.grids.map(g => open(g.name))), await open("plants"));
const place = name => info.places.find(p => p.name === name);

test("each data file is small enough for the repository", async () => {
  for (const name of await readdir(new URL("data/", base))) assert.ok((await readFile(new URL("data/" + name, base))).length < 5 * 1024 * 1024, name);
});

test("the summits have about their published heights", () => {
  for (const [name, feet] of [["Smithsonian Butte", 6780], ["The West Temple", 7804], ["Eagle Crags", 6337], ["The Watchman", 6556], ["Bridge Mountain", 6809]]) {
    const { x, y } = place(name), high = land.heightAt(x, y) / FT;
    assert.ok(Math.abs(high - feet) < 30, `${name}: ${high}`);
  }
});

test("the page and the captions state the right distances", () => {
  const miles = name => { const { x, y } = place(name); return Math.hypot(x, y) / 1609.344; };
  assert.ok(miles("Smithsonian Butte") > 1.75 && miles("Smithsonian Butte") < 2);
  assert.ok(miles("The West Temple") > 8 && miles("The West Temple") < 9);
  assert.ok(miles("Eagle Crags") > 3 && miles("Eagle Crags") < 3.6);
  assert.match(page, new RegExp(`About ${Math.round(info.plants / 1000)},000 trees`));
});

test("the plate fits the terrain at the height the page starts with", () => {
  // The top of each summit as Holmes drew it, against the terrain seen from the viewpoint.
  const drawn = name => {
    const { x, y, z } = place(name), { bearing, angle } = land.sight(x, y, z);
    const [at, high] = info.sky.filter(([b]) => Math.abs(b - bearing) < 1.2).reduce((a, b) => b[1] > a[1] ? b : a);
    assert.ok(bearing > info.frame.left && bearing < info.frame.right && Math.abs(at - bearing) < 1, `${name}: ${at} against ${bearing}`);
    return high / angle;
  };
  const butte = drawn("Smithsonian Butte"), temple = drawn("The West Temple");
  assert.ok(Math.abs(butte - 1.25) < .05, `${butte}`);
  assert.ok(temple > 1.4, `The page says that he drew the West Temple taller still: ${temple}`);
});

test("the grids meet without a step", () => {
  for (const g of info.grids.slice(0, -1)) for (const part of [.1, .37, .8]) for (const [x, y, dx, dy] of [[g.x, g.y + part * g.rows * g.cell, 1, 0], [g.x + part * g.cols * g.cell, g.y, 0, 1]]) {
    const step = land.heightAt(x + dx * .01, y + dy * .01) - land.heightAt(x - dx * .01, y - dy * .01);
    assert.ok(Math.abs(step) < .1, `${g.name}: ${step}`);
  }
});

test("no plant blocks the viewpoint", () => land.plants.forEach(p => assert.ok(Math.hypot(p.x, p.y) - p.r > 3 && p.h > 1)));

test("the sun rises in the east, passes south and sets in the west", () => {
  const [morning, noon, evening] = [7, 12, 17].map(h => sunAt(h, info.station.lat));
  assert.ok(morning.x > .5 && evening.x < -.5 && Math.abs(noon.x) < .01 && noon.z > 0 && noon.y > morning.y);
});

test("every place and label has a position", () => {
  for (const p of [...PLACES.slice(1), ...LABELS]) assert.ok(p.spot || place(p.at ?? p.name), p.name);
});
