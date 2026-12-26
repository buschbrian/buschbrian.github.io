// The data behind the scene. Positions are kilometers in the 30-day explorer's Albers projection (x east, y north).
// The 2D map at /notes/utah-park-drive-times/map/ uses another Albers projection, so its coordinates do not fit here.
const TIMES = "/projects/30-day-map-challenge-explorer/assets/explore/day13";
const HERE = "/projects/utah-park-drive-times-3d/data/";
export const STEP = 15, LIMIT = 300;

const get = async url => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
};
const unzip = async url => new Response((await get(url)).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();

// Minutes are the upper edge of a 15-minute ring. Infinity means more than five hours.
export function model(meta, rings) {
  const { w, h, x0, ytop, res, parks } = meta, n = w * h;
  const at = (k, i) => rings[k * n + i] === meta.beyond ? Infinity : rings[k * n + i] * STEP;
  // reach[c - 1][i]: the shortest drive time that puts c parks in reach. The last one is the time to all five.
  const reach = parks.map(() => new Float32Array(n)), five = new Float32Array(parks.length);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < parks.length; k++) five[k] = at(k, i);
    five.sort();
    for (let k = 0; k < parks.length; k++) reach[k][i] = five[k];
  }
  const cell = (x, y) => {
    const c = Math.floor((x - x0) / res), r = Math.floor((ytop - y) / res);
    return c < 0 || r < 0 || c >= w || r >= h ? -1 : r * w + c;
  };
  const step = m => Math.min(LIMIT, Math.floor(m / STEP) * STEP);
  return {
    ...meta, n, at, reach, cell, step,
    // Five drive times at a place, in the order of `parks`, or null outside the grid.
    times: (x, y) => { const i = cell(x, y); return i < 0 ? null : parks.map((_, k) => at(k, i)); },
    // The posted shares of Utahns who can reach at least 1, 2, 3, 4 and 5 parks.
    share: m => step(m) < STEP ? [0, 0, 0, 0, 0] : meta.shares[step(m)],
    center: i => [x0 + (i % w + 0.5) * res, ytop - (Math.floor(i / w) + 0.5) * res],
  };
}

export async function load() {
  const [meta, rings] = await Promise.all([get(TIMES + ".json").then(r => r.json()), unzip(TIMES + ".bin")]);
  return model(meta, new Uint8Array(rings));
}

// The parts below can arrive after the first picture.
// people.gz: the count n, then n columns and n rows of the time grid (Uint16 each), then n counts (Uint32).
export function people(buffer) {
  const n = new Uint32Array(buffer, 0, 1)[0];
  return { n, col: new Uint16Array(buffer, 4, n), row: new Uint16Array(buffer, 4 + 2 * n, n), count: new Uint32Array(buffer, 4 + 4 * n, n) };
}
export const loadPeople = async () => people(await unzip(HERE + "people.gz"));

// ground.gz: meters above sea level at the center of each cell of the time grid (Int16), stored as the difference
// from the cell to the west. The first cell of a row is stored whole.
export function ground(buffer, w) {
  const g = new Int16Array(buffer);
  for (let i = 0; i < g.length; i++) if (i % w) g[i] += g[i - 1];
  return g;
}
export const loadGround = async w => ground(await unzip(HERE + "ground.gz"), w);

// routes.json: towns [{ name, x, y, people, times: [5] }], segments [[x, y, x, y, ...]] and
// routes[town][park], a list of segments from the town to the park. ~i means segment i drawn backward.
export const loadRoutes = () => get(HERE + "routes.json").then(r => r.json());
export function line(data, town, park) {
  const out = [];
  for (const s of data.routes[town][park] ?? []) {
    const flat = data.segments[s < 0 ? ~s : s], pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    if (s < 0) pts.reverse();
    out.push(...(out.length ? pts.slice(1) : pts));
  }
  return out;
}
// roads.json: { interstate: [[x, y, ...]], highway: [[x, y, ...]] }, draped as quiet lines, neighboring states included.
export const loadRoads = () => get(HERE + "roads.json").then(r => r.json());
