import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { unpack } from "../projects/30-day-map-challenge-explorer/web/packed.js";

const assets = new URL("../projects/30-day-map-challenge-explorer/assets/explore/", import.meta.url);
const M = JSON.parse(await readFile(new URL("day24.json", assets), "utf8"));
async function open(name) {
  const data = gunzipSync(await readFile(new URL(`day24-${name}.bin`, assets)));
  return unpack(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
}
const N = M.reaches, reaches = await open("reaches");
let at = 0;
const take = (Type) => { const a = new Type(reaches, at, N); at += a.byteLength; return a; };
const [step, flow, path, length, days] = Array.from({ length: 5 }, () => take(Float32Array));
const [count, name, top, bottom] = Array.from({ length: 4 }, () => take(Uint16Array)), kind = take(Uint8Array);
const dest = i => M.order[kind[i] & 7], inUtah = i => kind[i] >> 3 & 1, abroad = i => kind[i] >> 4 & 1, pipe = i => kind[i] >> 5, down = i => i + step[i] < 0 ? -1 : i + step[i];
const named = (i, text) => M.streamNames[name[i]] === text;
const way = i => { const list = []; for (; i >= 0; i = down(i)) { assert.ok(list.length < N, "a loop"); list.push(i); } return list; };
const farthest = text => { let best = -1; for (let i = 0; i < N; i++) if (named(i, text) && inUtah(i) && (best < 0 || path[i] > path[best])) best = i; return best; };

test("the files have the sizes that the scene expects", async () => {
  const { cols, rows } = M.grid;
  assert.equal(at, reaches.byteLength);
  assert.equal(count.reduce((s, n) => s + n, 0), M.vertices);
  assert.equal((await open("streams")).byteLength, M.vertices * 8);
  assert.equal((await open("heights")).byteLength, cols * rows * 2);
  assert.equal((await open("runoff")).byteLength, cols * rows);
  assert.equal((await open("basins")).byteLength, cols * rows / 4);
  for (const box of ["wide", "low"]) assert.equal((await open(box)).byteLength, M[box].cols * M[box].rows * 2);
});

test("every stream runs to one end, in one color, and gets no farther from it", () => {
  for (let i = 0; i < N; i++) {
    const j = down(i);
    assert.ok(j < N && j !== i);
    if (j < 0) continue;
    assert.equal(dest(j), dest(i));
    assert.ok(top[j] <= bottom[i] + 1, `${i}: water runs uphill, from ${bottom[i]} to ${top[j]} m`);
    assert.ok(path[j] <= path[i] + .2, `${i}: ${path[i]} to ${path[j]} km`);
  }
  for (let i = 0; i < N; i += 7) way(i);
});

test("the Colorado, the Green and the San Juan go through Lake Powell and on to the Gulf", () => {
  for (const river of ["Green River", "Colorado River", "San Juan River"]) {
    const list = way(farthest(river)), last = list.at(-1);
    assert.equal(dest(last), "gulf");
    assert.ok(named(last, "Colorado River") && path[last] === 0 && bottom[last] === 0 && abroad(last), river);
    assert.ok(length[last] > 120 && length[last] < 200, `${length[last]} km in Mexico`);
    assert.ok(list.some(i => !inUtah(i) && named(i, "Colorado River")), river);
  }
});

test("the Raft River ends in the Pacific, and the Bear River at Great Salt Lake", () => {
  const raft = way(farthest("Raft River")), bear = way(farthest("Bear River"));
  assert.deepEqual(["Raft River", "Snake River", "Columbia River"].filter(r => raft.some(i => named(i, r))).length, 3);
  assert.ok(path[raft.at(-1)] === 0 && bottom[raft.at(-1)] < 5);
  assert.equal(dest(bear.at(-1)), "gsl");
  assert.ok(Math.abs(top[bear.at(-1)] - 1281.7) < 15, `${top[bear.at(-1)]} m`);
});

test("the river miles past the state line are those of the note", () => {
  // 720 miles from the south state line to Mexico, and 1,081 from the Raft River's crossing to the Pacific
  const crossing = river => { const list = way(farthest(river)), last = list.at(-1); return (path[list.findLast(i => inUtah(i))] - (abroad(last) ? length[last] : 0)) / 1.609344; };
  assert.ok(Math.abs(crossing("Green River") - 720) < 3, `${crossing("Green River")}`);
  assert.ok(Math.abs(crossing("Raft River") - 1081) < 3, `${crossing("Raft River")}`);
});

test("both rivers come to the sea, by the reservoirs on their way", async () => {
  const xy = new Float32Array(await open("streams")), first = [0];
  for (let i = 0; i < N; i++) first.push(first[i] + count[i]);
  const points = river => way(farthest(river)).flatMap(i => Array.from({ length: count[i] }, (_, k) => [xy[2 * (first[i] + k)], xy[2 * (first[i] + k) + 1]]));
  const near = (list, lake) => { const { at: [x, y], km2 } = M.lakes.find(l => l.name === lake); return list.some(p => Math.hypot(p[0] - x, p[1] - y) < Math.sqrt(km2) / 2); };
  const colorado = points("Green River"), columbia = points("Raft River");
  for (const lake of ["Lake Powell", "Lake Mead", "Lake Mohave", "Lake Havasu"]) assert.ok(near(colorado, lake), lake);
  for (const lake of ["Brownlee Reservoir", "Hells Canyon Reservoir", "Lake Umatilla"]) assert.ok(near(columbia, lake), lake);
  const { x0, y1, cols, km, step: size, low } = M.wide, wide = new Uint16Array(await open("wide"));
  for (const [x, y] of [colorado.at(-1), columbia.at(-1)]) assert.ok(wide[Math.floor((y1 - y) / km) * cols + Math.floor((x - x0) / km)] * size + low <= 4, `${x}, ${y}`);
});

test("each part of a river starts where the one above it ends", async () => {
  const xy = new Float32Array(await open("streams")), first = [0];
  for (let i = 0; i < N; i++) first.push(first[i] + count[i]);
  for (let i = 0; i < N; i++) {
    const j = down(i), a = 2 * (first[i + 1] - 1), b = 2 * first[j];
    if (j < 0) continue;
    const gap = Math.hypot(xy[a] - xy[b], xy[a + 1] - xy[b + 1]);
    assert.ok(gap < 1, `${M.streamNames[name[i]]}, reach ${i}: ${gap} km`);
  }
});

test("City Creek and Emigration Creek go to the Jordan River in their pipes", () => {
  for (const creek of ["City Creek", "Emigration Creek"]) {
    const i = kind.findIndex((_, k) => pipe(k) && named(k, creek)), j = down(i);
    assert.ok(i >= 0 && named(j, "Jordan River") && length[i] > 3 && length[i] < 12, `${creek}: ${length[i]} km`);
    assert.ok(top[i] > 1290 && top[i] < 1450, `${creek}: ${top[i]} m where the pipe starts`);
    assert.ok(Math.abs(path[i] - path[j] - length[j]) < .2, `${creek}: ${path[i]} km, but the river there is at ${path[j] + length[j]} km`);
  }
});

test("the rivers that leave the United States go through Canada and come back", () => {
  for (const river of ["Kootenai River", "Pend Oreille River", "Myers Creek", "Pasayten River", "Ashnola River"]) {
    let i = -1;
    for (let k = 0; k < N; k++) if (named(k, river) && !abroad(k) && (i < 0 || path[k] > path[i])) i = k;
    const list = way(i), last = list.at(-1);
    assert.ok(list.some(k => abroad(k)), river);
    assert.ok(named(last, "Columbia River") && path[last] === 0, river);
  }
});

test("rain always gets to a stream, an end lake or a sink", async () => {
  const { cols, rows } = M.grid, grid = new Uint8Array(await open("runoff")), done = new Uint8Array(cols * rows);
  const dr = [0, 1, 1, 1, 0, -1, -1, -1], dc = [1, 1, 0, -1, -1, -1, 0, 1];
  for (let k = 0; k < grid.length; k++) {
    const seen = [];
    for (let q = k; !done[q];) {
      done[q] = 2; seen.push(q);
      if (grid[q] >= 8) break;
      const r = Math.floor(q / cols) + dr[grid[q]], c = q % cols + dc[grid[q]];
      assert.ok(r >= 0 && c >= 0 && r < rows && c < cols);
      q = r * cols + c;
      assert.notEqual(done[q], 2, "a loop");
    }
    for (const q of seen) done[q] = 1;
  }
});

test("the numbers are possible", () => {
  for (let i = 0; i < N; i++) {
    assert.ok(flow[i] >= 0 && length[i] > 0 && days[i] >= 0 && count[i] > 1 && top[i] >= bottom[i] && top[i] < 4000, `${i}`);
  }
  assert.deepEqual(M.share, { gulf: 56, pacific: 1, gsl: 12, sevier: 13, closed: 18 });
});
