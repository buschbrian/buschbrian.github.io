import { unpack } from "/projects/lake-bonneville/model.js";

const HOME = new URL("./data/", import.meta.url);
export const FT = .3048;
export const TODAY = 3;       // the end of the timeline
export const FULL = 12;       // the highest surface that the page puts back, the top of the Mancos Shale
export const PLANE = 4400;    // m, above the whole restored dome
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);

export function decode(info, north, south, rock) {
  const { cols, rows, half, gridCols, gridRows, layers } = info, n = cols * rows, m = gridCols * gridRows * layers;
  if (rock.length !== n * 2 + m * 4) throw Error("Incomplete rock grids");
  const height = new Float32Array(n), k = cols * half;
  unpack(north, cols, half).forEach((v, i) => { height[i] = info.base + v * info.fine; });
  unpack(south, cols, rows - half).forEach((v, i) => { height[k + i] = info.base + v * info.fine; });
  const surface = at => Float32Array.from(unpack(rock.subarray(at, at + m * 2), gridCols, gridRows * layers), v => v + info.low);
  return { info, height, rock: Uint8Array.from(unpack(rock.subarray(0, n * 2), cols, rows)), tops: surface(n * 2), flat: surface(n * 2 + m * 2) };
}

export async function load(progress = () => {}) {
  const get = async (name, kind) => {
    const response = await fetch(new URL(name, HOME));
    if (!response.ok) throw Error(name);
    if (kind === "json") return response.json();
    const bytes = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    progress();
    return bytes;
  };
  const [info, ...files] = await Promise.all([get("swell.json", "json"), get("north.gz"), get("south.gz"), get("rock.gz")]);
  return model(decode(info, ...files));
}

// x runs east and y south, in meters from the northwest corner of the map.
export function model(grids) {
  const { info, height, rock, tops, flat } = grids, plane = info.gridCols * info.gridRows;
  function surface(set, k, x, y) {
    const u = clamp(x / info.grid, 0, info.gridCols - 1.001), v = clamp(y / info.grid, 0, info.gridRows - 1.001);
    const c = Math.floor(u), r = Math.floor(v), i = k * plane + r * info.gridCols + c, f = u - c, g = v - r;
    return (set[i] * (1 - f) + set[i + 1] * f) * (1 - g) + (set[i + info.gridCols] * (1 - f) + set[i + info.gridCols + 1] * f) * g;
  }
  const topOf = (k, x, y) => surface(tops, k, x, y);
  function ground(x, y) {
    const c = Math.floor(x / info.cell), r = Math.floor(y / info.cell);
    return c < 0 || r < 0 || c >= info.cols || r >= info.rows ? null : { h: height[r * info.cols + c], rock: rock[r * info.cols + c] };
  }
  // The height of the scene's surface for a state from stateAt below.
  function heightAt(state, x, y) {
    const spot = ground(x, y);
    if (!spot) return null;
    const low = Math.floor(state.layer), part = state.layer - low;
    const at = set => part ? surface(set, low, x, y) * (1 - part) + surface(set, low + 1, x, y) * part : surface(set, low, x, y);
    const folded = at(tops), worn = Math.max(spot.h, Math.min(folded, PLANE + (spot.h - PLANE) * state.wear));
    const whole = state.bend < 1 ? at(flat) * (1 - state.bend) + folded * state.bend : folded;
    return state.real < 1 ? whole * (1 - state.real) + worn * state.real : worn;
  }
  // The group at height h, where the rock is bent all the way or only partly.
  function layerAt(h, x, y, bend = 1) {
    let k = 0;
    while (k < info.layers && h > (bend < 1 ? surface(flat, k, x, y) * (1 - bend) + topOf(k, x, y) * bend : topOf(k, x, y))) k++;
    return k;
  }
  return { ...grids, topOf, ground, heightAt, layerAt };
}

// One number runs the story: 0 to 1 lays the rock down, 1 to 2 bends it and 2 to 3 wears it away.
export function stateAt(time, thickness) {
  const t = clamp(time, 0, TODAY);
  if (t < 1) {
    // Each layer takes a share of the time between even steps and its own thickness.
    const total = thickness.slice(0, FULL).reduce((a, b) => a + b, 0), share = thickness.slice(0, FULL).map(m => .5 / FULL + .5 * m / total);
    let left = t, layer = 0;
    while (layer < FULL && left > share[layer]) left -= share[layer++];
    return { layer: layer < FULL ? Math.min(FULL, layer + left / share[layer]) : FULL, bend: 0, real: 0, wear: 0 };
  }
  if (t < 2) return { layer: FULL, bend: ease(t - 1), real: ease(clamp((t - 1.65) / .35)), wear: 0 };
  return { layer: FULL, bend: 1, real: 1, wear: 1 - (TODAY - t) ** 1.6 };
}
// Today's ground with every layer up to and including one of them put back.
export const restored = layer => ({ layer, bend: 1, real: 1, wear: 0 });
