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
  // Columns and rows on the 4,800 px scans, as in scripts/holmes-viewpoints/marks.py, turned into angles by the fit in scene.json.
  const boxes = [[196, 150, 4615, 2680], [226, 150, 4615, 2658], [153, 140, 4620, 2675]], off = [], up = [];
  for (const [sheet, name, column, row] of [[0, "Dragon Head", 413, 632], [0, "Isis Temple", 2140, 681], [0, "Osiris Temple", 3053, 746], [0, "Humphreys Peak", 3936, 606], [0, "Kendrick Peak", 4298, 605], [1, "Sitgreaves Mountain", 432, 607], [1, "Marsh Butte", 907, 970],
    [1, "Pollux Temple", 2520, 731], [1, "Scorpion Ridge", 3218, 1070], [2, "Mount Huethawali", 1140, 695], [2, "Mount Trumbull", 1862, 592], [2, "Fossil Mountain", 749, 683], [2, "Fan Island", 2722, 835]]) {
    const [left, right, high, low] = info.sheets[sheet], [from, top, to, end] = boxes[sheet], { x, y, z } = place(name), seen = land.sight(x, y, z);
    off.push([Math.abs(left + (right - left) * (column - from) / (to - from) - (seen.bearing + 360) % 360), name]);
    up.push([Math.abs(high + (low - high) * (row - top) / (end - top) - seen.angle), name]);
  }
  for (const list of [off, up]) list.sort((a, b) => b[0] - a[0]);
  assert.equal(off[0][1], "Isis Temple");
  assert.ok(off[0][0] > 1.5 && off[0][0] < 2, `${off[0]}`);
  assert.ok(off[1][0] < 1 && off[6][0] < .25, `${off}`);
  assert.ok(up[0][0] < 1 && up[6][0] < .25, `${up}`);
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

test("the rock layers meet where the geologic map shows contacts", () => {
  // Six points picked at random on each contact of USGS map I-2688: x and y in meters from the viewpoint, in the order of the layers.
  const contacts = [
    [[11111, 2214], [-259, 12414], [9786, 15689], [1621, 13064], [12521, -6356], [15561, 15794]],
    [[11366, 3899], [-15969, -9116], [-694, -3321], [16711, 1864], [951, -6636], [6251, -3946]],
    [[-14294, -7971], [-2549, 10224], [1196, 14949], [-4354, 10519], [-164, -3851], [14411, 2164]],
    [[14871, 15294], [2096, 13369], [-20134, -1201], [691, 11804], [-8809, -8826], [-14169, -7866]],
    [[20196, 21479], [18706, -911], [10191, -3136], [-19734, -3621], [15746, 15479], [-1664, -6031]],
    [[10211, 14004], [10801, 7414], [9066, -1741], [-18734, 199], [11336, 5159], [-844, -411]],
    [[6666, 3129], [-2189, 11014], [20701, 19904], [-3069, -7206], [-20254, -5521], [-3789, -10886]],
    [[1156, 219], [17921, 5644], [-3814, 7699], [18096, 13579], [-2334, 1719], [921, 694]],
    [[13466, 9569], [-514, 2009], [16151, 13844], [5756, 13309], [3986, 4039], [20211, 18504]],
    [[-5704, 3119], [-5244, -6051], [13476, 10229], [-3109, 5504], [-10909, -7206], [12146, 7529]]
  ];
  const off = contacts.flatMap((list, k) => list.map(([x, y]) => Math.abs(land.heightAt(x, y) - bottom(k, x, y)))).sort((a, b) => a - b);
  assert.ok(off[30] < 30 && off[48] < 60, `${off.map(Math.round)}`);
});

test("the colors of the rock keep their order", () => {
  const light = info.inks.map(tones => tones.map(([r, g, b]) => r + g + b));
  for (const [shade, cliff, slope] of light) assert.ok(shade < cliff && cliff < slope);
  // On the sheets the rim is the palest and the cliffs of the Supai and Redwall are the darkest.
  const cliffs = light.map(l => l[1]), slopes = light.map(l => l[2]);
  assert.equal(slopes.indexOf(Math.max(...slopes)), 0);
  assert.ok([5, 6].includes(cliffs.indexOf(Math.min(...cliffs))));
});

test("the pictures are there and have the right shape", async () => {
  // Width and height from the header of a lossy WebP file.
  for (const [name, wide, high] of [["sheets", 2400, 4080], ["strip", 2080, 112], ["today", 3072, 3072]]) {
    const file = await readFile(new URL(`data/${name}.webp`, base));
    assert.equal(file.toString("latin1", 8, 16), "WEBPVP8 ", name);
    assert.deepEqual([file.readUInt16LE(26) & 16383, file.readUInt16LE(28) & 16383], [wide, high], name);
  }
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
