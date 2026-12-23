import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { LAST, NATURAL, PEOPLE, UNKNOWN, between, clock, dateOf, dayNumber, readBurns, readStarts, readStrikes, seasonMove, seasonOf, unpack, yearOf } from "../projects/wildfire-starts/model.js";

const base = new URL("../projects/wildfire-starts/", import.meta.url);
const text = (name) => readFile(new URL(name, base), "utf8");
const json = async (name) => JSON.parse(await text(name));
const bytes = async (name) => new Uint8Array(gunzipSync(await readFile(new URL(`data/${name}.gz`, base))));
const [facts, names, manifest, page, starts] = [await json("data/facts.json"), await json("data/names.json"), await json("pipeline/manifest.json"), await text("index.html"), readStarts(await bytes("starts"))];
const posted = JSON.parse(await readFile(new URL("../assets/data/day-4-wildfire.json", import.meta.url), "utf8"));
const total = (list) => list.reduce((a, b) => a + b, 0);

// Starts of one cause on each day.
const daily = (cause) => { const n = new Uint16Array(LAST); for (let i = 0; i < starts.n; i++) if (starts.cause[i] === cause) n[starts.day[i]]++; return n; };
const natural = daily(NATURAL), people = daily(PEOPLE);

test("the scene has the same starts as the posted maps", () => {
  assert.equal(starts.n, posted.fires);
  assert.equal(between(starts, NATURAL, 0, LAST), posted.by_cause.Natural.starts);
  assert.equal(between(starts, PEOPLE, 0, LAST), posted.by_cause.People.starts);
  assert.equal(between(starts, UNKNOWN, 0, LAST), posted.fires - posted.by_cause.Natural.starts - posted.by_cause.People.starts);
  for (const [cause, about] of [[NATURAL, posted.by_cause.Natural], [PEOPLE, posted.by_cause.People]]) {
    let acres = 0, summer = 0;
    for (let i = 0; i < starts.n; i++) if (starts.cause[i] === cause) { acres += starts.acres(i); summer += [6, 7].includes(dateOf(starts.day[i]).getUTCMonth()); }
    assert.ok(Math.abs(acres / about.acres - 1) < 0.001, `${acres} acres against ${about.acres}`);
    assert.ok(Math.abs(summer / about.starts * 100 - about.july_august_pct) < 0.1);
  }
});

test("the counts for each year add up", () => {
  for (const [cause, name] of [[NATURAL, "natural"], [PEOPLE, "people"], [UNKNOWN, "unknown"]]) {
    facts.starts[name].years.forEach((n, i) => assert.equal(between(starts, cause, dayNumber(1992 + i), dayNumber(1993 + i)), n, `${name} ${1992 + i}`));
  }
});

test("the sentences about days match the starts", () => {
  const half = (n) => { let sum = 0, days = 0; const all = total(n); for (const v of [...n].sort((a, b) => b - a)) { if (sum >= all / 2) break; sum += v; days++; } return days; };
  assert.equal(half(natural), facts.starts.natural.half_days);
  assert.equal(half(people), facts.starts.people.half_days);
  const july = (day) => total(Array.from({ length: 33 }, (_, i) => people[dayNumber(1992 + i, 7, day)]));
  assert.equal(july(4), facts.starts.people.july_4);
  assert.ok(Math.abs(total(Array.from({ length: 24 }, (_, i) => july(8 + i))) / 24 - facts.starts.people.july_8_31_mean) < 0.06);
  // August 17, 2024 had the most natural starts in a day since 2013.
  const day = dayNumber(2024, 8, 17), most = (year) => Math.max(...natural.subarray(dayNumber(year), dayNumber(year + 1)));
  assert.equal(facts.starts.storm_day.index, day);
  assert.equal(natural[day], facts.starts.storm_day.natural);
  assert.ok(most(2013) >= natural[day]);
  for (let d = dayNumber(2014); d < LAST; d++) assert.ok(d === day || natural[d] < natural[day], `day ${d}`);
});

test("the largest 1% of fires hold the share of acres that the page gives", () => {
  const acres = Array.from({ length: starts.n }, (_, i) => starts.acres(i)).sort((a, b) => b - a);
  const share = total(acres.slice(0, Math.round(starts.n / 100))) / total(acres) * 100;
  assert.ok(Math.abs(share - facts.starts.acres.top_1_pct_share) < 0.2, `${share}`);
});

test("the strikes on the storm day are all there", async () => {
  const s = readStrikes(await bytes("strikes"));
  assert.equal(total(s.count), facts.storm.strikes_in_box);
  assert.equal(s.count.reduce((a, c, i) => a + c * s.utah[i], 0), facts.storm.strikes_in_utah);
  assert.ok(s.minute.every((m) => m <= (facts.storm.frames - 1) * facts.storm.step));
  assert.equal(clock(facts.storm.midnight), "4:00 a.m.");
});

test("the burned areas on the ground cover the area that the page gives", async () => {
  const b = readBurns(await bytes("burns"), facts.burns.fires);
  assert.equal(b.corners, facts.burns.corners);
  assert.ok(b.faces.length % 3 === 0 && b.day.every((d) => d < LAST));
  assert.ok(page.includes(`edges of ${facts.burns.fires} large fires`));
  // One layer for each time a cell burned: the first fire, then the second, and so on to four.
  const { cols, rows, cell } = facts.land, layers = await bytes("burned"), n = cols * rows;
  assert.equal(layers.length, n * 8);
  facts.burns.km2_burned_at_least.forEach((km2, k) => {
    let cells = 0;
    for (let i = k * n; i < (k + 1) * n; i++) if (layers[i] || layers[4 * n + i]) cells++;
    const drawn = cells * (cell / 1000) ** 2;
    assert.ok(Math.abs(drawn / km2 - 1) < 0.01, `${drawn} km² against ${km2}`);
  });
});

test("only fires of 1,000 acres or more have a name", () => {
  // A small fire can carry the name of a person or a home.
  for (const i of Object.keys(names)) assert.ok(starts.acres(Number(i)) > 998, names[i]);
});

test("a date keeps its place in the folded calendar", () => {
  assert.equal(seasonOf(dayNumber(2023, 7, 4)), seasonOf(dayNumber(2024, 7, 4)));
  assert.equal(seasonOf(dayNumber(1992)), 0);
  assert.equal(yearOf(LAST - 1), 2024);
  assert.equal(yearOf(LAST), 2025);
});

test("the other years are dark while the date runs through them", () => {
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10), frames = 2.8 * 60, span = (k) => 33 * (214 / LAST) ** k; // years in view, from all of them to one season
  for (const inward of [true, false]) {
    assert.deepEqual(seasonMove(0, inward), [0, inward ? 0 : 1]);
    assert.deepEqual(seasonMove(1, inward), [1, 0]);
    for (let i = 1; i < frames; i++) {
      const [a] = seasonMove((i - 1) / frames, inward), [b, dark] = seasonMove(i / frames, inward);
      const passed = Math.abs(span(ease(b)) - span(ease(a))) * 60; // summers in one second, for a season near the top of the stack
      assert.ok(passed * (1 - dark) < 3, `${passed} summers a second pass while lit`);
    }
  }
});

test("a damaged file is refused", () => {
  assert.throws(() => readStarts(new Uint8Array(25)), /Incomplete/);
  assert.throws(() => unpack(new Uint8Array(11), 3, 2), /Incomplete/);
  assert.throws(() => readStrikes(new Uint8Array(8)), /Incomplete/);
});

test("the sizes on the opening page match the files", async () => {
  const size = async (names) => total(await Promise.all(names.map(async (n) => (await readFile(new URL(`data/${n}`, base))).length)));
  const { "radar.gz": [radar], ...rest } = manifest.files;
  const [, scene, storm] = page.match(/The scene is about (\d+) MB\. The storm adds about (\d+) MB/);
  assert.equal(Math.round((total(Object.values(rest).map(([n]) => n)) + await size(["starts.gz", "burned.gz", "burns.gz", "names.json", "lines.json", "facts.json"])) / 1e6), Number(scene));
  assert.equal(Math.round((radar + await size(["strikes.gz"])) / 1e6), Number(storm));
});

test("the page and the list of files name the same version", async () => {
  assert.match(await text("scene.js"), new RegExp(`VERSION = "${manifest.version}"`));
});
