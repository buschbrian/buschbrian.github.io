import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url), explorer = "/projects/30-day-map-challenge-explorer/";
registerHooks({ resolve: (name, context, next) => {
  if (name === "three") name = explorer + "three/build/three.module.js";
  return next(name.startsWith("/projects/") ? new URL("." + name, root).href : name, context);
} });
const { FT, STATES, curveAt, metersOf, prepare, reachOf, valueAt } = await import("../projects/western-reservoirs-3d/model.js");
const { ASPECT, colorOf, radiusOf, seat } = await import("../projects/western-reservoirs-3d/vessels.js");
const { STEPS } = await import("../projects/western-reservoirs-3d/tour.js");
const { unpack } = await import("../projects/lake-bonneville/model.js");

const read = path => readFileSync(new URL(path, root));
const data = "projects/western-reservoirs-3d/data/";
const page = read("projects/western-reservoirs-3d/index.html").toString();
const day = JSON.parse(read("." + explorer + "assets/explore/day01.json")), scene = JSON.parse(read(data + "scene.json"));
const { reservoirs, whole, regions, all } = prepare(day);
const named = name => reservoirs.find(r => r.name === name);
const share = (item, k) => item.series[k] / item.cap;
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} and ${b}`);

test("every reservoir has a region and a state", () => {
  assert.equal(reservoirs.length, 405);
  assert.equal(whole.length, day.complete);
  for (const r of reservoirs) assert.ok(r.region >= 14 && r.region <= 18 && STATES[r.state], r.name);
  assert.equal(new Set(reservoirs.map(r => r.label)).size, 405);
  assert.equal(regions.reduce((n, g) => n + g.count, 0), whole.length);
});

test("the totals agree with the Day 1 map", () => {
  day.combined.forEach((percent, k) => near(share(all, k) * 100, percent, .051, day.months[k]));
  day.months.forEach((_, k) => near(regions.reduce((sum, g) => sum + g.series[k], 0), all.series[k], 1, "regions"));
});

test("the volume of a cylinder stands for the capacity", () => {
  const volume = acreFeet => Math.PI * ASPECT * radiusOf(acreFeet) ** 3;
  const unit = volume(1e6) / 1e6;
  for (const { cap } of reservoirs) near(volume(cap) / cap / unit, 1, 1e-9, "scale");
  near(volume(3e6) + volume(5e6), volume(8e6), 1e-6, "joined water");
});

test("crowded cylinders stand apart and close to home", () => {
  for (const a of reservoirs) {
    assert.ok(Math.hypot(a.stand.x - a.x, a.stand.y - a.y) < 25, a.name);
    for (const b of reservoirs) if (b.i > a.i) assert.ok(Math.hypot(a.stand.x - b.stand.x, a.stand.y - b.stand.y) > (a.r + b.r) * .99, a.name + " and " + b.name);
  }
});

test("a gap in the record stays a gap", () => {
  assert.equal(valueAt([1, null, 3], 0), 1);
  assert.equal(valueAt([1, null, 3], .5), null);
  assert.equal(valueAt([1, 2, 3], 1.5), 2.5);
});

test("fuller water is darker, and a cylinder stands on the higher ground", () => {
  const bright = v => colorOf(v).reduce((a, b) => a + b);
  for (let v = 0; v < 1; v += .05) assert.ok(bright(v + .05) <= bright(v));
  // On an even slope from -10 to 10, nearly all of the ground is below the cylinder.
  const height = seat(x => x, 0, 0, 10);
  assert.ok(height > 9 && height <= 10, "seat " + height);
});

test("the land of the West unpacks", () => {
  const [, , cols, rows] = scene.west.frame, ground = unpack(gunzipSync(read(data + "west.gz")), cols, rows);
  let high = 0, low = 0;
  for (const v of ground) { high = Math.max(high, v); low = Math.min(low, v); }
  assert.ok(high * 5 > 4000 && high * 5 < 4421, "highest " + high * 5); // Mount Whitney is 4,421 m
  assert.ok(low * 5 >= -90 && low * 5 < -50, "lowest " + low * 5);
});

// Capacity and area tables: USGS 2018 for Lake Powell and Reclamation 2009 for Lake Mead.
for (const [name, feet, acreFeet, within] of [["powell", 3700, 25.17e6, .01], ["mead", 1229, 30.17e6, .025]]) {
  test(name + " holds about what the published table says", () => {
    const info = scene.lakes[name], codes = unpack(gunzipSync(read(data + name + ".gz")), info.cols, info.rows);
    const heights = Float32Array.from(codes, code => metersOf(code, info));
    const full = info.full * FT + info.datum, reach = reachOf(heights, info, full), cell = info.cell ** 2;
    const measure = level => {
      let deep = 0, wet = 0;
      for (let i = 0; i < heights.length; i++) if (reach[i] && heights[i] < level) { deep += level - heights[i]; wet++; }
      return [deep * cell / 1233.48, wet * cell / 4046.86];
    };
    assert.equal(info.full, feet);
    near(measure(full)[0] / acreFeet, 1, within, "full");
    for (const level of [info.dead, info.feet[0], info.feet[10], info.full]) {
      const [volume, acres] = measure(level * FT + info.datum);
      near(curveAt(info.curve, level, 1) / volume, 1, .004, "volume at " + level);
      near(curveAt(info.curve, level, 2) / acres, 1, .02, "acres at " + level);
    }
    // The page says what September would read against the space above the lowest outlets.
    const space = curveAt(info.curve, info.full, 1) - curveAt(info.curve, info.dead, 1), usable = Math.round(named(info.name).series[10] / space * 100);
    assert.ok(page.includes(`${usable}% at ${info.name}`), usable + "% at " + info.name);
    assert.ok(page.includes(`${(measure(full)[0] / 1e6).toFixed(2)} million`), "full volume on the page");
    assert.equal(info.feet.length, day.months.length);
    for (const level of info.feet) assert.ok(level > info.power && level < info.full);
  });
}

test("the tour says what the data says", () => {
  const text = STEPS.map(step => step.title + " " + step.text).join(" "), says = words => assert.ok(text.includes(words), words);
  const percent = (item, k) => Math.round(share(item, k) * 100) + "%", { powell } = scene.lakes;
  says(reservoirs.length + " reservoirs");
  says(`the ${whole.length} reservoirs with full records`);
  says(`averages ${Math.round(powell.feet[10]).toLocaleString("en-US")} feet`);
  says(`Below about ${powell.power.toLocaleString("en-US")} feet`);
  says(`from ${percent(all, 0)} in November to ${percent(all, 6)} in May`);
  assert.equal(Math.max(...all.series), all.series[6]);
  const gains = regions.map(g => [g.series[6] - g.series[0], g.short]).sort((a, b) => b[0] - a[0]);
  assert.deepEqual(gains.slice(0, 2).map(g => g[1]), ["California", "Columbia and Northwest"]);
  for (const name of ["Shasta Lake", "Lake Oroville"]) near(Math.max(...named(name).series) - named(name).series[10], 1.6e6, .05e6, name);
  says(`from ${percent(named("American Falls Reservoir"), 5)} full in April to ${percent(named("American Falls Reservoir"), 10)} in September`);
  says(`Lake Mead is ${percent(named("Lake Mead"), 10)} full and Lake Powell is ${percent(named("Lake Powell"), 10)}`);
  const room = item => item.cap - item.series[10];
  near((room(named("Lake Mead")) + room(named("Lake Powell"))) / room(all), .5, .02, "empty space");
  says(`drops ${Math.round(powell.feet[0] - powell.feet[10])} feet`);
  says(`${Math.round(powell.feet[10] - powell.power)} feet to spare`);
  assert.deepEqual([...regions].sort((a, b) => room(b) - room(a)).slice(0, 2).map(g => g.short), ["Upper Colorado", "Lower Colorado"]);
  for (const code of ["14", "15"]) near(share(regions.find(g => g.code === code), 10), .3, .015, code);
  const utah = 54.335e6; // acres
  says(`Utah ${(all.series[6] / utah).toFixed(1)} feet deep`);
  says(`By September it was ${(all.series[10] / utah).toFixed(1)} feet`);
  for (const step of STEPS) if (step.about) assert.ok(named(step.about) || regions.some(g => g.name === step.about), step.about);
});

test("the page and the note divide the September water the same four ways", () => {
  const note = read("notes/western-reservoir-storage/index.html").toString();
  // Capacities, Reclamation's full levels (Final EIS, Technical Appendix 3) and the September normals in dashboard snapshot b5627547.
  const rows = [
    ["Listed capacity, used on this map", named("Lake Mead").cap, named("Lake Powell").cap],
    ["Reclamation’s own full level", 26.12e6, 23.31e6],
    ["Normal for September, 1991–2020", 13972550, 14591331.67],
    ["Normal for September, 2015–2024", 9722954.67, 11394155]
  ];
  const of = (name, base) => Math.round(named(name).series[10] / base * 100) + "%";
  for (const [title, mead, powell] of rows) {
    const row = `<tr><th scope="row">${title}</th><td>${of("Lake Mead", mead)}</td><td>${of("Lake Powell", powell)}</td></tr>`;
    for (const text of [page, note]) assert.ok(text.includes(row), row);
  }
  // The card uses the same full levels, and the other pages lead here.
  const app = read("projects/western-reservoirs-3d/app.js").toString();
  assert.ok(app.includes(`"Lake Mead": ${rows[1][1] / 1e6}e6, "Lake Powell": ${rows[1][2] / 1e6}e6`));
  for (const path of ["projects/two-lakes/index.html", "notes/two-lakes-two-river-systems/index.html", "projects/30-day-map-challenge-explorer/web/explore.js"]) {
    assert.ok(read(path).includes("/notes/western-reservoir-storage/#percentages"), path);
  }
  assert.ok(note.includes('id="percentages"') && page.includes('id="percentages"'));
  const cap = all.cap - named("Lake Mead").cap - named("Lake Powell").cap + 26.12e6 + 23.31e6;
  assert.ok(note.includes(`would be ${(all.series[10] / cap * 100).toFixed(1)}% instead of ${(share(all, 10) * 100).toFixed(1)}%`));
  assert.ok(note.includes(`Lake Oroville averaged ${of("Lake Oroville", named("Lake Oroville").cap)} full that month, which was ${of("Lake Oroville", 1768286.43)} of its`));
});
