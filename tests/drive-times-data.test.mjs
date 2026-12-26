import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url), here = new URL("projects/utah-park-drive-times-3d/", root);
const source = await readFile(new URL("model.js", here), "utf8");
const { ground, line, model, people } = await import("data:text/javascript," + encodeURIComponent(source));
const read = (path, base = root) => readFile(new URL(path, base));
const json = async path => JSON.parse(await read(path));
const unzip = async path => { const b = gunzipSync(await read(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

const land = model(await json("projects/30-day-map-challenge-explorer/assets/explore/day13.json"), new Uint8Array(await unzip("projects/30-day-map-challenge-explorer/assets/explore/day13.bin")));
const D = "projects/utah-park-drive-times-3d/data/", A = "assets/data/day-13-";
const files = [D + "ground.gz", D + "people.gz", D + "routes.json", D + "roads.json", A + "routes.json", A + "roads-west.json", A + "people.json"];
const height = ground(await unzip(D + "ground.gz"), land.w), crowd = people(await unzip(D + "people.gz"));
const scene = await json(D + "routes.json"), roads = await json(D + "roads.json");
const flat = await json(A + "routes.json"), west = await json(A + "roads-west.json"), cells = await json(A + "people.json");
const towns = await json(A + "towns.json"), origins = (await json(A + "origins.json")).rows, homes = (await json(A + "points.json")).towns;
const sum = list => list.reduce((a, b) => a + b, 0), apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pairs = data => data.routes.flatMap((row, t) => row.map((route, k) => [t, k, route])).filter(p => p[2]);

// Albers equal area on the GRS80 ellipsoid, for both projections.
const albers = (lat0, lon0, lat1, lat2) => {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), e = Math.sqrt(e2), rad = Math.PI / 180;
  const q = p => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); };
  const m = p => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const [p0, p1, p2] = [lat0, lat1, lat2].map(v => v * rad), n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)), C = m(p1) ** 2 + n * q(p1);
  const rho = p => a * Math.sqrt(C - n * q(p)) / n;
  return {
    to: (lon, lat) => { const r = rho(lat * rad), t = n * (lon - lon0) * rad; return [r * Math.sin(t), rho(p0) - r * Math.cos(t)]; },
    from: (x, y) => {
      const r = Math.hypot(x, rho(p0) - y), t = Math.atan2(x, rho(p0) - y), goal = (C - (r * n / a) ** 2) / n;
      let p = Math.asin(goal / 2);
      for (let i = 0; i < 8; i++) p += (goal - q(p)) * (1 - e2 * Math.sin(p) ** 2) ** 2 / (2 * (1 - e2) * Math.cos(p));
      return [lon0 + t / n / rad, p / rad];
    },
  };
};
const explorer = albers(40, -112, 34, 46), utah = albers(39.5, -111.5, 37.5, 41.5);
const toFlat = (x, y) => utah.to(...explorer.from(x * 1000, y * 1000));

test("each file is small enough, and the scene's own data stays under 3 MB", async () => {
  const sizes = await Promise.all(files.map(async path => (await read(path)).length));
  sizes.forEach((size, i) => assert.ok(size < 5 * 1024 * 1024, `${files[i]}: ${size}`));
  assert.ok(sum(sizes.slice(0, 4)) < 3e6, `${sum(sizes.slice(0, 4))}`);
  for (const i of [3, 5]) assert.ok(sizes[i] < 420e3, `${files[i]}: ${sizes[i]}`);
});

test("every 2020 resident of Utah is counted once, in both files", () => {
  assert.equal(sum([...crowd.count]), land.population);
  assert.equal(sum(cells.people), land.population);
  assert.equal(cells.total, land.population);
  assert.ok(crowd.count.every(n => n > 0) && crowd.col.every(c => c < land.w) && crowd.row.every(r => r < land.h));
  assert.ok(cells.people.every((n, i) => !i || n <= cells.people[i - 1]));
});

test("people stand in the right place in both projections", () => {
  const near = (x, y, r) => sum([...crowd.count].map((n, i) => apart(land.center(crowd.row[i] * land.w + crowd.col[i]), [x, y]) < r ? n : 0));
  const nearFlat = (x, y, r) => sum(cells.people.map((n, i) => apart([(cells.col[i] + .5) * cells.cell, (cells.row[i] + .5) * cells.cell], [x, y]) < r * 1000 ? n : 0));
  for (const name of ["Salt Lake City", "St. George", "Vernal", "Moab", "Logan"]) {
    const t = scene.towns.find(t => t.name === name), a = near(t.x, t.y, 15), b = nearFlat(...homes[name], 15);
    assert.ok(a > t.people * .9 && Math.abs(a - b) < a * .15, `${name}: ${a} and ${b}`);
  }
});

test("ground heights are right at known places", () => {
  assert.equal(height.length, land.n);
  const at = (lon, lat) => { const [x, y] = explorer.to(lon, lat); return height[land.cell(x / 1000, y / 1000)]; };
  for (const [name, lon, lat, low, high] of [
    ["Great Salt Lake", -112.5, 41.2, 1270, 1290], ["Salt Lake City", -111.89, 40.76, 1280, 1320], ["Kings Peak", -110.373, 40.776, 3700, 4123],
    ["Moab", -109.55, 38.573, 1200, 1290], ["St. George", -113.57, 37.1, 780, 860], ["Las Vegas", -115.14, 36.17, 590, 640],
    ["Death Valley", -116.85, 36.24, -90, -70], ["Humphreys Peak", -111.678, 35.346, 3300, 3851],
  ]) assert.ok(at(lon, lat) >= low && at(lon, lat) <= high, `${name}: ${at(lon, lat)}`);
});

test("towns and their posted times match day-13-towns.json", () => {
  for (const data of [scene, flat]) {
    assert.deepEqual(data.towns.map(t => [t.name, t.people, t.times]), towns.map(t => [t[0], t[3], t[4]]));
    assert.equal(data.routes.length, towns.length);
    assert.ok(data.routes.every(row => row.length === land.parks.length));
  }
  towns.forEach(([, lat, lon], i) => {
    assert.ok(apart([scene.towns[i].x * 1000, scene.towns[i].y * 1000], explorer.to(lon, lat)) < 10);
    assert.ok(apart([flat.towns[i].x, flat.towns[i].y], utah.to(lon, lat)) < 2);
  });
});

test("every posted time has a route", () => {
  const missing = towns.flatMap((t, i) => t[4].map((m, k) => m && !scene.routes[i][k] ? `${t[0]} to ${land.parks[k]}` : null)).filter(Boolean);
  assert.deepEqual(missing, []);
});

test("every route runs from its town to its park with no gaps", () => {
  const goals = land.parks.map(p => land.origins.find(o => o.park === p).xy), flatGoals = land.parks.map(p => origins.find(o => o[1] === p)[2]);
  for (const [data, goal, unit] of [[scene, goals, 1], [flat, flatGoals, 1000]]) for (const [t, k, route] of pairs(data)) {
    const name = `${towns[t][0]} to ${land.parks[k]}`, home = data.towns[t];
    const parts = route.map(s => { const f = data.segments[s < 0 ? ~s : s], p = [[f[0], f[1]], [f.at(-2), f.at(-1)]]; return s < 0 ? p.reverse() : p; });
    for (let i = 1; i < parts.length; i++) assert.deepEqual(parts[i][0], parts[i - 1][1], name);
    const path = line(data, t, k);
    assert.ok(apart(path[0], [home.x, home.y]) < 2.5 * unit, `${name} starts ${apart(path[0], [home.x, home.y])} away`);
    assert.ok(apart(path.at(-1), goal[k]) < .5 * unit, `${name} ends ${apart(path.at(-1), goal[k])} away`);
  }
});

test("each segment is used, and no route doubles back over itself", () => {
  const used = new Set(pairs(scene).flatMap(p => p[2].map(s => s < 0 ? ~s : s)));
  assert.equal(used.size, scene.segments.length);
  for (const [t, k, route] of pairs(scene)) assert.equal(new Set(route.map(s => s < 0 ? ~s : s)).size, route.length, `${towns[t][0]} to ${land.parks[k]}`);
});

test("the scene and the 2D map hold the same routes in their own projections", () => {
  assert.deepEqual(flat.routes, scene.routes);
  assert.equal(flat.segments.length, scene.segments.length);
  scene.segments.forEach((s, i) => {
    assert.equal(s.length, flat.segments[i].length);
    for (let j = 0; j < s.length; j += 2) assert.ok(apart(toFlat(s[j], s[j + 1]), [flat.segments[i][j], flat.segments[i][j + 1]]) < 12);
  });
  land.origins.forEach(o => assert.ok(apart(toFlat(...o.xy), origins.find(r => r[1] === o.park)[2]) < 5));
});

test("the roads cover the neighbor states and lie in the right projection", () => {
  const points = Object.values(roads).flat().flatMap(l => l.flatMap((v, i) => i % 2 ? [] : [[v, l[i + 1]]]));
  assert.ok(points.every(([x, y]) => x >= land.x0 - .1 && x <= land.x0 + land.w + .1 && y <= land.ytop + .1 && y >= land.ytop - land.h - .1));
  assert.deepEqual([west.geometry, west.fields], ["polyline", ["cls", "ref"]]);
  const flatPoints = west.rows.flatMap(r => r[2].flat());
  // Las Vegas, Flagstaff, Grand Junction, Barstow, Green River in Wyoming, and Salt Lake City
  for (const [lon, lat] of [[-115.14, 36.17], [-111.65, 35.19], [-108.55, 39.07], [-117.02, 34.9], [-109.47, 41.53], [-111.89, 40.76]]) {
    const a = explorer.to(lon, lat).map(v => v / 1000), b = utah.to(lon, lat);
    assert.ok(points.some(p => apart(p, a) < 10), `scene ${lon}`);
    assert.ok(flatPoints.some(p => apart(p, b) < 10000), `map ${lon}`);
  }
  // The new file and the Utah roads that the map already has must fall on each other.
  const i15 = west.rows.filter(r => r[1] === "I 15").flatMap(r => r[2].flat());
  assert.ok(i15.some(p => apart(p, homes["Beaver"]) < 5000) && i15.some(p => apart(p, homes["Nephi"]) < 5000));
});
