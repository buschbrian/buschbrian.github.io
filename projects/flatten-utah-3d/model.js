import { unpack } from "/projects/lake-bonneville/model.js";

const HOME = new URL("./data/", import.meta.url);
export const FT = .3048, MILE = 1609.344, EARTH = 6371000;
export const ORDER = ["utm", "spc83", "state", "regional", "local"];
// Feet per mile between the map and the ground, from the height of the paper above the ground in meters.
export const perMile = gap => gap / EARTH * 5280;

export function decode(info, groundBytes, paperBytes) {
  const { cols, rows } = info, n = cols * rows;
  if (groundBytes.length !== n * 4) throw Error("Incomplete ground");
  const height = Float32Array.from(unpack(groundBytes.subarray(0, n * 2), cols, rows), v => v + info.low);
  const water = Uint8Array.from(unpack(groundBytes.subarray(n * 2), cols, rows), v => v * 255);
  let at = 0;
  const take = (Type, count) => {
    const bytes = count * Type.BYTES_PER_ELEMENT, part = new Type(paperBytes.slice(at, at + bytes).buffer);
    at += bytes;
    return part;
  };
  const sheets = {};
  for (const system of info.systems) {
    const { corners, triangles, edges } = system, raw = take(Uint16Array, corners * 2), xy = new Float32Array(corners * 2);
    for (let i = 0; i < corners; i++) {
      xy[2 * i] = info.west + raw[2 * i] * info.xy;
      xy[2 * i + 1] = info.south + raw[2 * i + 1] * info.xy;
    }
    // The height of the paper of every system at these corners, so that one set of sheets can move to the next.
    const heights = Object.fromEntries(ORDER.map(id => [id, Float32Array.from(take(Int16Array, corners), v => v * info.up)]));
    const across = Float32Array.from(take(Int16Array, corners), v => v * 20);
    sheets[system.id] = { ...system, xy, heights, across, index: take(Uint16Array, triangles * 3), edge: take(Uint16Array, edges * 2), zone: take(Uint8Array, corners) };
  }
  if (at !== paperBytes.length) throw Error("Incomplete paper");
  return { info, height, water, sheets };
}

export async function load() {
  const get = async (name, kind) => {
    const response = await fetch(new URL(name, HOME));
    if (!response.ok) throw Error(name);
    return kind === "json" ? response.json() : new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  };
  const [info, ground, paper] = await Promise.all([get("utah.json", "json"), get("ground.gz"), get("paper.gz")]);
  return model(decode(info, ground, paper));
}

// x and y are meters east and north of the middle of the map, in the projection of the Day 22 posters.
export function model(grids) {
  const { info, height, water, sheets } = grids, BIN = 8000;
  const wide = Math.ceil(info.cols * info.cell / BIN), key = (c, r) => r * wide + c;
  for (const sheet of Object.values(sheets)) {
    sheet.bins = new Map();
    for (let t = 0; t < sheet.triangles; t++) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let j = 0; j < 3; j++) {
        const i = sheet.index[3 * t + j], x = sheet.xy[2 * i] - info.west, y = sheet.xy[2 * i + 1] - info.south;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      for (let r = Math.floor(y0 / BIN); r <= Math.floor(y1 / BIN); r++) for (let c = Math.floor(x0 / BIN); c <= Math.floor(x1 / BIN); c++) {
        const k = key(c, r);
        if (!sheet.bins.has(k)) sheet.bins.set(k, []);
        sheet.bins.get(k).push(t);
      }
    }
  }
  function ground(x, y) {
    const u = (x - info.west) / info.cell - .5, v = (info.north - y) / info.cell - .5, c = Math.floor(u), r = Math.floor(v);
    if (c < 0 || r < 0 || c >= info.cols - 1 || r >= info.rows - 1) return null;
    const i = r * info.cols + c, f = u - c, g = v - r;
    return (height[i] * (1 - f) + height[i + 1] * f) * (1 - g) + (height[i + info.cols] * (1 - f) + height[i + info.cols + 1] * f) * g;
  }
  // The sheet of paper over a point: its height and the zone it belongs to.
  function paper(id, x, y) {
    const sheet = sheets[id], { xy, index } = sheet, h = sheet.heights[id];
    for (const t of sheet.bins.get(key(Math.floor((x - info.west) / BIN), Math.floor((y - info.south) / BIN))) || []) {
      const [a, b, c] = [index[3 * t], index[3 * t + 1], index[3 * t + 2]], ax = xy[2 * a], ay = xy[2 * a + 1];
      const bx = xy[2 * b] - ax, by = xy[2 * b + 1] - ay, cx = xy[2 * c] - ax, cy = xy[2 * c + 1] - ay, area = bx * cy - by * cx;
      const v = ((x - ax) * cy - (y - ay) * cx) / area, w = (bx * (y - ay) - by * (x - ax)) / area;
      if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
      return { h: h[a] * (1 - v - w) + h[b] * v + h[c] * w, zone: sheet.zone[a] };
    }
    return null;
  }
  const inUtah = (x, y) => paper("utm", x, y) !== null;
  return { info, height, water, sheets, ground, paper, inUtah };
}
