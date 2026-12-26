// The drive-time areas, packed by build.py. Coordinates are meters in the map's Utah Albers projection.
export const STEP = 15, STEPS = 20;
const CELL = 300, X0 = 77, Y0 = 38;

// Returns { counts, parks }. Each is a list of areas { step, key, rings, box }: the land within step x 15 minutes of
// `key` parks (counts) or of the park with index `key` (parks). A ring is a flat array [x, y, x, y, ...], closed.
export function unpack(bytes) {
  let i = 0;
  const next = () => {
    let n = 0, shift = 0, b;
    do { b = bytes[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128);
    return n;
  };
  const signed = () => { const n = next(); return n & 1 ? -(n + 1) / 2 : n / 2; };
  const list = () => {
    let x = 0, y = 0;
    return Array.from({ length: next() }, () => {
      const area = { step: next(), key: next(), rings: [], box: [Infinity, Infinity, -Infinity, -Infinity] };
      for (let r = next(); r > 0; r--) {
        const n = next(), ring = new Float64Array(2 * n + 2);
        for (let p = 0; p < n; p++) {
          ring[2 * p] = X0 + CELL * (x += signed());
          ring[2 * p + 1] = Y0 + CELL * (y += signed());
          area.box = [Math.min(area.box[0], ring[2 * p]), Math.min(area.box[1], ring[2 * p + 1]),
            Math.max(area.box[2], ring[2 * p]), Math.max(area.box[3], ring[2 * p + 1])];
        }
        ring[2 * n] = ring[0];
        ring[2 * n + 1] = ring[1];
        area.rings.push(ring);
      }
      return area;
    });
  };
  return { counts: list(), parks: list() };
}

export async function load(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  return unpack(new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()));
}

export function inside({ rings, box }, x, y) {
  if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) return false;
  let odd = false;
  for (const g of rings) {
    for (let i = 0; i + 3 < g.length; i += 2) {
      if (g[i + 1] > y !== g[i + 3] > y && x < g[i] + ((y - g[i + 1]) / (g[i + 3] - g[i + 1])) * (g[i + 2] - g[i])) odd = !odd;
    }
  }
  return odd;
}

// Minutes from a place to each park, or null past five hours.
export function minutesAt(parks, x, y) {
  const out = [null, null, null, null, null];
  for (const a of parks) if ((out[a.key] === null || a.step * STEP < out[a.key]) && inside(a, x, y)) out[a.key] = a.step * STEP;
  return out;
}

// For many points at once: the first step at which each is within reach, 255 for never. `points` is sorted by y.
// Columns 0-4 are one to five parks in reach, columns 5-9 the parks.
export function stepsFor({ counts, parks }, points) {
  const n = points.length, out = new Uint8Array(n * 10).fill(255), odd = new Uint8Array(n);
  const first = y => {
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid][1] < y) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const run = (areas, column) => {
    for (const a of areas) {
      odd.fill(0);
      for (const g of a.rings) {
        for (let i = 0; i + 3 < g.length; i += 2) {
          const up = g[i + 3] > g[i + 1], ax = up ? g[i] : g[i + 2], ay = up ? g[i + 1] : g[i + 3];
          const bx = up ? g[i + 2] : g[i], by = up ? g[i + 3] : g[i + 1];
          if (ay === by) continue;
          for (let p = first(ay); p < n && points[p][1] < by; p++) {
            if (points[p][0] < ax + ((points[p][1] - ay) / (by - ay)) * (bx - ax)) odd[p] ^= 1;
          }
        }
      }
      const c = column(a);
      for (let p = 0; p < n; p++) if (odd[p]) out[p * 10 + c] = Math.min(out[p * 10 + c], a.step);
    }
  };
  run(counts, a => a.key - 1);
  run(parks, a => a.key + 5);
  return out;
}
