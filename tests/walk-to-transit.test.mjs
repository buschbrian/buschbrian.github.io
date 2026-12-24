import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { LIMIT, longestWait, network, schedule, unpack } from "../projects/walk-to-transit/model.js";

const read = name => readFileSync(new URL(`../projects/walk-to-transit/data/${name}`, import.meta.url));
const packed = name => { const b = gunzipSync(read(name)); return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const streets = packed("streets.bin.gz"), stops = packed("stops.bin.gz"), { unit } = JSON.parse(read("ground.json")), clock = JSON.parse(read("clock.json"));
const net = network(streets, unit), plan = schedule(stops);

test("the longest wait counts the departures on both sides of the hour", () => {
  assert.equal(longestWait([0, 10, 25, 30], 5, 28), 15);
  assert.equal(longestWait([10, 25, 30], 5, 28), Infinity);
  assert.equal(longestWait([0, 10], 5, 28), Infinity);
});

test("a walk matches a plain shortest path search", () => {
  const spot = net.snap(3565, 5513, 250), got = net.from(spot), want = new Map([[streets.a[spot.edge], spot.along], [streets.b[spot.edge], streets.length[spot.edge] - spot.along]]);
  const links = new Map(), link = (m, n, d) => { if (!links.has(m)) links.set(m, []); links.get(m).push([n, d]); };
  for (let e = 0; e < net.edges; e++) { link(streets.a[e], streets.b[e], streets.length[e]); link(streets.b[e], streets.a[e], streets.length[e]); }
  let edge = [...want.keys()];
  while (edge.length) {
    const next = new Set();
    for (const m of edge) for (const [n, d] of links.get(m)) { const t = want.get(m) + d; if (t <= LIMIT && t < (want.get(n) ?? Infinity) - 1e-6) { want.set(n, t); next.add(n); } }
    edge = [...next];
  }
  for (let n = 0; n < net.nodes; n++) if (want.has(n)) assert.ok(Math.abs(got[n] - want.get(n)) < .05); else assert.ok(got[n] > LIMIT);
});

test("streets of no length do not trap the walk", () => {
  const data = { a: [0, 1], b: [1, 2], length: [0, .1], x: [0, 0, 1], y: [0, 0, 0], sx: [], sy: [], count: [0, 0] };
  assert.deepEqual([...network(data, 1).walk([[0, 1 / 3]])].map(d => Math.round(d * 100)), [33, 33, 43]);
});

test("Jordan Park: 7 of the 14 stops in the circle, and nothing late or on Sunday", () => {
  const spot = net.snap(3565, 5513, 250), walk = net.from(spot), reach = [];
  let circle = 0;
  stops.node.forEach((n, i) => { if (walk[n] <= LIMIT) reach.push([i, walk[n]]); if (Math.hypot(stops.x[i] * unit - spot.x, stops.y[i] * unit - spot.y) <= LIMIT) circle++; });
  const routes = (day, hour) => [...new Set(plan.next(day, hour * 3600, reach).map(f => stops.signs[f.sign][0]))];
  assert.deepEqual([circle, reach.length], [14, 7]);
  assert.deepEqual(routes("weekday", 12), ["509"]);
  assert.deepEqual([routes("weekday", 22), routes("sunday", 12)], [[], []]);
});

test("frequent service shrinks in the evening, in the model and in the resident counts", () => {
  assert.equal(plan.tiers("weekday", 12).fifteen.size, 512);
  assert.equal(plan.tiers("weekday", 20).fifteen.size, 72);
  assert.ok(clock.weekday[20][1] < clock.weekday[12][1] / 3);
});
