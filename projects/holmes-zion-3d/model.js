import { unpack } from "/projects/lake-bonneville/model.js";

const HOME = new URL("./data/", import.meta.url), RAD = Math.PI / 180;
export const EYE = 1.7;          // m, a standing person
export const FT = .3048;
const DROP = .87 / (2 * 6371000); // the ground falls away with distance, less the usual bending of light
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export const drop = r => DROP * r * r;

export async function get(name, kind, home = HOME) {
  const response = await fetch(new URL(name, home));
  if (!response.ok) throw Error(name);
  if (kind === "json") return response.json();
  return new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export async function load(progress = () => {}, home = HOME) {
  const info = await get("scene.json", "json", home);
  let done = 0;
  const files = await Promise.all([...info.grids.map(g => g.name + ".gz"), "plants.gz"].map(async name => {
    const bytes = await get(name, "", home);
    progress(++done / (info.grids.length + 1));
    return bytes;
  }));
  return model(info, files.slice(0, -1), files.at(-1));
}

// x runs east and y south, in meters from the viewpoint. Heights are meters above sea level.
export function model(info, packed, plantBytes) {
  const grids = info.grids.map((g, i) => ({ ...g, values: Float32Array.from(unpack(packed[i], g.cols, g.rows), v => g.base + v * g.step) }));
  function read(g, x, y) {
    const u = clamp((x - g.x) / g.cell - .5, 0, g.cols - 1.001), v = clamp((y - g.y) / g.cell - .5, 0, g.rows - 1.001);
    const c = Math.floor(u), r = Math.floor(v), i = r * g.cols + c, f = u - c, k = v - r, a = g.values;
    return (a[i] * (1 - f) + a[i + 1] * f) * (1 - k) + (a[i + g.cols] * (1 - f) + a[i + g.cols + 1] * f) * k;
  }
  // How far inside a grid a point is. Each grid blends into the coarser one along its edge, as in the shader.
  const inside = (g, x, y) => clamp(Math.min(x - g.x, y - g.y, g.x + g.cols * g.cell - x, g.y + g.rows * g.cell - y) / (g.cell * 40));
  function heightAt(x, y) {
    let h = 0, left = 1;
    for (const g of grids) {
      const w = g === grids.at(-1) ? 1 : inside(g, x, y);
      if (w > 0) { h += left * w * read(g, x, y); left *= 1 - w; }
      if (left < 1e-6) break;
    }
    return h;
  }
  const n = info.plants, plants = [];
  if (plantBytes.length !== n * 6) throw Error("Incomplete plants");
  const short = (k, i) => (plantBytes[k * n + i] | plantBytes[(k + 1) * n + i] << 8) / 10 - 2000;
  for (let i = 0; i < n; i++) plants.push({ x: short(0, i), y: short(2, i), h: plantBytes[4 * n + i] / 10, r: plantBytes[5 * n + i] / 10 });
  const eye = info.station.ground + EYE;
  // Bearing and angle above level from the viewpoint, in degrees.
  function sight(x, y, z) {
    const r = Math.hypot(x, y);
    return { bearing: Math.atan2(x, -y) / RAD, angle: Math.atan2(z - drop(r) - eye, r) / RAD, r };
  }
  return { info, grids, plants, eye, heightAt, sight };
}

// The sun over the crest on the September equinox. Solar time in hours, 12 at noon.
export function sunAt(hour, lat) {
  const h = (hour - 12) * 15 * RAD, p = lat * RAD;
  const up = Math.cos(p) * Math.cos(h), south = Math.sin(p) * Math.cos(h), west = Math.sin(h);
  return { x: -west, y: up, z: south }; // east, up, south
}
