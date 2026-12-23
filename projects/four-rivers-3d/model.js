import { unpack } from "/projects/lake-bonneville/model.js";

export const FT = .3048;
export const TOP = 30 * FT; // the color key ends here, as on the posters
const HOME = new URL("./data/", import.meta.url);

export async function list() {
  const response = await fetch(new URL("rivers.json", HOME));
  if (!response.ok) throw Error("rivers.json");
  return response.json();
}

// One file holds three grids: height above the river, the surface of the river, and the first
// foot of rise that reaches each cell. pipeline/build.py writes them.
export function decode(info, bytes) {
  const n = info.cols * info.rows, m = info.gridCols * info.gridRows;
  if (bytes.length !== n * 3 + m * 2) throw Error("Incomplete river grids");
  const codes = unpack(bytes.subarray(0, n * 2), info.cols, info.rows);
  const above = new Float32Array(n), knee = Math.round(info.knee / info.fine);
  for (let i = 0; i < n; i++) above[i] = codes[i] < knee ? codes[i] * info.fine : info.knee + (codes[i] - knee) * .5;
  const river = Float32Array.from(unpack(bytes.subarray(n * 2, n * 2 + m * 2), info.gridCols, info.gridRows), cm => cm / 100);
  return { info, above, river, join: bytes.subarray(n * 2 + m * 2) };
}

export async function load(name, info) {
  const response = await fetch(new URL(name + ".gz", HOME));
  if (!response.ok) throw Error(name);
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const grids = decode(info, new Uint8Array(bytes));
  // x runs east and y south, in meters from the northwest corner.
  function probe(x, y) {
    const c = Math.floor(x / info.cell), r = Math.floor(y / info.cell);
    if (c < 0 || r < 0 || c >= info.cols || r >= info.rows) return null;
    const i = r * info.cols + c;
    return { above: grids.above[i], join: grids.join[i], river: riverAt(x, y) };
  }
  function riverAt(x, y) {
    const u = x / info.grid, v = y / info.grid, c = Math.floor(u), r = Math.floor(v), i = r * info.gridCols + c;
    const a = grids.river[i], b = grids.river[i + 1], d = grids.river[i + info.gridCols], e = grids.river[i + info.gridCols + 1];
    return info.base + (a + (b - a) * (u - c)) * (1 - v + r) + (d + (e - d) * (u - c)) * (v - r);
  }
  return { ...grids, probe, riverAt };
}

// Acres at or below a rise of the given feet, joined to the channel across the ground.
export function acresAt(info, feet) {
  const at = Math.max(1, Math.min(info.acres.length, feet)) - 1, i = Math.min(info.acres.length - 2, Math.floor(at));
  return info.acres[i] + (info.acres[i + 1] - info.acres[i]) * (at - i);
}

// The posters stretch the low end of the key, where the old channels are. So does the slider.
export const toKey = feet => Math.sqrt(Math.max(0, feet) / 30);
export const fromKey = t => 30 * t * t;
