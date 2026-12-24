import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// model.js imports from the root of the site, which Node does not know.
const base = new URL("../projects/san-rafael-swell/", import.meta.url);
const source = (await readFile(new URL("model.js", base), "utf8")).replace("/projects/lake-bonneville/model.js", new URL("../projects/lake-bonneville/model.js", import.meta.url).href).replace("import.meta.url", JSON.stringify(new URL("model.js", base).href));
const { FT, FULL, TODAY, decode, model, restored, stateAt } = await import("data:text/javascript," + encodeURIComponent(source));
const { LABELS, PLACES, ROCK } = await import(new URL("places.js", base));
const info = JSON.parse(await readFile(new URL("data/swell.json", base), "utf8"));
const packed = await Promise.all(["north.gz", "south.gz", "rock.gz"].map(name => readFile(new URL("data/" + name, base))));
const swell = model(decode(info, ...packed.map(bytes => new Uint8Array(gunzipSync(bytes)))));
const at = (state, x, y) => swell.heightAt(state, x, y);
const spots = [];
for (let y = 1500; y < info.rows * info.cell; y += 2900) for (let x = 1500; x < info.cols * info.cell; x += 2900) spots.push([x, y]);

test("each data file is small enough for the repository", () => packed.forEach(bytes => assert.ok(bytes.length < 5 * 1024 * 1024)));

test("the summits have the heights on the Day 27 poster", () => {
  for (const [name, x, y, kind, feet] of LABELS.filter(label => label[3] === "peak")) {
    let high = 0;
    for (let dy = -100; dy <= 100; dy += 25) for (let dx = -100; dx <= 100; dx += 25) high = Math.max(high, swell.ground(x + dx, y + dy).h);
    const posted = +feet.replace(/\D/g, "");
    // The poster used 10 m cells and this page averages 25 m, so narrow tops lose up to about 50 feet.
    assert.ok(high / FT < posted + 5 && high / FT > posted - 60, `${name} (${kind}): ${high / FT} against ${posted}`);
  }
});

test("the layers stay in order everywhere", () => {
  for (const [x, y] of spots) for (let k = 1; k < info.layers; k++) assert.ok(swell.topOf(k, x, y) >= swell.topOf(k - 1, x, y));
});

test("today is the real ground and restored rock never cuts into it", () => {
  for (const [x, y] of spots) {
    const { h } = swell.ground(x, y);
    assert.equal(at(stateAt(TODAY, info.thickness), x, y), h);
    for (const k of [1, 5, FULL]) assert.ok(at(restored(k), x, y) >= h);
  }
});

test("the layer under the pointer matches the ground while the rock is flat or half bent", () => {
  for (const time of [.3, .6, .99, 1.5, 1.7, 1.8, 1.9, 2]) {
    let count = 0;
    const state = stateAt(time, info.thickness);
    for (const [x, y] of spots.slice(0, 200)) {
      // From about 1.65 the real plateau, with younger rock on it, stands above the restored rock.
      if (state.real && swell.ground(x, y).h > at({ ...state, real: 0 }, x, y)) continue;
      count++;
      const k = swell.layerAt(at(state, x, y) - 2, x, y, state.bend), top = Math.ceil(state.layer);
      assert.ok(k <= top && k >= top - 2, `layer ${k} on top at ${time}, expected about ${top}`);
    }
    assert.ok(count > 120, `only ${count} spots at ${time}`);
  }
});

test("the story lays rock down, then only wears it away, without jumps", () => {
  const some = spots.filter((_, i) => i % 5 === 0), heights = time => some.map(([x, y]) => at(stateAt(time, info.thickness), x, y));
  for (let t = .02; t <= 1; t += .02) heights(t).forEach((h, i) => assert.ok(h >= heights(t - .02)[i] - .01));
  let before = heights(2);
  for (let t = 2.02; t <= 3.001; t += .02) {
    const now = heights(t);
    now.forEach((h, i) => assert.ok(h <= before[i] + .01));
    before = now;
  }
  for (const t of [1, 2, 3]) heights(t - 1e-6).forEach((h, i) => assert.ok(Math.abs(h - heights(t)[i]) < 1, `jump at ${t}`));
});

test("the fold puts the mapped layer, or its neighbor, at the ground", () => {
  let same = 0, near = 0, count = 0;
  for (const [x, y] of spots) {
    const { h, rock } = swell.ground(x, y);
    if (rock > 14) continue;
    const off = Math.abs(swell.layerAt(h, x, y) - rock);
    count++;
    same += off === 0;
    near += off <= 1;
  }
  assert.ok(count > 400 && same / count > .8 && near / count > .97, `${same} and ${near} of ${count}`);
});

test("the words on the page match the data", async () => {
  const page = await readFile(new URL("index.html", base), "utf8"), ground = info.tests.find(t => "same" in t);
  assert.match(page, new RegExp(`${Math.round(ground.same * 100)} percent`));
  const held = info.tests.filter(t => t.name.startsWith("held-out"));
  for (const [key, words] of [["p50", /half of the predicted heights were within about (\d+) to (\d+) feet/], ["p90", /nine in ten within about (\d+) to (\d+) feet/]]) {
    const feet = held.map(t => t[key] / FT), said = page.match(words).slice(1).map(Number);
    assert.ok(Math.abs(Math.min(...feet) - said[0]) < 5 && Math.abs(Math.max(...feet) - said[1]) < 5, `${key}: ${Math.min(...feet)} to ${Math.max(...feet)} ft`);
  }
  const sinbad = PLACES.find(p => p.id === "sinbad"), missing = (swell.topOf(FULL, sinbad.x, sinbad.y) - swell.ground(sinbad.x, sinbad.y).h) / FT;
  assert.ok(Math.abs(missing - 6000) < 500, `${missing} ft`);
  // The rock each place is about is mapped within 600 m of it.
  for (const [id, name] of [["temple", "Wingate"], ["goblin", "Entrada"], ["molen", "Lower Mancos and Ferron"], ["wedge", "Carmel"], ["wedge", "Chinle"], ["sinbad", "Wingate"]]) {
    const { x, y } = PLACES.find(p => p.id === id), k = ROCK.findIndex(r => r[0] === name);
    let found = false;
    for (let dy = -600; dy <= 600; dy += 50) for (let dx = -600; dx <= 600; dx += 50) found ||= swell.ground(x + dx, y + dy).rock === k;
    assert.ok(found, `${name} at ${id}`);
  }
});
