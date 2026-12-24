// Reading the packed files, and the arithmetic of weeks. No drawing here, so the tests, the worker and the explorer can use it.
export const COLS = 780, ROWS = 1092, CELL = 2;  // 2 km cells
export const WIDE = COLS * CELL, DEEP = ROWS * CELL; // kilometers, east to west and north to south
export const CLASSES = ["D0", "D1", "D2", "D3", "D4"];
export const WORDS = ["abnormally dry", "moderate", "severe", "extreme", "exceptional"];
export const INKS = ["#ffff00", "#fcd37f", "#ffaa00", "#e60000", "#730000"]; // the Drought Monitor's own colors
const WEEK = 7 * 86400000;

export async function inflate(url) {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error("Part of the scene did not load. Check the connection and try again.");
  return new Uint8Array(await new Response(reply.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

// Each number is stored as its high byte and low byte in two separate runs.
function reader(bytes) {
  let at = 0;
  const take = (n) => { if (at + n > bytes.length) throw new Error("Incomplete scene file."); const part = bytes.subarray(at, at + n); at += n; return part; };
  const pairs = (n) => { const high = take(n), low = take(n), out = new Uint16Array(n); for (let i = 0; i < n; i++) out[i] = high[i] << 8 | low[i]; return out; };
  return {
    bytes: take, pairs,
    signed: (n) => { const v = pairs(n), out = new Int32Array(n); for (let i = 0; i < n; i++) out[i] = v[i] >>> 1 ^ -(v[i] & 1); return out; },
    end: () => { if (at !== bytes.length) throw new Error("Unexpected data at the end of a scene file."); },
  };
}

// Kilometers from the edge of the block at the middle of each cell. Positive is inside.
export function readEdge(bytes) {
  const r = reader(bytes), v = r.signed(COLS * ROWS), out = new Float32Array(COLS * ROWS);
  r.end();
  for (let y = 0, i = 0; y < ROWS; y++) for (let x = 0, run = 0; x < COLS; x++, i++) { run += v[i]; v[i] = run + (y ? v[i - COLS] : 0); }
  for (let i = 0; i < out.length; i++) { const a = Math.abs(v[i]); out[i] = Math.sign(v[i]) * (a <= 80 ? a / 10 : 8 * 1.1 ** (a - 80)); }
  return out;
}

// The weekly maps as runs of cells that changed since the week before.
export function readWeeks(bytes, facts, edge) {
  const r = reader(bytes), n = facts.runs, weeks = facts.weeks, count = r.bytes(weeks * facts.land_rows), ds = r.signed(n), de = r.signed(n), kind = r.bytes(n);
  r.end();
  const rows = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (edge[y * COLS + x] > 0) { rows.push(y); break; }
  const first = new Uint32Array(weeks + 1), row = new Uint16Array(n), start = new Uint16Array(n), stop = new Uint16Array(n), value = new Uint8Array(n);
  let i = 0;
  for (let w = 0, k = 0; w < weeks; w++) {
    first[w] = i;
    let above = i, end = i; // the runs in the row above
    for (const y of rows) {
      const from = i;
      let j = above;
      for (let c = count[k++]; c > 0; c--, i++) {
        const past = i > from ? stop[i - 1] : 0;
        while (j < end && stop[j] <= past) j++;
        const s = (j < end ? start[j] : past) + ds[i];
        stop[i] = (j < end ? stop[j++] : s) + de[i];
        start[i] = s;
        row[i] = y;
        value[i] = kind[i] / 6 | 0;
      }
      above = from;
      end = i;
    }
  }
  first[weeks] = i;
  if (i !== n) throw new Error("Incomplete scene file.");
  return { n: weeks, first, row, start, stop, value };
}

// Paints week by week. A copy is kept for every 26th week, so any week is a short walk from one.
export function player(weeks) {
  const map = new Uint8Array(COLS * ROWS), keys = [];
  let at = -1;
  const apply = (w) => {
    const { first, row, start, stop, value } = weeks;
    for (let i = first[w]; i < first[w + 1]; i++) { const o = row[i] * COLS; map.fill(value[i], o + start[i], o + stop[i]); }
    if (w % 26 === 0 && !keys[w / 26]) keys[w / 26] = map.slice();
    at = w;
  };
  return {
    map,
    // The classes of one week: 0 is none, 1 is D0, 5 is D4. The array is reused.
    seek(w) {
      w = Math.max(0, Math.min(weeks.n - 1, Math.round(w)));
      const key = Math.min(Math.floor(w / 26), keys.length - 1);
      if (w < at || key * 26 > at) { if (key >= 0) { map.set(keys[key]); at = key * 26; } else at = -1; }
      while (at < w) apply(at + 1);
      return map;
    },
  };
}

// The class at one cell in every week.
export function core(weeks, x, y) {
  const out = new Uint8Array(weeks.n);
  let v = 0;
  for (let w = 0; w < weeks.n; w++) {
    for (let i = weeks.first[w]; i < weeks.first[w + 1]; i++) if (weeks.row[i] === y && weeks.start[i] <= x && x < weeks.stop[i]) v = weeks.value[i];
    out[w] = v;
  }
  return out;
}

// Share of weeks at a class or worse, and the longest run of them.
export function runsOf(list, cls) {
  let count = 0, best = 0, from = 0, run = 0;
  list.forEach((v, w) => { if (v > cls) { count++; run++; if (run > best) { best = run; from = w - run + 1; } } else run = 0; });
  return { count, share: count / list.length * 100, longest: best, from, to: from + best - 1 };
}

// Shares of land at each class or worse: for each basin in tenths of a percent, and for all 75 together in hundredths.
export function readShares(bytes, facts) {
  const r = reader(bytes), W = facts.weeks, B = facts.basins.length, basin = r.signed(5 * B * W), west = r.signed(5 * W);
  r.end();
  for (const [list, each] of [[basin, W], [west, W]]) for (let i = 0; i < list.length; i++) if (i % each) list[i] += list[i - 1];
  return {
    basin: (b, cls, w) => basin[(cls * B + b) * W + w] / 10,
    west: (cls, w) => west[cls * W + w] / 100,
  };
}

// Which basin each 4 km cell is in: 1 to 75, or 0.
export function readBasins(bytes) {
  const wide = COLS / 2, out = new Uint8Array(bytes);
  for (let i = 0; i < out.length; i++) if (i % wide) out[i] ^= out[i - 1];
  return (x, y) => out[(y >> 1) * wide + (x >> 1)];
}

// Outlines of the basins, the states, the block and a smoother copy of the block, as lists of [x, y] in kilometers from the northwest corner.
export function readLines(bytes, facts) {
  const r = reader(bytes);
  const groups = facts.lines.map(([lines, points]) => {
    const count = r.pairs(lines), dx = r.signed(points), dy = r.signed(points);
    let i = 0;
    return Array.from(count, (n) => { let x = 0, y = 0; return Array.from({ length: n }, () => { x += dx[i]; y += dy[i++]; return [x / 10, y / 10]; }); });
  });
  r.end();
  return { basins: groups[0], states: groups[1], edge: groups[2], ring: groups[3] };
}

export const dateOf = (facts, w) => new Date(Date.parse(facts.first) + Math.round(w) * WEEK);
export const weekOf = (facts, day) => Math.max(0, Math.min(facts.weeks - 1, Math.floor((Date.parse(day) - Date.parse(facts.first)) / WEEK)));
export const say = (facts, w, how = { year: "numeric", month: "long", day: "numeric" }) => dateOf(facts, w).toLocaleDateString("en-US", { timeZone: "UTC", ...how });

// Averages the weekly maps into a block of numbers for the graphics card. A finished cell is the mean class times 51.
// wide: 2 km cells on a side. deep: weeks in a layer. blocks: the largest value near each group of 8 by 8 by 8 cells, to skip empty space.
export function buildVolume(weeks, edge, wide, deep, onStep = () => {}) {
  const nx = Math.ceil(COLS / wide), ny = Math.ceil(ROWS / wide), nz = Math.ceil(weeks.n / deep), page = nx * ny, data = new Uint8Array(page * nz);
  const land = new Uint16Array(page), sum = new Uint32Array(page), slot = new Int32Array(COLS * ROWS).fill(-1);
  for (let y = 0, i = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++, i++) if (edge[i] > 0) land[slot[i] = (y / wide | 0) * nx + (x / wide | 0)]++;
  // Cells just outside the block copy the nearest cell inside, so the cut edge keeps its true class.
  const near = [];
  const known = Uint8Array.from(land, (n) => n > 0);
  for (let ring = 0; ring < 3; ring++) {
    const add = [];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      if (known[i]) continue;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const u = x + a, v = y + b;
        if (u >= 0 && v >= 0 && u < nx && v < ny && known[v * nx + u]) { add.push([i, v * nx + u]); break; }
      }
    }
    for (const pair of add) { known[pair[0]] = 1; near.push(pair); }
  }
  // Coarse shares of land at D1, D2, D3 and D4 or worse, for the shadows.
  const cx = Math.ceil(nx / 2), cy = Math.ceil(ny / 2), cz = Math.ceil(nz / 4), cover = new Uint8Array(cx * cy * cz * 4), pile = new Float32Array(cx * cy * 4);
  const bx = Math.ceil(nx / 8), by = Math.ceil(ny / 8), bz = Math.ceil(nz / 8), raw = new Uint8Array(bx * by * bz);
  const map = new Uint8Array(COLS * ROWS), now = new Uint32Array(page), full = wide * wide;
  const { first, row, start, stop, value } = weeks;
  for (let z = 0; z < nz; z++) {
    sum.fill(0);
    const from = z * deep, to = Math.min(weeks.n, from + deep);
    for (let w = from; w < to; w++) {
      for (let i = first[w]; i < first[w + 1]; i++) {
        const o = row[i] * COLS, v = value[i];
        for (let c = o + start[i], e = o + stop[i]; c < e; c++) { const s = slot[c]; if (s >= 0) now[s] += v - map[c]; map[c] = v; }
      }
      for (let i = 0; i < page; i++) sum[i] += now[i];
    }
    const o = z * page, scale = 51 / (to - from);
    for (let i = 0; i < page; i++) if (land[i]) data[o + i] = Math.round(sum[i] * scale / land[i]);
    for (const [i, j] of near) data[o + i] = data[o + j];
    for (let y = 0, i = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      const v = data[o + i];
      if (v < 51) continue;
      const share = land[i] / full, k = ((y >> 1) * cx + (x >> 1)) * 4;
      for (let c = 0; c < 4; c++) pile[k + c] += Math.max(0, Math.min(1, v / 51 - (c + 1))) * share;
      const b = ((z >> 3) * by + (y >> 3)) * bx + (x >> 3);
      if (v > raw[b]) raw[b] = v;
    }
    if (z % 4 === 3 || z === nz - 1) {
      const p = (z >> 2) * cx * cy * 4;
      for (let i = 0; i < pile.length; i++) cover[p + i] = Math.min(255, pile[i] / 16 * 255);
      pile.fill(0);
    }
    if (z % 24 === 0) onStep(z / nz);
  }
  const grow = (from, fx, fy, fz) => { // each block takes the largest value of its neighbors, because the picture blends across the seams
    const out = new Uint8Array(from.length);
    for (let z = 0; z < fz; z++) for (let y = 0; y < fy; y++) for (let x = 0; x < fx; x++) {
      let m = 0;
      for (let c = Math.max(0, z - 1); c <= Math.min(fz - 1, z + 1); c++) for (let b = Math.max(0, y - 1); b <= Math.min(fy - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(fx - 1, x + 1); a++) m = Math.max(m, from[(c * fy + b) * fx + a]);
      out[(z * fy + y) * fx + x] = m;
    }
    return out;
  };
  return { data, size: [nx, ny, nz], cover, coverSize: [cx, cy, cz], blocks: grow(raw, bx, by, bz), blockSize: [bx, by, bz] };
}
