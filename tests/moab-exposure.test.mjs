import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { Grid, Ground, ORIGIN, feet, sunAt, unpack } from "../projects/moab-exposure/model.js";
import { fromMountain } from "../projects/where-utah-gets-dark/astro.js";

const base = new URL("../projects/moab-exposure/", import.meta.url);
const info = JSON.parse(await readFile(new URL("data/scene.json", base), "utf8"));
const plan = JSON.parse(await readFile(new URL("pipeline/places.json", base), "utf8"));
const grid = async (about, name, margin) => new Grid(about, new Uint8Array(gunzipSync(await readFile(new URL(`local/web/${name}.gz`, base)))), margin);
const { files } = JSON.parse(await readFile(new URL("pipeline/manifest.json", base), "utf8"));
// The grids are in Cloudflare R2. "python projects/moab-exposure/pipeline/bucket.py pull" gets them for the tests that need them.
const here = existsSync(new URL("local/web/far.gz", base)), skip = here ? false : "needs the grids: run bucket.py pull";
const far = here && await grid(info.far, "far", 1000), region = here && await grid(info.region, "region", 2500);

test("a packed grid comes back unchanged", () => {
  // 3 columns, 2 rows: 10 12 11 / 9 300 -5, coded as in pipeline/build.py.
  const v = [[10, 12, 11], [9, 300, -5]], codes = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const d = (i) => v[i][c] - (c ? v[i][c - 1] : 0), e = d(r) - (r ? d(r - 1) : 0);
    codes.push(e << 1 ^ e >> 31);
  }
  const bytes = Uint8Array.from([...codes.map((c) => c >> 8), ...codes.map((c) => c & 255)]);
  assert.deepEqual([...unpack(bytes, 3, 2)], v.flat());
  assert.throws(() => unpack(bytes.subarray(1), 3, 2), /Incomplete/);
});

for (const place of plan.places) {
  test(`${place.id}: the page measures the drop that the data step measured`, { skip }, async () => {
    const p = info.places[place.id];
    const ground = new Ground([far, region, await grid(p.mid, `${place.id}-mid`, 500), await grid(p.near, `${place.id}-near`, 70)]);
    const x = p.edge[0] - ORIGIN[0], z = ORIGIN[1] - p.edge[1];
    const { drop } = ground.lowest(x, z, info.reach);
    assert.ok(Math.abs(drop - p.drop) < 0.2, `${drop} against ${p.drop}`);
    assert.ok(ground.slope(x, z) < info.stand + 3);
    // The four grids agree where they meet.
    const fine = ground.grids[3];
    let gap = 0;
    for (let i = 100; i < fine.cols - 100; i += 40) gap += Math.abs(fine.at(fine.left + i, fine.top + 100) - ground.grids[2].at(fine.left + i, fine.top + 100));
    assert.ok(gap / ((fine.cols - 200) / 40) < 3, "grids do not line up");
    // A ray straight down lands on the ground.
    const hit = ground.hit({ x, y: 5000, z }, { x: 0, y: -1, z: 0 });
    assert.ok(Math.abs(hit.y - ground.at(x, z)) < 0.1);
  });
}

test("the Sun sets at Moab when the almanac says it does", () => {
  // The U.S. Naval Observatory gives 4:59 p.m. Sunset is when the center is 0.833 degrees below the horizon.
  let minute = 12 * 60;
  while (sunAt(fromMountain("2026-11-28", Math.floor(minute / 60), minute % 60)).altitude > -0.833) minute++;
  assert.ok(Math.abs(minute - (16 * 60 + 59)) <= 3, `sunset at minute ${minute}`);
  const noon = sunAt(fromMountain("2026-11-28", 12, 7));
  assert.ok(Math.abs(noon.azimuth - 180) < 2 && Math.abs(noon.altitude - 30) < 1);
});

test("the drops are within 12 feet of the posted maps", () => {
  for (const { id, posted } of plan.places) assert.ok(Math.abs(feet(info.places[id].drop) - posted) <= 12, `${id}: ${feet(info.places[id].drop)} ft against ${posted} ft`);
});

test("the sizes on the opening page match the files", async () => {
  const page = await readFile(new URL("index.html", base), "utf8");
  const total = (kind) => Object.entries(files).filter(([name]) => kind.test(name)).reduce((sum, [, [size]]) => sum + size, 0) / 1e6;
  const [, map, edge] = page.match(/The map is about (\d+) MB, and each edge adds about (\d+) MB/);
  assert.equal(Math.round(total(/^(far|region)/)), Number(map));
  for (const { id } of plan.places) assert.ok(Math.abs(total(new RegExp(`^${id}-`)) - edge) < 1);
});

test("the page and the list of files name the same version", async () => {
  const { version } = JSON.parse(await readFile(new URL("pipeline/manifest.json", base), "utf8"));
  assert.match(await readFile(new URL("scene.js", base), "utf8"), new RegExp(`VERSION = "${version}"`));
});
