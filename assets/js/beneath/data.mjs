// Loads the scene files and holds the map math. Nothing here draws.
//
// Every Beneath map uses this folder. The page of a place has an import map that says where its
// "region" and "story" modules are, and the data files sit beside the page.
//
// World units are kilometers: x runs east, y runs up and z runs south. The grid is flat,
// with longitude scaled at the latitude of its middle. A place far from the equator can ask for a map
// projection instead. Its files then hold kilometers in the projection written as degrees of this grid,
// so all the code that draws stays the same. at turns a real place into those numbers and geo turns them
// back. window.py has the same math.
import place from "region";

const KM = 111.195;
export const projected = place.projection === "laea";
export const [WEST_LON, EAST_LON, SOUTH_LAT, NORTH_LAT] = place.window;
const LON0 = (WEST_LON + EAST_LON) / 2, LAT0 = (SOUTH_LAT + NORTH_LAT) / 2;
const EAST = KM * Math.cos(LAT0 * Math.PI / 180);
export const X = lon => (lon - LON0) * EAST;
export const Z = lat => (LAT0 - lat) * KM;
export const lonAt = x => x / EAST + LON0;
export const latAt = z => LAT0 - z / KM;
const RADIUS = KM * 180 / Math.PI, rad = Math.PI / 180, sin0 = Math.sin(LAT0 * rad), cos0 = Math.cos(LAT0 * rad);
export const at = (lon, lat) => {
  if (!projected) return [lon, lat];
  const a = (lon - LON0) * rad, sin = Math.sin(lat * rad), cos = Math.cos(lat * rad), k = RADIUS * Math.sqrt(2 / (1 + sin0 * sin + cos0 * cos * Math.cos(a)));
  return [LON0 + k * cos * Math.sin(a) / EAST, LAT0 + k * (cos0 * sin - sin0 * cos * Math.cos(a)) / KM];
};
export const geo = (u, v) => {
  if (!projected) return [u, v];
  const x = X(u), y = -Z(v), r = Math.max(Math.hypot(x, y), 1e-9), a = 2 * Math.asin(r / 2 / RADIUS), sin = Math.sin(a), cos = Math.cos(a);
  return [LON0 + Math.atan2(x * sin, r * cos0 * cos - y * sin0 * sin) / rad, Math.asin(cos * sin0 + y * sin * cos0 / r) / rad];
};
// How far true north leans to the right of the top of the map, in radians.
export const northAt = (u, v) => {
  if (!projected) return 0;
  const [lon, lat] = geo(u, v), [a, b] = at(lon, lat + 0.01);
  return Math.atan2(X(a) - X(u), Z(v) - Z(b));
};
// The places in region.mjs are plain longitudes and latitudes.
export const region = !projected ? place : {
  ...place,
  labels: Object.fromEntries(Object.entries(place.labels).map(([kind, list]) => [kind, list.map(([text, lon, lat]) => [text, ...at(lon, lat)])])),
  plateLabels: place.plateLabels.map(([plate, key, lon, lat, depth]) => [plate, key, ...at(lon, lat), depth]),
  section: [...at(...place.section), place.section[2]]
};
export const FLOOR = region.floor; // depth of the bottom of the block, in km
export const latText = (lat, digits = 1) => Math.abs(lat).toFixed(digits) + "° " + (lat < 0 ? "S" : "N");
// A window across the 180th meridian counts on past 180, so 185 is 175° W.
export const lonText = (lon, digits = 1) => Math.abs(lon > 180 ? lon - 360 : lon).toFixed(digits) + "° " + (lon < 0 || lon > 180 ? "W" : "E");

// The data are metric. The page gives US units first, with the metric value beside them.
export const miles = km => km / 1.609344;
export const feet = m => m / 0.3048;
const short = v => v < 9.95 ? String(Math.round(v * 10) / 10) : fmt(Math.round(v));
export const mi = km => (miles(km) < 2.95 ? short(miles(km)) : fmt(Math.round(miles(km)))) + " mi";
export const both = km => mi(km) + " (" + short(km) + " km)";
export const tall = m => (feet(m) < 9.5 ? short(feet(m)) : fmt(Math.round(feet(m)))) + " ft (" + short(m) + " m)";

const EPOCH = Date.UTC(2000, 0, 1);
export const secs = (y, m = 0, d = 1, h = 0) => (Date.UTC(y, m, d, h) - EPOCH) / 1000;
export const toDate = t => new Date(EPOCH + t * 1000);

export const breaks = [...region.breaks || [70, 150, 300, 450], Infinity];
export const classNames = [0, ...breaks.slice(0, 4)].map((d, k) => breaks[k] < Infinity ? Math.round(miles(d)) + "–" + Math.round(miles(breaks[k])) + " mi (" + d + "–" + breaks[k] + " km)" : Math.round(miles(d)) + " mi (" + d + " km) or more");
// One hue from dark to light. The deepest earthquakes are the fewest, so they get the brightest step.
export const depthColors = ["#cc5b22", "#ec8734", "#fbad58", "#ffd08c", "#fff1de"];
// Each color belongs to the middle of its range, and the colors in between are blended.
// The first pair is the color at sea level.
export const depthRamp = (region.ramp || [0, 35, 110, 225, 375, 525]).map((d, k) => [d, k ? depthColors[k - 1] : "#a53f1a"]);
export const depthClass = d => breaks.findIndex(b => d < b);

// Modified Mercalli intensity from 4 up, with the words USGS uses. It is light to dark, and each
// step covers the values that round to it.
export const shakeSteps = [
  [4, "IV", "light", "#f5eca0"], [5, "V", "moderate", "#f6cb4c"], [6, "VI", "strong", "#ee9633"],
  [7, "VII", "very strong", "#da5730"], [8, "VIII", "severe", "#a9253c"], [9, "IX", "violent", "#641138"]
];
export const shakeStep = mmi => shakeSteps[Math.min(Math.max(Math.round(mmi), 4), 9) - 4];

const compassPoints = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

async function get(url, type) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + " did not load (" + response.status + ")");
  return response[type]();
}

// Undo pack in prepare_layers.py: rebuild each height from its neighbors and a stored error.
function unpack(bytes, cols, rows) {
  const n = cols * rows, out = new Int16Array(n), down = new Int32Array(cols);
  if (bytes.length !== n * 2) throw new Error("The terrain file is not complete");
  for (let i = 0; i < n;) for (let c = 0, across = 0; c < cols; c++, i++) {
    const code = bytes[i] << 8 | bytes[n + i];
    down[c] += code >>> 1 ^ -(code & 1);
    across += down[c];
    out[i] = across;
  }
  return out;
}

export async function loadData(progress) {
  const files = [["scene.json", "json"], ["quakes.bin", "arrayBuffer"], ["slab.bin", "arrayBuffer"], ["terrain.bin", "arrayBuffer"], ["plates.bin", "arrayBuffer"], ["layers.json", "json"], ["events.json", "json"], ["volcanoes.json", "json"], ["places.json", "json"], ["places.bin", "arrayBuffer"]];
  if (region.solid) files.push(["solid.json", "json"], ["solid.bin", "arrayBuffer"], ["gaps.bin", "arrayBuffer"]);
  let done = 0;
  const [meta, qb, sb, tb, pb, layers, products, cards, places, nb, box, cells, gaps] = await Promise.all(files.map(async ([url, type]) => {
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
    terrain: { ...layers.terrain, heights: unpack(new Uint8Array(tb), layers.terrain.cols, layers.terrain.rows) },
    // Some volcanoes are on the Smithsonian's list under the name of an old caldera. Those have two names here.
    volcanoes: layers.volcanoes.map(([listed, lon, lat, elevation, , slab, arc], k) => {
      const { name, recent, ...rest } = cards.volcanoes[k], plain = listed.replaceAll("[", "(").replaceAll("]", ")");
      return { ...rest, name: name || plain.replace(/ \(.*/, ""), full: name ? name + " (" + listed + ")" : plain, lon, lat, elevation, slab, arc,
        // The last day of an eruption belongs to it.
        eruptions: recent.map(([from, to, vei, going]) => ({ from, to: to + 86400, vei, going })) };
    }),
    mechanisms: layers.mechanisms, boundaries: layers.boundaries, faults: layers.faults, coast: layers.coast
  };

  // Great earthquakes from before the period of the map come after all the others. They have a time before 2000,
  // and the map shows one only while it is selected.
  const older = products.history || [], longer = (list, k) => { const a = new Float64Array(n + older.length); a.set(list); older.forEach((r, i) => { a[n + i] = r[k]; }); return a; };
  data.total = n + older.length;
  data.older = older.map((r, i) => n + i);
  if (older.length) {
    data.ids.push(...older.map(r => r[0]));
    for (const [k, name] of ["lon", "lat", "depth", "mag", "time"].entries()) data[name] = longer(data[name], k + 1);
    data.kind = Uint8Array.from([...data.kind, ...older.map(r => data.kinds.indexOf(r[6]))]);
  }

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

  // The drawn plates: top and bottom in km, how much of a cell the plate covers, and
  // whether Slab2 models it there (sure = 1) or it is the seafloor side of the trench (0).
  const { cols: pc, rows: pr } = layers.plates;
  data.plates = {};
  for (const { key: name } of region.plates) {
    const { offset, edges } = layers.plates[name], cells = pc * pr;
    data.plates[name] = {
      cols: pc, rows: pr, edges,
      top: new Int16Array(pb, offset, cells), bottom: new Int16Array(pb, offset + 2 * cells, cells),
      cover: new Uint8Array(pb, offset + 4 * cells, cells), sure: new Uint8Array(pb, offset + 5 * cells, cells)
    };
  }

  // A slab that turns past vertical, as a box of cells: distance to its top and to its outside in quarters of
  // a kilometer, the way from top to bottom, and whether it is modeled. See prepare_solid.py.
  if (region.solid) {
    const size = box.cols * box.rows * box.deep, [top, body, part, sure] = [0, 1, 2, 3].map(k => new Uint8Array(cells, k * size, size));
    data.solid = { ...box, top, body, part, sure };
    const km = new Uint16Array(gaps, 0, n), side = new Uint8Array(gaps, 2 * n, n);
    // The straight distance to the top of the slab, and where from it: 0 above, 1 inside, 2 past an edge, 3 beneath.
    data.gap = i => ({ km: km[i] / 10, side: side[i] });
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

  // Where the USGS catalog says each earthquake was: a town with a distance and a direction, or only a region.
  const town = new Uint16Array(nb, 0, n), away = new Uint16Array(nb, 2 * n, n), way = new Uint8Array(nb, 4 * n, n);
  data.place = i => i >= n ? { name: "", km: 0 } : ({ name: places.names[town[i]], km: away[i], way: compassPoints[way[i]] });
  const assigned = new Set(places.assigned);
  data.depthAssigned = i => assigned.has(i);

  // What USGS publishes about each large earthquake: shaking, the people in it and slip on the fault.
  data.products = products;
  data.detail = i => products.events[data.ids[i]] || {};
  data.fault = i => products.faults[data.ids[i]];
  let shaking = null;
  // The grids of all ShakeMaps are one file, and the page only gets it when it is needed.
  data.shaking = async i => {
    const { shake } = data.detail(i);
    if (!shake) return null;
    shaking ||= get("shake.bin", "arrayBuffer").catch(error => { shaking = null; throw error; });
    const [lon0, lat0, cols, rows, offset] = shake;
    return { lon0, lat0, cols, rows, step: products.step, codes: new Uint8Array(await shaking, offset, cols * rows) };
  };

  data.index = id => data.ids.indexOf(id);
  data.name = i => region.earthquakes[data.ids[i]] || "Magnitude " + data.mag[i].toFixed(1) + " earthquake";
  data.magLabel = i => {
    const type = data.kinds[data.kind[i]];
    return (type === "mb" ? "mb" : type === "ms" ? "Ms" : type === "m" ? "M" : "M" + type.slice(1)) + " " + data.mag[i].toFixed(1);
  };
  const all = [...Array(n).keys()];
  data.large = all.filter(i => data.mag[i] >= 7);
  data.deepest = all.reduce((a, b) => data.depth[b] > data.depth[a] ? b : a);
  // The top of every plate that Slab2 models at a place, as [depth, plate].
  data.tops = (lo, la) => region.plates.flatMap(plate => plate.slabs.map(key => [data.slabDepth(key, lo, la), plate])).filter(p => p[0] !== null);
  return data;
}

export function fmt(n) { return n.toLocaleString("en-US"); }
export const dateText = (t, clock) => toDate(t).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", ...(clock ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }) + (clock ? " UTC" : "");
