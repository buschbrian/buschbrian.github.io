import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("/projects/") ? new URL("." + name, root).href : name, context) });
const { acresAt, decode, FT, fromKey, toKey } = await import("../projects/four-rivers-3d/model.js");
const { rivers } = await import("../projects/four-rivers-3d/rivers.js");
const bonneville = await import("../projects/lake-bonneville/model.js");

const read = path => readFileSync(new URL(path, root));
const data = "projects/four-rivers-3d/data/";
const facts = JSON.parse(read(data + "rivers.json"));
// Miles, fall in feet and winding, as printed on the Day 26 posters.
const posters = { sevier: [34, 72, 2.26], musselshell: [27, 117, 2.53], sacramento: [20, 37, 1.84], snake: [30, 193, 2.41] };

test("each river has text, colors and data", () => {
  assert.deepEqual(Object.keys(rivers), Object.keys(facts));
  for (const river of Object.values(rivers)) {
    assert.equal(river.ramp.split(" ").length, 13);
    read("assets/images/" + river.poster + ".jpg");
  }
});

test("the slider scale matches the posters", () => {
  for (const feet of [0, 1, 5, 10, 30]) assert.ok(Math.abs(fromKey(toKey(feet)) - feet) < 1e-9);
});

for (const [name, [miles, fall, winding]] of Object.entries(posters)) {
  test(name + " agrees with its poster and its grids agree with each other", () => {
    const info = facts[name];
    assert.ok(Math.abs(info.miles / miles - 1) < .03, "length " + info.miles);
    assert.ok(Math.abs((info.enters - info.leaves) / FT / fall - 1) < .04, "fall " + (info.enters - info.leaves) / FT);
    assert.ok(Math.abs(info.sinuosity / winding - 1) < .03, "winding " + info.sinuosity);
    for (let i = 1; i < info.path.length; i++) assert.ok(info.path[i][2] <= info.path[i - 1][2] + 1e-6, "water rises downstream");

    const { above, join } = decode(info, gunzipSync(read(data + name + ".gz")));
    const counts = new Array(256).fill(0);
    let early = 0;
    for (let i = 0; i < join.length; i++) {
      counts[join[i]]++;
      // Water never arrives below the height of the ground, apart from the channel itself.
      if (join[i] > 1 && join[i] < 255 && above[i] > join[i] * FT + .03) early++;
    }
    assert.equal(early, 0);
    let cells = 0;
    info.acres.forEach((acres, i) => {
      cells += counts[i + 1];
      assert.ok(Math.abs(cells * info.cell ** 2 / 4046.8564 - acres) <= .51, "acres at " + (i + 1) + " ft");
    });
    assert.equal(acresAt(info, 5), info.acres[4]);
  });
}

test("Lake Bonneville covered the whole Sevier frame along the river", async () => {
  const lake = JSON.parse(read("projects/lake-bonneville/data/lake.json"));
  const highstand = Math.max(...lake.steps.map(step => step[2]));
  assert.ok(typeof bonneville.unpack === "function");
  assert.ok(facts.sevier.enters + 30 * FT < highstand - 50, "river at " + facts.sevier.enters + " m, lake at " + highstand + " m");
});
