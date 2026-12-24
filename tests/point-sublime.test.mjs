import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// model.js imports from the root of the site, which Node does not know.
const base = new URL("../projects/point-sublime/", import.meta.url), engine = new URL("../projects/holmes-zion-3d/model.js", import.meta.url);
const source = (await readFile(engine, "utf8")).replace("/projects/lake-bonneville/model.js", new URL("../projects/lake-bonneville/model.js", import.meta.url).href).replace("import.meta.url", JSON.stringify(engine.href));
const { FT, model } = await import("data:text/javascript," + encodeURIComponent(source));
const { LABELS, PLACES, SHEETS } = await import(new URL("places.js", base));
const page = await readFile(new URL("index.html", base), "utf8");
const info = JSON.parse(await readFile(new URL("data/scene.json", base), "utf8"));
const open = async name => new Uint8Array(gunzipSync(await readFile(new URL(`data/${name}.gz`, base))));
const land = model(info, await Promise.all(info.grids.map(g => open(g.name))), await open("plants"));
const place = name => info.places.find(p => p.name === name);
const { cols, rows, cell, count } = info.layers, bytes = await open("layers"), n = cols * rows;
// The height of the bottom of layer k at a point, from the nearest cell.
const bottom = (k, x, y) => { const i = k * n + Math.floor((y - info.layers.y) / cell) * cols + Math.floor((x - info.layers.x) / cell); return bytes[i] << 8 | bytes[count * n + i]; };

test("each data file is small enough for the repository", async () => {
  for (const name of await readdir(new URL("data/", base))) assert.ok((await readFile(new URL("data/" + name, base))).length < 5 * 1024 * 1024, name);
});

test("the summits have about their published heights", () => {
  // Humphreys Peak lies on the coarse outer grid, which lowers a sharp top.
  for (const [name, feet, near] of [["Shiva Temple", 7646, 40], ["Isis Temple", 7012, 40], ["Humphreys Peak", 12633, 150]]) {
    const { x, y } = place(name), high = land.heightAt(x, y) / FT;
    assert.ok(Math.abs(high - feet) < near, `${name}: ${high}`);
  }
});

test("the summits stand on the sheets where the page says they do", () => {
  // Columns on the 4,800 px scans, as in scripts/holmes-viewpoints/marks.py, turned into bearings by the fit in scene.json.
  const boxes = [[196, 4615], [226, 4615], [153, 4620]], off = [];
  for (const [sheet, name, column] of [[0, "Dragon Head", 413], [0, "Isis Temple", 2140], [0, "Osiris Temple", 3053], [0, "Humphreys Peak", 3936], [0, "Kendrick Peak", 4298], [1, "Sitgreaves Mountain", 432], [1, "Marsh Butte", 907],
    [1, "Pollux Temple", 2520], [1, "Scorpion Ridge", 3218], [2, "Mount Huethawali", 1140], [2, "Mount Trumbull", 1862], [2, "Fossil Mountain", 749], [2, "Fan Island", 2722]]) {
    const [left, right] = info.sheets[sheet], [from, to] = boxes[sheet], { x, y, z } = place(name), seen = (land.sight(x, y, z).bearing + 360) % 360;
    off.push([Math.abs(left + (right - left) * (column - from) / (to - from) - seen), name]);
  }
  off.sort((a, b) => b[0] - a[0]);
  assert.equal(off[0][1], "Isis Temple");
  assert.ok(off[0][0] > 1.5 && off[0][0] < 2, `${off[0]}`);
  assert.ok(off[1][0] < 1 && off[6][0] < .25, `${off}`);
});

test("the sheets run around the horizon, with one gap", () => {
  const [east, south, west] = info.sheets;
  assert.ok(Math.abs(south[0] - east[1]) < .5, `${south[0] - east[1]}`);
  assert.ok(west[0] - south[1] > 3.5 && west[0] - south[1] < 4.6, `${west[0] - south[1]}`);
  SHEETS.forEach(({ turn }, i) => assert.ok(turn > info.sheets[i][0] && turn < info.sheets[i][1]));
});

test("the rock layers lie in order and have likely thicknesses", () => {
  assert.equal(bytes.length, 2 * n * count);
  for (let i = 0; i < n; i++) for (let k = 1; k < count; k++) {
    const above = bytes[(k - 1) * n + i] << 8 | bytes[(count + k - 1) * n + i], below = bytes[k * n + i] << 8 | bytes[(count + k) * n + i];
    assert.ok(above > below, `layer ${k} at cell ${i}`);
  }
  const redwall = (bottom(5, -1500, 2700) - bottom(6, -1500, 2700)) / FT;
  assert.ok(redwall > 400 && redwall < 650, `${redwall}`);
  // The rim is the Kaibab, and the river runs below the Tapeats.
  assert.ok(info.station.ground > bottom(0, 0, 0));
  const [x, y] = info.river.flat().reduce((a, b) => Math.hypot(...b) < Math.hypot(...a) ? b : a);
  assert.ok(land.heightAt(x, y) < bottom(count - 1, x, y));
  const drop = (info.station.ground - land.heightAt(x, y)) / FT;
  assert.ok(drop > 4900 && drop < 5300, `${drop}`);
});

test("the text states the right numbers", () => {
  assert.match(page, new RegExp(`About ${Math.round(info.plants / 1000)},000 trees`));
  const { x, y } = place("Shiva Temple");
  assert.ok(Math.hypot(x, y) / 1609.344 > 5 && Math.hypot(x, y) / 1609.344 < 5.5);
  assert.ok(page.includes(SHEETS[0].text), "The page starts with the text of the first sheet");
});

test("the grids meet without a step", () => {
  for (const g of info.grids.slice(0, -1)) for (const part of [.1, .37, .8]) for (const [x, y, dx, dy] of [[g.x, g.y + part * g.rows * g.cell, 1, 0], [g.x + part * g.cols * g.cell, g.y, 0, 1]]) {
    const step = land.heightAt(x + dx * .01, y + dy * .01) - land.heightAt(x - dx * .01, y - dy * .01);
    assert.ok(Math.abs(step) < .1, `${g.name}: ${step}`);
  }
});

test("no plant blocks the viewpoint", () => land.plants.forEach(p => assert.ok(Math.hypot(p.x, p.y) - p.r > 3 && p.h > 1)));

test("every place and label has a position", () => {
  for (const p of [...PLACES, ...LABELS]) assert.ok(p.spot || place(p.at ?? p.name), p.name);
});
