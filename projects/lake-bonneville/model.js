export function basin(info, north, south, mask, mm, shade) {
  const { cols, rows, nx, ny, cell, levels } = info;
  const n = rows * cols;
  const dem = new Uint16Array(n);
  if (north.length + south.length !== n || mask.length !== n || shade.length !== n ||
      mm.length !== nx * ny * levels.length) throw Error("Incomplete basin grids");
  dem.set(north);
  dem.set(south, north.length);
  const uplift = Float32Array.from(mm, value => value / 1000);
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

  function sample(H) {
    const hi = levels.findIndex(h => h >= H);
    const lo = Math.max(0, hi - 1);
    const t = hi ? (H - levels[lo]) / (levels[hi] - levels[lo]) : 0;
    const a = measure(lo);
    const b = measure(hi);
    const mix = key => a[key] + t * (b[key] - a[key]);
    return { H, lo, hi, t, cells: Math.round(mix("cells")), area_km2: mix("area_km2"),
      volume_km3: mix("volume_km3"), maxRise: mix("maxRise") };
  }
  return { info, dem, mask, uplift, shade, sample };
}

export async function load() {
  async function read(name, Type) {
    const response = await fetch(new URL("./data/" + name, import.meta.url));
    if (!response.ok) throw Error(name);
    if (!Type) return response.json();
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    return new Type(await new Response(stream).arrayBuffer());
  }
  return basin(...await Promise.all([
    read("lake.json"), read("north.gz", Uint16Array), read("south.gz", Uint16Array),
    read("threshold.gz", Uint8Array), read("uplift.gz", Int32Array), read("shade.gz", Uint8Array)
  ]));
}
