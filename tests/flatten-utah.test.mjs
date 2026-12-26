import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// model.js imports from the root of the site, which Node does not know.
const base = new URL("../projects/flatten-utah-3d/", import.meta.url);
const source = (await readFile(new URL("model.js", base), "utf8")).replace("/projects/lake-bonneville/model.js", new URL("../projects/lake-bonneville/model.js", import.meta.url).href).replace("import.meta.url", JSON.stringify(new URL("model.js", base).href));
const { FT, ORDER, decode, model, perMile } = await import("data:text/javascript," + encodeURIComponent(source));
const { BOULDER, KIND, SYSTEMS, readable } = await import(new URL("places.js", base));
const info = JSON.parse(await readFile(new URL("data/utah.json", base), "utf8"));
const packed = await Promise.all(["ground.gz", "paper.gz"].map(name => readFile(new URL("data/" + name, base))));
const utah = model(decode(info, ...packed.map(bytes => new Uint8Array(gunzipSync(bytes)))));
const system = id => info.systems.find(s => s.id === id);

// The same measure as the posters, read from the paper and the ground that the page draws.
const measured = Object.fromEntries(ORDER.map(id => [id, []]));
let land = 0;
for (let y = info.south + 1500; y < info.north; y += 3000) for (let x = info.west + 1500; x < info.west + info.cols * info.cell; x += 3000) {
  if (!utah.inUtah(x, y)) continue;
  land++;
  for (const id of ORDER) {
    const paper = utah.paper(id, x, y);
    if (paper) measured[id].push(perMile(paper.h - utah.ground(x, y)));
  }
}

test("each data file is small enough for the repository", () => packed.forEach(bytes => assert.ok(bytes.length < 5 * 1024 * 1024)));

test("the figures on the page are the ones on the Day 22 posters", () => {
  const posted = { utm: [-5.2, 2, 17], spc83: [-3.5, -.1, 9], state: [-2.9, 2.3, 51], regional: [-1.9, .9, 97], local: [-1.4, .5, 99.8] };
  for (const [id, [low, high, within]] of Object.entries(posted)) {
    const s = system(id);
    assert.ok(Math.abs(s.low - low) < .1 && Math.abs(s.high - high) < .06, `${id}: ${s.low} to ${s.high}`);
    assert.equal(id === "local" ? s.within : Math.round(s.within), within, id);
  }
});

test("the paper in the scene gives the same share of Utah within a foot per mile", () => {
  for (const id of ORDER) {
    const share = measured[id].filter(v => Math.abs(v) <= 1).length / measured[id].length * 100;
    assert.ok(Math.abs(share - system(id).within) < 1.2, `${id}: ${share} against ${system(id).within}`);
  }
});

test("the sheets cover what they should", () => {
  for (const id of ["utm", "spc83", "state", "regional"]) assert.ok(measured[id].length / land > .998, `${id} covers ${measured[id].length / land}`);
  assert.ok(Math.abs(measured.local.length / land - .4) < .01);
  for (const id of ORDER) assert.equal(system(id).zones.length, SYSTEMS[id].count);
});

test("the 79 zones have the kinds and the areas on the poster", () => {
  const kinds = {};
  for (const z of system("local").zones) { kinds[z.type] ??= [0, 0]; kinds[z.type][0]++; kinds[z.type][1] += z.miles; }
  for (const [type, count, miles] of [["LC1", 48, 12978], ["TM", 29, 14817], ["OMC", 2, 6068]]) {
    assert.ok(KIND[type]);
    assert.equal(kinds[type][0], count);
    assert.ok(Math.abs(kinds[type][1] - miles) < 30, `${type}: ${kinds[type][1]}`);
  }
});

test("the Boulder Mountain sheet climbs north about as fast as the ground", () => {
  const k = system("local").zones.findIndex(z => z.name === BOULDER), [x0, y0, x1, y1] = system("local").zones[k].box, spots = [];
  for (let y = y0; y < y1; y += 700) for (let x = x0; x < x1; x += 700) { const p = utah.paper("local", x, y); if (p?.zone === k) spots.push([y / 1000, p.h, utah.ground(x, y)]); }
  const mean = j => spots.reduce((sum, s) => sum + s[j], 0) / spots.length;
  const climb = j => { const a = mean(0), b = mean(j); return spots.reduce((sum, s) => sum + (s[0] - a) * (s[j] - b), 0) / spots.reduce((sum, s) => sum + (s[0] - a) ** 2, 0); };
  assert.ok(Math.abs(climb(1) - 72) < 1.5, `paper ${climb(1)} m per km`);
  assert.ok(climb(2) > 45 && climb(2) < 85, `ground ${climb(2)} m per km`);
});

test("statements in the text hold", () => {
  const lowest = Math.min(...utah.sheets.utm.heights.utm) / FT;
  assert.ok(lowest < -1.5 * 5280 && lowest > -1.7 * 5280, `UTM paper at ${lowest} ft`);
  assert.ok(Math.max(...measured.spc83) < 0);
  assert.ok(Math.abs(perMile(3960 * FT) - 1) < .01);
  assert.ok(system("local").zones.filter(z => /^(SR|US|Interstate )\d/.test(z.name)).length > 40);
  assert.ok(system("local").zones.filter(z => z.away > 5).length > 40);
});

test("zone names read as roads and places", () => {
  assert.equal(readable(BOULDER), "SR-12 Boulder–Roundup Flat Summit");
  assert.equal(readable("Interstate 80 Park City-Silver Creek-US40"), "I-80 Park City–Silver Creek–US-40");
  assert.equal(readable("US89 Jct 243-Lake View Drive"), "US-89 Junction 243–Lake View Drive");
});
