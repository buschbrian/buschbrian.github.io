import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { arrange, steps } from "../projects/utah-park-drive-times-3d/labels.js";
import { model } from "../projects/utah-park-drive-times-3d/model.js";
import { beats, player } from "../projects/utah-park-drive-times-3d/story.js";
import { FIRST, albers, arrivals, clock, finding, fromPlace, means, minutesOf, nearest, percent, readHash, search, shares, spoken, step, townList, writeHash } from "../projects/utah-park-drive-times-3d/words.js";

const file = path => readFile(new URL("../" + path, import.meta.url));
const json = async path => JSON.parse(await file(path));
const explore = "projects/30-day-map-challenge-explorer/assets/explore/day13";
const bin = await file(explore + ".bin");
const [meta, reach, rows, html] = [await json(explore + ".json"), await json("assets/data/day-13-reach.json"), await json("assets/data/day-13-towns.json"), String(await file("projects/utah-park-drive-times-3d/index.html"))];
const land = model(meta, bin[0] === 0x1f ? gunzipSync(bin) : bin), towns = townList(rows);
const say = parts => parts.map(([text]) => text).join("");
const index = name => towns.findIndex(t => t.name === name);

test("the figures in the page match the posted ones", () => {
  const text = html.replace(/<[^>]+>/g, "");
  assert.ok(text.includes(`Within 4 h 30 min, ${percent(reach.share_at_least_k[270][4])} of Utahns can reach all five parks.`));
  assert.ok(text.includes(`${(reach.population_2020 / 1e6).toFixed(2)} million residents`));
  assert.equal(reach.solved_utc.slice(0, 10), "2026-11-05");
  assert.ok(text.includes("November 5, 2026"));
});

test("the chart uses the posted shares for all five and for each park", () => {
  const all = shares(land, reach);
  assert.equal(all.length, 6);
  for (const m of [165, 240, 270, 300]) assert.equal(all[0][m / 15], reach.share_at_least_k[m][4]);
  assert.equal(Math.round(all[1 + meta.parks.indexOf("Capitol Reef")][16] * 100), 86);
  assert.equal(Math.round(all[1 + meta.parks.indexOf("Zion")][16] * 100), 25);
  const come = arrivals(all[0]);
  assert.equal(come.length, 20);
  assert.equal(come.indexOf(Math.max(...come)), 17, "the largest step is the one that ends at 4 h 30 min");
  for (const list of all) assert.ok(Math.max(...arrivals(list)) <= .34, "every bar fits the chart");
});

test("times and findings read well", () => {
  assert.deepEqual([0, 45, 60, 270, Infinity].map(clock), ["0 min", "45 min", "1 h", "4 h 30 min", "over 5 h"]);
  assert.deepEqual([60, 75, 270].map(spoken), ["1 hour", "1 hour 15 minutes", "4 hours 30 minutes"]);
  assert.equal(step(269.9), 255);
  assert.equal(say(finding(270, .6263, null)), "Within 4 h 30 min, 63% of Utahns can reach all five parks.");
  assert.equal(say(finding(120, 0, null)), "No one in Utah can reach all five parks within 2 h.");
  assert.match(say(finding(165, .0014, null)), /fewer than 1% of Utahns/);
  assert.equal(say(fromPlace(270, [90, Infinity, 120, 180, Infinity], "Blanding")), "From Blanding, three of the five parks are within 4 h 30 min.");
  assert.equal(say(fromPlace(60, [90, 120, 120, 180, 200], "Here")), "From Here, the closest park is 1 h 30 min away.");
});

test("the page says which places are off the raised land", () => {
  const far = land.origins.filter(o => land.times(...o.xy).some(m => m > 300)).map(o => o.park).sort();
  assert.deepEqual(far, ["Canyonlands", "Zion"]);
  for (const name of ["Vernal", "Moab"]) assert.ok(minutesOf(towns[index(name)].times).includes(Infinity), name);
  assert.ok(html.includes("The Zion and Canyonlands visitor centers are each more than 5 hours from at least one other park"));
  assert.ok(html.includes(means({ hours: true })));
  assert.equal(means({ hours: true, name: "Blanding", over: ["Bryce Canyon", "Zion"] }), "Blanding is over 5 h from Bryce Canyon and Zion, so it is on the flat land beside the raised part.");
  assert.match(means({ hours: true, park: "Zion" }), /time to Zion\. The flat land is over 5 h from it\./);
});

test("the hash keeps a view and ignores what it can't read", () => {
  const read = hash => readHash(hash, land.parks, towns);
  assert.deepEqual(read(""), { ...FIRST });
  assert.equal(writeHash(FIRST, land.parks, towns), "");
  for (const more of [{ minutes: 195, park: 1 }, { town: index("St. George"), hours: false }, { at: [12.5, -80.2], minutes: 0 }]) {
    const state = { ...FIRST, ...more };
    assert.deepEqual(read(writeHash(state, land.parks, towns)), state);
  }
  assert.equal(writeHash({ ...FIRST, minutes: 240, park: 4, town: index("Provo") }, land.parks, towns), "#t=240&park=zion&town=provo");
  assert.deepEqual(read("#t=abc&park=yosemite&town=nowhere&at=1,2,3"), { ...FIRST });
  assert.equal(read("#t=9999").minutes, 300);
});

test("every town has its own hash name", () => {
  const seen = new Set(towns.map((t, i) => writeHash({ ...FIRST, town: i }, land.parks, towns)));
  assert.equal(seen.size, towns.length);
});

test("town search puts the closest match first", () => {
  const find = text => search(towns, text).map(i => towns[i].name);
  assert.equal(find("salt")[0], "Salt Lake City");
  assert.ok(find("salt").includes("South Salt Lake"));
  assert.equal(find("st george")[0], "St. George");
  assert.equal(find("Saint George")[0], "St. George");
  assert.equal(find("  PROVO ")[0], "Provo");
  assert.equal(find("city")[0], "Salt Lake City");
  assert.deepEqual(find("zzz"), []);
  assert.equal(find("").length, 6);
});

test("towns land on the scene's grid with times close to the posted ones", () => {
  const [x, y] = albers(40, -112);
  assert.ok(Math.hypot(x, y) < 1e-6);
  const arches = land.origins.find(o => o.park === "Arches").xy, at = albers(38.61651, -109.61967);
  assert.ok(Math.hypot(arches[0] - at[0], arches[1] - at[1]) < 1, "the visitor center is within a kilometer");
  let near = 0, all = 0;
  for (const t of towns) land.times(t.x, t.y).forEach((m, k) => {
    const posted = minutesOf(t.times)[k];
    all++;
    if (m === posted || Math.abs(m - posted) <= 15 || Math.max(m, posted) === Infinity && Math.min(m, posted) >= 285) near++;
  });
  assert.ok(near / all > .98, `${near} of ${all}`);
  assert.equal(nearest(towns, [towns[5].x + 1, towns[5].y]).i, 5);
});

test("the story says what the figures say", () => {
  const list = beats(land), text = list.map(b => b.text).join(" "), all = name => Math.max(...minutesOf(towns[index(name)].times));
  assert.ok(text.includes("At 4 h, 17% of Utahns") && text.includes("By 4 h 30 min it is 63%"));
  assert.equal(list.reduce((s, b) => s + b.seconds, 0), 45);
  for (const b of list) assert.ok((b.sweep ?? 0) < b.seconds);
  for (const name of ["Provo", "Orem", "Lehi", "Spanish Fork", "Payson"]) assert.ok(all(name) <= 240, name);
  for (const name of ["Salt Lake City", "West Valley City", "Sandy", "West Jordan"]) assert.ok(all(name) > 240 && all(name) <= 270, name);
  assert.equal(land.reach[4].reduce((a, b) => Math.min(a, b)), 165, "the first places have all five at 2 h 45 min");
  const salina = towns[index("Salina")], first = [...land.reach[4].keys()].filter(i => land.reach[4][i] === 165).map(land.center);
  assert.ok(first.some(p => Math.hypot(p[0] - salina.x, p[1] - salina.y) < 15), "and some of them are near Salina");
});

test("the story runs, steps and stops", () => {
  const seen = [], ended = [];
  let job = null;
  const options = { act: (b, i) => seen.push(i), done: whole => ended.push(whole), later: f => { job = f; return 1; }, cancel: () => { job = null; } };
  const run = player([{ seconds: 1 }, { seconds: 1 }], options);
  run.play(); job(); job();
  assert.deepEqual([seen, ended, run.on], [[0, 1], [true], false]);
  run.play(); run.stop(); run.stop();
  assert.deepEqual([ended, job], [[true, false], null]);
  const steps = player([{ seconds: 1 }, { seconds: 1 }], { ...options, still: () => true });
  steps.play();
  assert.equal(job, null, "no timer with reduced motion");
  steps.next();
  assert.equal(steps.on, true);
  steps.next();
  assert.equal(steps.on, false);
});

test("labels stay in the room, off the cards and off each other", () => {
  const room = [0, 0, 300, 300], card = [0, 0, 100, 60];
  const item = (id, x, y, more) => ({ id, w: 60, h: 16, firm: true, points: [{ x, y, behind: false }], ...more });
  const items = [item("a", 150, 150), item("b", 152, 152), item("edge", 296, 200), item("under", 40, 30), item("back", 200, 250, { points: [{ x: 200, y: 250, behind: true }] })];
  const out = arrange(items, room, [card]);
  assert.ok(out.has("a") && out.has("edge") && !out.has("under") && !out.has("back"));
  assert.ok(out.get("edge").x + 60 <= 300);
  const boxes = [...out.values()].map(p => [p.x, p.y, p.x + 60, p.y + 16]);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])));
  const again = arrange(items.map(o => ({ ...o, points: o.points.map(p => ({ ...p, x: p.x + 1 })) })), room, [card], out);
  assert.equal(again.get("a").side, out.get("a").side);
});

test("a park name moves aside when that lets every park show", () => {
  const park = (id, x, y) => ({ id, w: 90, h: 18, firm: true, points: [{ x, y, behind: false }] });
  const out = arrange([park("Arches", 302, 360), park("Bryce Canyon", 168, 402), park("Canyonlands", 292, 366), park("Capitol Reef", 216, 375), park("Zion", 124, 421)], [8, 44, 382, 540], []);
  assert.equal(out.size, 5);
});

test("hour labels stand just past their hour", () => {
  const found = steps(land, i => land.reach[4][i]);
  assert.equal(found.get(2).length, 0, "nowhere has all five within 2 h");
  for (const h of [3, 4]) {
    assert.ok(found.get(h).length > 2);
    for (const [x, y] of found.get(h)) assert.ok(land.reach[4][land.cell(x, y)] > h * 60);
  }
});
