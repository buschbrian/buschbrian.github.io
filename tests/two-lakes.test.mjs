import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// The models import from the root of the site, which Node does not know.
const root = new URL("..", import.meta.url), base = new URL("projects/two-lakes/", root), day1 = new URL("projects/western-reservoirs-3d/", root);
const text = path => readFile(new URL(path, root), "utf8");
const bonneville = new URL("projects/lake-bonneville/model.js", root).href;
const { unpack } = await import(bonneville);
const source = (await text("projects/two-lakes/model.js")).replace("/projects/lake-bonneville/model.js", bonneville).replace("import.meta.url", JSON.stringify(new URL("model.js", base).href));
const { FT, TABLE, areas, dateOf, dates, dayOf, fill, fineMeters, record, shores, yearOf } = await import("data:text/javascript," + encodeURIComponent(source));
const { CLOSE, STEPS } = await import(new URL("places.js", base));
const levels = JSON.parse(await text("projects/two-lakes/data/levels.json"));
const closeups = JSON.parse(await text("projects/two-lakes/data/closeups.json"));
const scene = JSON.parse(await text("projects/western-reservoirs-3d/data/scene.json"));
const lakes = { mead: record(levels.mead), powell: record(levels.powell) };
const iso = day => dateOf(day).toISOString().slice(0, 10), on = (lake, date) => lakes[lake].at(dayOf(date));
const packed = async (url, cols, rows) => unpack(new Uint8Array(gunzipSync(await readFile(url))), cols, rows);

test("the record has the numbers of the Day 2 note", () => {
  const { mead, powell } = lakes;
  assert.deepEqual([mead.feet.length, iso(mead.first), iso(mead.last)], [33510, "1935-02-02", "2026-10-31"]);
  assert.deepEqual([powell.feet.length, iso(powell.first), iso(powell.last)], [22954, "1963-12-28", "2026-10-31"]);
  assert.deepEqual([mead.peak, iso(mead.peakDay), powell.peak, iso(powell.peakDay)], [1225.83, "1983-07-24", 3708.34, "1983-07-14"]);
  assert.deepEqual([on("mead", "2026-10-31"), on("powell", "2026-10-31")], [1038.85, 3531.9]);
  for (const [lake, low, day, before, old, count] of [["mead", 1037.16, "2026-10-22", "1937-04-20", 1040.58, 87], ["powell", 3516.62, "2026-09-15", "1968-05-15", 3519.92, 62]]) {
    assert.equal(on(lake, day), low);
    assert.equal(iso(lakes[lake].since(dayOf(day), -1)), before);
    let days = 0;
    for (let d = dayOf("2026-01-01"); d <= lakes[lake].last; d++) days += lakes[lake].at(d) < old;
    assert.equal(days, count);
  }
});

test("ground is dated by the last day it was under water", () => {
  for (const lake of Object.values(lakes)) for (const day of [lake.first + 400, dayOf("1983-07-24"), dayOf("2005-04-08"), lake.last]) {
    const table = dates(lake, day), low = lake.low - 1, step = (lake.peak + 1 - low) / TABLE;
    for (let i = 5; i < TABLE; i += 61) {
      const feet = low + (i + .5) * step;
      let last = null; // the slow way: look at every day
      for (let d = day; d >= lake.first; d--) if (lake.at(d) >= feet) { last = d; break; }
      if (last === null) assert.equal(table[i * 2], -1);
      else assert.ok(Math.abs(table[i * 2] - (day - last) / 365.25) < 1e-3, `${feet} ${table[i * 2]} ${(day - last) / 365.25}`);
    }
  }
});

test("each line is a later year, lower down, that the lake has not come back to", () => {
  for (const lake of Object.values(lakes)) {
    const lines = shores(lake, lake.last);
    assert.equal(lines.at(-1).feet, lake.peak);
    lines.forEach(({ feet, year, day }, k) => {
      assert.equal(yearOf(day), year);
      assert.equal(lake.at(day), feet);
      for (let d = day + 1; d <= lake.last; d++) assert.ok(lake.at(d) <= feet);
      if (k) assert.ok(year < lines[k - 1].year && feet > lines[k - 1].feet);
    });
  }
});

test("the tour tells what the record says", () => {
  const said = STEPS.map(step => step.title + " " + step.text), change = (lake, a, b) => on(lake, b) - on(lake, a);
  assert.match(said[0], /six and a half years the water rises 550 feet/);
  assert.equal(Math.round(change("mead", ...STEPS[0].days)), 550);
  assert.match(said[1], /drops more than 100 feet by the end of 1964/);
  assert.ok(change("mead", "1963-03-01", "1964-12-31") < -100);
  assert.match(said[2], /ten days apart/);
  assert.equal(lakes.mead.peakDay - lakes.powell.peakDay, 10);
  assert.match(said[3], /falls 139 feet between July 1999 and April 2005/);
  assert.equal(Math.round(change("powell", ...STEPS[3].days)), -139);
  assert.match(said[5], /Lake Mead is at its lowest since April 1937, and Lake Powell at its lowest since May 1968/);
  for (const { days, view, close } of STEPS) {
    assert.ok(dayOf(days[0]) < dayOf(days[1]));
    if (close) assert.equal(closeups.places[close].lake, view);
  }
});

test("the area under water agrees with the published tables", async () => {
  // USGS SIR 2022-5017 gives 159,143 acres for Lake Powell at 3,700 feet.
  const { reachOf, metersOf } = await import("data:text/javascript," + encodeURIComponent((await text("projects/western-reservoirs-3d/model.js")).replace(/^import .*vessels.*$/m, "const radiusOf = 0, spread = 0;").replace("/projects/lake-bonneville/model.js", bonneville).replace("import.meta.url", JSON.stringify(day1.href))));
  const info = scene.lakes.powell, codes = await packed(new URL("data/powell.gz", day1), info.cols, info.rows), ground = Float32Array.from(codes, code => metersOf(code, info));
  const area = areas(ground, reachOf(ground, info, lakes.powell.peak * FT + info.datum), info.datum, info.cell, lakes.powell.peak);
  assert.ok(Math.abs(area(3700) / 159143 - 1) < .01, area(3700));
  assert.ok(area(3531.9) < area(3600) && area(3600) < area(3700));
});

const ground = {};
for (const name of Object.keys(CLOSE)) {
  const place = closeups.places[name];
  ground[name] = fineMeters(await packed(new URL(`data/${name}.gz`, base), closeups.side, closeups.side), place, closeups.step).map(m => (m - scene.lakes[place.lake].datum) / FT);
}
const spot = (name, e, n) => { const { corner } = closeups.places[name]; return Math.floor((corner[1] - n) / closeups.cell) * closeups.side + Math.floor((e - corner[0]) / closeups.cell); };

test("the close-ups agree with the whole lakes", async () => {
  for (const lake of ["mead", "powell"]) {
    const info = scene.lakes[lake], codes = await packed(new URL(`data/${lake}.gz`, day1), info.cols, info.rows), under = (info.knee - info.zero) * 4;
    for (const name of Object.keys(CLOSE).filter(name => closeups.places[name].lake === lake)) {
      const { corner } = closeups.places[name], off = [];
      // The two grids need not start on the same line, so begin at the first whole coarse cell.
      const col = Math.ceil((corner[0] - info.corner[0]) / info.cell), row = Math.ceil((info.corner[1] - corner[1]) / info.cell);
      const left = Math.round((info.corner[0] + col * info.cell - corner[0]) / closeups.cell), top = Math.round((corner[1] - info.corner[1] + row * info.cell) / closeups.cell);
      for (let r = 20; r < 236; r += 3) for (let c = 20; c < 236; c += 3) {
        let sum = 0;
        for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) sum += ground[name][(top + r * 5 + y) * closeups.side + left + c * 5 + x];
        const code = codes[(row + r) * info.cols + col + c];
        const coarse = (code <= under ? info.zero + code / 4 : info.knee + code - under) - info.datum;
        assert.ok(Number.isFinite(coarse));
        if (coarse / FT < lakes[lake].peak) off.push(Math.abs(sum / 25 - coarse / FT));
      }
      off.sort((a, b) => a - b);
      assert.ok(off.length > 300 && off[off.length >> 1] < 2, `${name}: ${off.length} cells, median ${off[off.length >> 1]} feet`);
    }
  }
});

test("no survey edge is left as dry ground in Boulder Basin", () => {
  // A square of an older water level lies east of Saddle Island in the land model.
  for (let n = 3991800; n < 3994900; n += 50) assert.ok(ground.boulder[spot("boulder", 699250, n)] < 1038, String(n));
});

test("St. Thomas goes under in June 1938 and comes out in 2003", () => {
  const [, e, n] = scene.lakes.mead.places.find(([name]) => name === "St. Thomas townsite"), at = spot("overton", e, n), around = [];
  for (let y = -25; y <= 25; y++) for (let x = -25; x <= 25; x++) around.push(ground.overton[at + y * closeups.side + x]);
  const feet = around.sort((a, b) => a - b)[around.length >> 1];
  let first = lakes.mead.first, last = lakes.mead.last;
  while (lakes.mead.at(first) < feet) first++;
  while (lakes.mead.at(last) < feet) last--;
  assert.equal(iso(first).slice(0, 7), "1938-06");
  assert.equal(yearOf(last), 2003);
  assert.match(STEPS[4].text, /June 1938.*2003/);
});

test("water in a close-up spreads only over connected ground", () => {
  const side = 6, heights = Float32Array.from([1, 1, 9, 1, 1, 1, 1, 1, 9, 1, 1, 1, 1, 1, 9, 1, 1, 1, 1, 1, 9, 1, 1, 1, 1, 1, 9, 1, 1, 1, 1, 1, 9, 1, 1, 1]);
  assert.equal(fill(heights, side, 5, (c, r) => c === 0 && r === 0).reduce((a, b) => a + b), 12);
});

test("each data file is small", async () => {
  for (const name of Object.keys(CLOSE)) assert.ok((await readFile(new URL(`data/${name}.gz`, base))).length < 1e6, name);
});
