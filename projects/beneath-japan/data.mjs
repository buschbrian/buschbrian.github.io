// Loads the scene files and holds the map math. Nothing here draws.
//
// World units are kilometers: x runs east, y runs up and z runs south. The grid is flat,
// with longitude scaled at 37.5 degrees north.

const KM = 111.195;
const EAST = KM * Math.cos(37.5 * Math.PI / 180);
export const WEST_LON = 128, EAST_LON = 147, SOUTH_LAT = 29, NORTH_LAT = 46;
export const X = lon => (lon - 137.5) * EAST;
export const Z = lat => (37.5 - lat) * KM;
export const lonAt = x => x / EAST + 137.5;
export const latAt = z => 37.5 - z / KM;
export const FLOOR = 660; // depth of the bottom of the block, in km

const EPOCH = Date.UTC(2000, 0, 1);
export const secs = (y, m = 0, d = 1, h = 0) => (Date.UTC(y, m, d, h) - EPOCH) / 1000;
export const toDate = t => new Date(EPOCH + t * 1000);

export const breaks = [70, 150, 300, 450, Infinity];
export const classNames = ["0–70 km", "70–150 km", "150–300 km", "300–450 km", "450 km and deeper"];
// One hue from dark to light. The deepest earthquakes are the fewest, so they get the brightest step.
export const depthColors = ["#cc5b22", "#ec8734", "#fbad58", "#ffd08c", "#fff1de"];
// Each color belongs to the middle of its range, and the colors in between are blended.
// The first pair is the color at sea level.
export const depthRamp = [[0, "#a53f1a"], ...[35, 110, 225, 375, 525].map((d, k) => [d, depthColors[k]])];
export const depthClass = d => breaks.findIndex(b => d < b);

export const TOHOKU = "official20110311054624120_30";
export const AOMORI = "us6000rtdt";
const named = {
  [TOHOKU]: "2011 Tohoku earthquake",
  "official20030925195006360_27": "2003 Tokachi-oki earthquake",
  "usp000hvpa": "Off Ibaraki, 30 minutes after Tohoku",
  "usp000hvpg": "Off Iwate, 40 minutes after Tohoku",
  [AOMORI]: "Off Aomori",
  "us6000m0xl": "Noto Peninsula",
  "usp000b73z": "Deep earthquake under Dongning, China",
  "us6000h519": "Off Fukushima",
  "us6000dher": "Off Fukushima",
  "us6000nith": "Hyuganada Sea",
  "usp000h04j": "Deep earthquake south of Honshu"
};

async function get(url, type) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + " did not load (" + response.status + ")");
  return response[type]();
}

export async function loadData(progress) {
  const files = [["scene.json", "json"], ["quakes.bin", "arrayBuffer"], ["slab.bin", "arrayBuffer"], ["terrain.bin", "arrayBuffer"], ["plates.bin", "arrayBuffer"], ["layers.json", "json"]];
  let done = 0;
  const [meta, qb, sb, tb, pb, layers] = await Promise.all(files.map(async ([url, type]) => {
    const value = await get(url, type);
    progress(++done / (files.length + 1));
    return value;
  }));
  const n = meta.count;
  const data = {
    n,
    lon: new Float32Array(qb, 0, n), lat: new Float32Array(qb, 4 * n, n), depth: new Float32Array(qb, 8 * n, n),
    mag: new Float32Array(qb, 12 * n, n), time: new Uint32Array(qb, 16 * n, n), kind: new Uint8Array(qb, 20 * n, n),
    ids: meta.ids.split(","), kinds: meta.kinds, retrieved: meta.retrieved,
    terrain: { ...layers.terrain, heights: new Int16Array(tb) },
    volcanoes: layers.volcanoes.map(([name, lon, lat, elevation, last, slab, arc]) => ({ name, lon, lat, elevation, last, slab, arc })),
    mechanisms: layers.mechanisms, rupture: layers.rupture, boundaries: layers.boundaries, coast: layers.coast
  };

  // Slab2 depth grids at 0.1 degrees, one for each modeled slab. The captions read these.
  const slabGrid = {};
  for (const [key, s] of Object.entries(meta.slabs)) slabGrid[key] = new Int16Array(sb, s.offset, s.cols * s.rows);
  data.slabDepth = (key, lo, la) => {
    const s = meta.slabs[key], g = slabGrid[key];
    const fx = (lo - s.lon0) * 10, fy = (la - s.lat0) * 10;
    const i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= s.cols - 1 || j >= s.rows - 1) return null;
    const v = [g[j * s.cols + i], g[j * s.cols + i + 1], g[(j + 1) * s.cols + i], g[(j + 1) * s.cols + i + 1]];
    if (v.some(x => x === -32768)) return null;
    const a = fx - i, b = fy - j;
    return ((v[0] * (1 - a) + v[1] * a) * (1 - b) + (v[2] * (1 - a) + v[3] * a) * b) / 10;
  };

  // The two drawn plates: top and bottom in km, how much of a cell the plate covers, and
  // whether Slab2 models it there (sure = 1) or it is the seafloor side of the trench (0).
  const { cols: pc, rows: pr } = layers.plates;
  data.plates = {};
  for (const name of ["pacific", "philippine"]) {
    const { offset, edges } = layers.plates[name], cells = pc * pr;
    data.plates[name] = {
      cols: pc, rows: pr, edges,
      top: new Int16Array(pb, offset, cells), bottom: new Int16Array(pb, offset + 2 * cells, cells),
      cover: new Uint8Array(pb, offset + 4 * cells, cells), sure: new Uint8Array(pb, offset + 5 * cells, cells)
    };
  }

  // Land and seafloor height in km.
  const { cols, rows, heights: H } = data.terrain;
  data.elevation = (lo, la) => {
    const fx = Math.min(Math.max((lo - WEST_LON) / (EAST_LON - WEST_LON), 0), 1) * (cols - 1);
    const fy = Math.min(Math.max((NORTH_LAT - la) / (NORTH_LAT - SOUTH_LAT), 0), 1) * (rows - 1);
    const i = Math.min(Math.floor(fx), cols - 2), j = Math.min(Math.floor(fy), rows - 2);
    const a = fx - i, b = fy - j, k = j * cols + i;
    return ((H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + cols] * (1 - a) + H[k + cols + 1] * a) * b) / 1000;
  };
  // The surface is exaggerated and the depth below it is not, so the first 100 km are eased
  // from one scale to the other. The same function is in shaders.mjs as warpY.
  data.yAt = (lo, la, d, relief, depthScale) => {
    const e = data.elevation(lo, la);
    const below = Math.max(d + e, 0.5);
    const w = Math.min(Math.max(1 - below / 100, 0), 1);
    return -(below - e) * depthScale + e * (relief - depthScale) * w;
  };

  data.index = id => data.ids.indexOf(id);
  data.name = i => named[data.ids[i]] || "Magnitude " + data.mag[i].toFixed(1) + " earthquake";
  data.magLabel = i => {
    const type = data.kinds[data.kind[i]];
    return (type === "mb" ? "mb" : type === "ms" ? "Ms" : type === "m" ? "M" : "M" + type.slice(1)) + " " + data.mag[i].toFixed(1);
  };
  const all = [...Array(n).keys()];
  data.large = all.filter(i => data.mag[i] >= 7);
  data.deepest = all.filter(i => data.lat[i] > 41.5 && data.depth[i] >= 300).sort((a, b) => data.depth[b] - data.depth[a])[0] ?? -1;
  return data;
}

export const fmt = n => n.toLocaleString("en-US");
export const dateText = (t, clock) => toDate(t).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", ...(clock ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }) + (clock ? " UTC" : "");
