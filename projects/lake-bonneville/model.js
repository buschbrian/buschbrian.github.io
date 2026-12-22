function modelLevel(L) {
  if (L <= 1372) return L;
  if (L <= 1445) return L + 8.3 * (L - 1372) / 73;
  return L + 8.3 - 6.88 * (L - 1445) / 107;
}

// Undo save_grid in export.py: rebuild each number from its neighbors and a stored error.
export function unpack(bytes, cols, rows, layers = 1) {
  const size = cols * rows, n = size * layers;
  if (bytes.length !== n * 2) throw Error("Incomplete grid");
  const out = new Int32Array(n), down = new Int32Array(cols);
  for (let i = 0; i < n;) {
    if (i % size === 0) down.fill(0);
    // One row: add the error to the sum of its column, then add the columns from left to right.
    for (let c = 0, across = 0; c < cols; c++, i++) {
      const code = bytes[i] << 8 | bytes[n + i];
      down[c] += code >>> 1 ^ -(code & 1);
      across += down[c];
      out[i] = i < size ? across : across + out[i - size];
    }
  }
  return out;
}

export function basin(info, ground, mask, mm, connection) {
  const { cols, rows, nx, ny, cell, levels } = info;
  const n = rows * cols;
  if (connection.length !== n || ground.length !== n || mask.length !== n ||
      mm.length !== nx * ny * levels.length) throw Error("Incomplete basin grids");
  const dem = new Uint16Array(ground);
  const uplift = new Float32Array(mm);
  for (let i = 0; i < uplift.length; i++) uplift[i] /= 1000;
  const counts = new Uint32Array(levels.length);
  for (const index of mask) if (index !== 255) counts[index]++;
  const wet = new Uint32Array(counts.reduce((a, b) => a + b));
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const cursor = counts.slice();
  for (let i = 0; i < n; i++) if (mask[i] !== 255) wet[--cursor[mask[i]]] = i;

  const offsets = new Uint32Array(wet.length);
  const fx = new Float32Array(wet.length);
  const fy = new Float32Array(wet.length);
  for (let j = 0; j < wet.length; j++) {
    const x = wet[j] % cols * (nx - 1) / (cols - 1);
    const y = Math.floor(wet[j] / cols) * (ny - 1) / (rows - 1);
    const c = Math.min(nx - 2, Math.floor(x));
    const r = Math.min(ny - 2, Math.floor(y));
    offsets[j] = r * nx + c;
    fx[j] = x - c;
    fy[j] = y - r;
  }

  const cache = [];
  function measure(index) {
    if (cache[index]) return cache[index];
    const H = levels[index];
    const cells = counts[index];
    let depth = 0;
    let maxRise = -Infinity;
    for (let j = 0; j < cells; j++) {
      const k = index * nx * ny + offsets[j];
      const top = uplift[k] + fx[j] * (uplift[k + 1] - uplift[k]);
      const bottom = uplift[k + nx] + fx[j] * (uplift[k + nx + 1] - uplift[k + nx]);
      const rise = top + fy[j] * (bottom - top);
      maxRise = Math.max(maxRise, rise);
      depth += H + rise - dem[wet[j]] / 10;
    }
    cache[index] = { H, cells, area_km2: cells * cell * cell, volume_km3: depth * cell * cell / 1000, maxRise };
    return cache[index];
  }

  // Between reference planes, count the connected cells as the native atlas does.
  // Sorting takes a moment and the first view does not need it, so it waits for the first call.
  let sorted;
  function connected(H) {
    sorted ??= connection.filter(h => h > 0).sort();
    let low = 0, high = sorted.length;
    const plane = Math.fround(H);
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sorted[mid] <= plane) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  function sample(H) {
    H = Math.max(levels[0], Math.min(levels.at(-1), H));
    const hi = levels.findIndex(h => h >= H - 1e-9);
    if (Math.abs(H - levels[hi]) < 1e-9) H = levels[hi];
    const lo = Math.max(0, hi - 1);
    const t = hi ? (H - levels[lo]) / (levels[hi] - levels[lo]) : 0;
    const a = measure(lo);
    const b = measure(hi);
    const mix = key => a[key] + t * (b[key] - a[key]);
    const cells = H === levels[hi] ? b.cells : connected(H);
    return { H, lo, hi, t, cells, area_km2: cells * cell * cell,
      volume_km3: mix("volume_km3"), maxRise: mix("maxRise") };
  }
  const curve = info.hydro.map(([age, L]) => [age, modelLevel(L), L]);
  function at(age) {
    let low = 0, high = curve.length - 1;
    while (high > low + 1) {
      const mid = (low + high) >> 1;
      if (curve[mid][0] > age) low = mid;
      else high = mid;
    }
    const a = curve[low], b = curve[high];
    const t = (age - a[0]) / (b[0] - a[0]);
    return [age, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  // The native atlas counts rows from the south. Storage starts in the north.
  function probe(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= cols || y >= rows) return null;
    const row = rows - 1 - y;
    const index = row * cols + x;
    const threshold = connection[index] || Infinity;
    const px = x * (nx - 1) / (cols - 1), py = row * (ny - 1) / (rows - 1);
    const c = Math.min(nx - 2, Math.floor(px)), r = Math.min(ny - 2, Math.floor(py));
    function rise(i) {
      const k = (i * ny + r) * nx + c;
      const top = uplift[k] + (px - c) * (uplift[k + 1] - uplift[k]);
      const bottom = uplift[k + nx] + (px - c) * (uplift[k + nx + 1] - uplift[k + nx]);
      return top + (py - r) * (bottom - top);
    }
    function depth(H) {
      if (H < threshold) return 0;
      let hi = levels.findIndex(h => h >= H);
      if (hi < 0) hi = levels.length - 1;
      const lo = Math.max(0, hi - 1);
      const t = hi ? (H - levels[lo]) / (levels[hi] - levels[lo]) : 0;
      return Math.max(0, H + rise(lo) * (1 - t) + rise(hi) * t - dem[index] / 10);
    }
    const intervals = [], profile = [];
    let years = 0, maximum = 0;
    function add(age, H) {
      const d = depth(H);
      maximum = Math.max(maximum, d);
      profile.push([age, d]);
    }
    add(...curve[0]);
    for (let i = 1; i < curve.length; i++) {
      const [a, h0] = curve[i - 1], [b, h1] = curve[i];
      let start = a, end = b;
      if ((h0 >= threshold) !== (h1 >= threshold)) {
        const cross = a + (b - a) * (threshold - h0) / (h1 - h0);
        add(cross, threshold);
        if (h0 < threshold) start = cross;
        else end = cross;
      }
      if (Math.max(h0, h1) >= threshold && start > end) {
        if (intervals.at(-1)?.[1] === start) intervals.at(-1)[1] = end;
        else intervals.push([start, end]);
        years += start - end;
      }
      add(b, h1);
    }
    return { x, y, threshold, depth, profile, intervals, years, maximum };
  }
  return { info, dem, mask, uplift, sample, connection, probe, at };
}

// Files that the first view needs. The sharp 90 m pictures load after it, in scene.js.
const FIRST = ["lake.json", "ground.gz", "threshold.gz", "uplift.gz", "connection.gz", "west.gz", "route.json", "route.gz"];

export async function load(progress = () => {}) {
  let done = 0;
  async function read(name) {
    const response = await fetch(new URL("./data/" + name, import.meta.url));
    if (!response.ok) throw Error(name);
    const result = name.endsWith(".json") ? await response.json() :
      await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    progress(++done / FIRST.length);
    return result;
  }
  const [info, ground, mask, mm, connection, west, route, flood] = await Promise.all(FIRST.map(read));
  const { cols, rows, nx, ny, levels, region } = info;
  // The route file holds two pictures one after the other: distance downstream, then width.
  const planes = new Uint8Array(flood), size = route.cols * route.rows;
  if (planes.length !== size * 2) throw Error("Incomplete flood route");
  const routeGrid = new Uint8Array(size * 2);
  for (let i = 0; i < size; i++) routeGrid.set([planes[i], planes[size + i]], i * 2);
  Object.assign(info.sites, route.sites);
  return {
    ...basin(info, unpack(new Uint8Array(ground), cols, rows), new Uint8Array(mask),
      unpack(new Uint8Array(mm), nx, ny, levels.length), new Float32Array(connection)),
    west: unpack(new Uint8Array(west), region[0], region[1]), route, routeGrid
  };
}
