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

// Two stops on one line, 100 and 700 m away. Trip 0 passes the far stop first.
const small = departures => {
  const data = { stops: ["far", "near"], signs: [["1", "3", "Downtown"]], tripSign: [0, 0, 0] };
  for (const day of ["weekday", "saturday", "sunday"]) {
    data[`${day}Stop`] = [0, 1]; data[`${day}Size`] = departures.map(d => d.length);
    data[`${day}Time`] = Uint32Array.from(departures.flat(), ([time, trip]) => time | trip << 17);
  }
  return schedule(data);
};
const reach = [[0, 700], [1, 100]], hour = 12 * 3600;

test("the list gives the soonest trip, from the shortest walk to it", () => {
  const [only, ...rest] = small([[[hour + 900, 0], [hour + 1800, 1]], [[hour + 1000, 0], [hour + 1900, 1]]]).next("weekday", hour, reach);
  assert.deepEqual([only.stop, only.time, rest.length], [1, hour + 1000, 0]);
});

test("a departure that leaves during the walk is not offered", () => {
  const plan = small([[[hour + 500, 0]], [[hour + 60, 1], [hour + 2000, 2]]]);
  assert.deepEqual(plan.next("weekday", hour, reach).map(f => [f.stop, f.time]), [[1, hour + 2000]]);
  assert.equal(small([[[hour + 500, 0]], [[hour + 60, 1]]]).next("weekday", hour, reach).length, 0);
});

test("an hour runs up to its end, and 10 and 15 minutes are different limits", () => {
  const every = minutes => Array.from({ length: 12 }, (_, i) => [hour - 1800 + i * minutes * 60, 0]);
  const { any, fifteen, ten } = small([every(12), [[hour + 3600, 1]]]).tiers("weekday", 12);
  assert.deepEqual([[...any], [...fifteen], [...ten]], [[0], [0], []]);
});

test("a walk does not start on a path that touches nothing else", () => {
  const data = { a: [0, 1, 3], b: [1, 2, 4], length: [50, 50, 10], x: [0, 50, 100, 40, 50], y: [0, 0, 0, 5, 5], sx: [], sy: [], count: [0, 0, 0] };
  assert.equal(network(data, 1).snap(45, 6).edge, 0);
});

test("a stop's hour gives no wait when service starts or ends in it", () => {
  const { hour: at } = small([[[hour + 600, 0], [hour + 2400, 0], [hour + 4200, 0], [hour + 7800, 0]], [[hour, 1]]]);
  assert.deepEqual(at("weekday", 12, 0), { count: 2, ways: 1, first: hour + 600, last: hour + 7800, wait: Infinity });
  assert.equal(at("weekday", 13, 0).wait, 3600);
  assert.equal(at("weekday", 15, 0).count, 0);
});
