import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { gzipSync } from "node:zlib";

// A small made-up trail goes through the page's own loader, walk and map line. Nothing comes from the network.
const root = new URL("../", import.meta.url), home = new URL("projects/grand-wash-flood/", root);
registerHooks({ resolve: (name, context, next) => next(name === "three" ? new URL("projects/30-day-map-challenge-explorer/three/build/three.module.js", root).href : name, context) });
globalThis.location ??= new URL("https://example.org/");
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: true });
globalThis.Option ??= class {};
const parts = new Map(), part = (id) => {
  if (!parts.has(id)) parts.set(id, { textContent: "", clientWidth: 0, add() {}, addEventListener() {}, setAttribute() {}, getContext: () => ({}) });
  return parts.get(id);
};
globalThis.document ??= { getElementById: part, createElement: () => part("made"), activeElement: null };

const THREE = await import("three");
const { loadTrail } = await import(new URL("trail-data.js", home).href);
const { makeTrailWalk } = await import(new URL("trail-walk.js", home).href);
const { makeTrailMap, clockText } = await import(new URL("trail-map.js", home).href);

const X0 = 1100, Y1 = 1000, NX = 3, NY = 2, SIZE = 64, G = 65, N = 33;
const times = Array.from({ length: 59 }, (_, f) => 715 + 2.5 * f), F = times.length;
const ground = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], wet = [[0, 0], [1, 0], [0, 1]];
const SENTINEL = 65535;

// level(minute, tile, column, row) is in centimeters over flat ground at 0, and come(tile, column, row) in tenths of a minute, as in the files
async function trail(level, come = () => 0) {
  const n2 = N * N, heights = new Int16Array(ground.length * G * G + 4), water = new ArrayBuffer(wet.length * n2 * (F * 4 + 2));
  wet.forEach((_, t) => {
    const l = new Int16Array(water, t * F * n2 * 4, F * n2), a = new Uint16Array(water, wet.length * F * n2 * 4 + t * n2 * 2, n2);
    for (let k = 0; k < n2; k++) {
      const c = k % N, r = Math.floor(k / N);
      a[k] = come(t, c, r);
      for (let f = 0, last = 0; f < F; f++) {
        const now = Math.round(level(times[f], t, c, r));
        l[f * n2 + k] = now - last;
        last = now;
      }
    }
  });
  const line = [];
  for (let d = 0; d <= 60; d += 2) line.push([1110 + d * 0.8, 970 - d * 0.8]);
  const J = { box: [X0, Y1, NX, NY, SIZE], tiles: ground, wide: [2, 2, 200], line, road: [[0, 0], [1, 0]], river: [[0, 0], [1, 0]], parking: [], water: { tiles: wet, times } };
  const files = { "trail.json": JSON.stringify(J), "trail_z.bin.gz": gzipSync(new Uint8Array(heights.buffer)), "trail_water.bin.gz": gzipSync(new Uint8Array(water)) };
  globalThis.fetch = async (address) => {
    const name = String(address).split("/").pop();
    assert.ok(name in files, "a file the test does not make: " + address);
    return new Response(files[name]);
  };
  const T = await loadTrail(), canvas = { addEventListener() {} };
  let now = 715;
  const walk = makeTrailWalk({ T, cam: new THREE.PerspectiveCamera(), canvas, getTime: () => now });
  const says = (x, y, m = 715) => {
    T.set((now = m));
    makeTrailMap({ T, walk: Object.assign(Object.create(walk), { here: () => [x, y] }), getTime: () => now }).now();
    return part("trailhere").textContent;
  };
  return { T, walk, says };
}
const NEVER = "Dry here. The model puts no water on this spot";
const between = (m, a, b) => m >= a && m <= b;

test("corners that peak at different times do not add up to water", async () => {
  // Even columns stand 5 cm up early and odd columns late. Halfway between them the level never passes 0.
  const { T, walk, says } = await trail((m, t, c) => (c % 2 ? (between(m, 800, 820) ? 5 : -5) : between(m, 740, 760) ? 5 : -5));
  assert.ok(T.peakAt(1121, 981).depth > 0.04);
  assert.equal(walk.ever(1121, 981), false);
  assert.equal(says(1121, 981), NEVER);
  assert.equal(walk.ever(1120, 980), true);
});

test("water that is gone before the arrival minute is not water", async () => {
  const { T, walk, says } = await trail((m) => (m <= 780 ? 5 : -5), () => 8000);
  assert.ok(T.peakAt(1121, 981).depth > 0.04);
  assert.equal(walk.ever(1121, 981), false);
  assert.equal(says(1121, 981), NEVER);
});

test("water that shows only around the arrival minute, between saved moments, counts", async () => {
  // At 800.9 the level is 2.8 cm. It is held down at 800 and has fallen away by 802.5.
  const { T, walk } = await trail((m) => (m <= 800 ? 10 : -10), () => 8009);
  for (const m of times) {
    T.set(Math.min(m, 859));
    assert.ok(T.levelAt(1121, 981) < 0.012);
  }
  assert.equal(walk.ever(1121, 981), true);
  assert.ok(Math.abs(T.crestAt(1121, 981) - 0.028) < 1e-5);
});

test("a real arrival keeps its message and minute", async () => {
  const { walk, says } = await trail((m) => (m >= 780 ? 40 : -60), () => 7800);
  assert.equal(walk.ever(1121, 981), true);
  assert.equal(says(1121, 981), "Dry here. In the model, water arrives at " + clockText(780));
  assert.match(says(1121, 981, 800), /^Modeled water here: /);
});

test("ground that stays dry, and ground with no water tile, is never wet", async () => {
  const { T, walk, says } = await trail(() => -60, () => SENTINEL);
  assert.equal(walk.ever(1121, 981), false);
  assert.equal(says(1121, 981), NEVER);
  for (const [x, y] of [[1240, 980], [1240, 900], [X0 - 5, 980], [1120, Y1 + 5]]) {
    assert.equal(T.crestAt(x, y), null);
    assert.equal(walk.ever(x, y), false);
  }
});

test("the never-arrives mark holds the water down as it does on the page", async () => {
  // One node has the mark, which pulls the arrival past the end of the day in the squares around it.
  const { T, walk } = await trail(() => 5, (t, c, r) => (c === 10 && r === 10 ? SENTINEL : 0));
  assert.equal(walk.ever(1120, 980), false);
  assert.equal(walk.ever(1121, 981), false);
  assert.equal(walk.ever(1124, 984), true);
  T.set(859);
  assert.ok(T.levelAt(1121, 981) < -2.9);
});

test("exactly 0.012 m of water counts and less does not", async () => {
  const { T, walk } = await trail(() => 0);
  assert.equal(T.crestAt(1121, 981), 0);
  T.hAt = () => -0.012;
  assert.equal(walk.ever(1121, 981), true);
  T.hAt = () => -0.0119999;
  assert.equal(walk.ever(1121, 981), false);
});

test("play stops at 859, before the last saved moment at 860", async () => {
  // From 857.5 to 860 the first tile goes from -6 to 4 cm and the second from -2 to 6 cm, so at 859 they are at 0 and 2.8 cm.
  const { T, walk } = await trail((m, t) => (m < 857 ? -60 : m < 860 ? (t ? -2 : -6) : t ? 6 : 4));
  assert.ok(T.peakAt(1121, 981).depth > 0.03);
  assert.equal(walk.ever(1121, 981), false);
  assert.equal(walk.ever(1185, 981), true);
  assert.ok(Math.abs(T.crestAt(1185, 981) - 0.028) < 1e-6);
});

test("each side of a tile seam reads its own tile", async () => {
  // The shared nodes differ here on purpose, so a read from the wrong tile shows.
  const { walk } = await trail((m, t) => (t === 1 ? -5 : 5)), x = X0 + SIZE, y = Y1 - SIZE;
  assert.equal(walk.ever(x - 0.001, 981), true);
  assert.equal(walk.ever(x, 981), false);
  assert.equal(walk.ever(1121, y + 0.001), true);
  assert.equal(walk.ever(1121, y), true);
  assert.equal(walk.ever(x - 0.001, y), true);
  assert.equal(walk.ever(x, y), false); // no water tile there
  assert.equal(walk.ever(x + 1, y + 0.001), false);
});

test("the crest matches the page's own levels through the day and leaves the clock alone", async () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const { T } = await trail(() => rnd() * 60 - 30, () => (rnd() < 0.05 ? SENTINEL : Math.round(7000 + rnd() * 1700)));
  const spots = Array.from({ length: 40 }, () => [X0 + rnd() * 128, Y1 - rnd() * 64]);
  spots.push([X0 + 64, 980], [X0 + 63.999, 980], [X0, Y1], [1121, Y1 - 64]);
  T.set(777.7);
  const state = () => [T.U.trK.value, T.U.trM.value, T.U.trA.value.version, T.U.trB.value.version], before = state();
  const crest = spots.map(([x, y]) => T.crestAt(x, y));
  assert.deepEqual(state(), before);

  // Every 0.02 minutes the page's level stays at or under the crest, and it comes within 5 cm where it changes fastest.
  const seen = spots.map(() => -Infinity);
  for (let k = 0; k <= 144 * 50; k++) {
    T.set(715 + k / 50);
    spots.forEach(([x, y], i) => (seen[i] = Math.max(seen[i], T.levelAt(x, y))));
  }
  seen.forEach((v, i) => {
    assert.ok(v <= crest[i] + 1e-9, `${spots[i]}: the page shows ${v} and the crest is ${crest[i]}`);
    assert.ok(crest[i] - v < 0.05);
  });

  // At the minutes where the level bends, the page gives the same number, but for the last digits of the arrival minute.
  const exact = spots.map(([x, y]) => {
    const { come } = T.waterAt(x, y);
    return Math.max(...[859, come - 1.5, come, ...times].filter((m) => between(m, 715, 859)).map((m) => (T.set(m), T.levelAt(x, y))));
  });
  exact.forEach((v, i) => assert.ok(Math.abs(crest[i] - v) < 1e-9, `${spots[i]}: the page shows ${v} and the crest is ${crest[i]}`));
});
