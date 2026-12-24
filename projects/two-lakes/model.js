import { unpack } from "/projects/lake-bonneville/model.js";

const VERSION = "1";
const file = name => new URL("./data/" + name + "?v=" + VERSION, import.meta.url);
export const FT = .3048;
export const ACRES = 1 / 4046.8564224;
const DAY = 86400000, ZERO = Date.UTC(1935, 1, 2); // day 0 is the first day of the Lake Mead record

export const dayOf = text => Math.round((Date.parse(text + "T00:00Z") - ZERO) / DAY);
export const dateOf = day => new Date(ZERO + Math.round(day) * DAY);
export const yearOf = day => dateOf(day).getUTCFullYear();

// One lake's daily levels in feet, with the questions the page asks about them.
export function record({ start, steps }) {
  const first = dayOf(start), feet = new Float64Array(steps.length);
  let sum = 0, top = 0, low = Infinity;
  for (let i = 0; i < steps.length; i++) {
    feet[i] = (sum += steps[i]) / 100;
    if (feet[i] > feet[top]) top = i;
    low = Math.min(low, feet[i]);
  }
  const last = first + feet.length - 1, clip = day => Math.min(last, Math.max(first, day));
  const at = day => {
    const x = clip(day) - first, i = Math.floor(x), t = x - i;
    return t ? feet[i] + (feet[i + 1] - feet[i]) * t : feet[i];
  };
  return {
    first, last, feet, low, peak: feet[top], peakDay: first + top, at, clip,
    // Walk back in time and note each day that stood higher than every later day.
    // The ground between two of those levels was last under water on the earlier day.
    // visit(from, to, day) gets each step. The highest level so far comes back.
    back(day, visit) {
      const now = Math.floor(clip(day)) - first;
      let high = at(day);
      for (let i = now; i >= 0; i--) if (feet[i] > high) { visit(high, feet[i], first + i); high = feet[i]; }
      return high;
    },
    // The last day before this one when the lake was at least this low, or this high.
    since(day, sign) {
      const now = Math.floor(clip(day)) - first;
      for (let i = now - 1; i >= 0; i--) if ((feet[i] - feet[now]) * sign >= 0) return first + i;
      return null;
    },
    // Share of all days up to this one with the water above a level.
    share(level, day) {
      const now = Math.floor(clip(day)) - first;
      let under = 0;
      for (let i = 0; i <= now; i++) under += feet[i] >= level;
      return under / (now + 1);
    }
  };
}

// The highest shore of each year that the lake has not come back to. These are the lines on the ground.
export function shores(lake, day) {
  const out = [];
  let year = 0;
  lake.back(day, (from, to, when) => {
    const y = yearOf(when);
    if (y === year) out[out.length - 1] = { feet: to, year, day: when };
    else out.push({ feet: to, year: year = y, day: when });
  });
  return out;
}

// For a list of heights: years since each was under water (-1 is never) and feet to the nearest line.
export const TABLE = 2048;
export function dates(lake, day, out = new Float32Array(TABLE * 2)) {
  const low = lake.low - 1, step = (lake.peak + 1 - low) / TABLE, slot = feet => Math.min(TABLE, Math.max(0, Math.ceil((feet - low) / step - .5)));
  const today = lake.clip(day);
  for (let i = 0; i < TABLE; i++) { out[i * 2] = i < slot(lake.at(day)) ? 0 : -1; out[i * 2 + 1] = 1e3; }
  lake.back(day, (from, to, when) => { for (let i = slot(from), end = slot(to); i < end; i++) out[i * 2] = (today - when) / 365.25; });
  const lines = shores(lake, day);
  for (let i = 0, k = 0; lines.length && i < TABLE; i++) {
    const feet = low + (i + .5) * step;
    while (k < lines.length - 1 && Math.abs(lines[k + 1].feet - feet) < Math.abs(lines[k].feet - feet)) k++;
    out[i * 2 + 1] = lines[k].feet - feet;
  }
  return out;
}

// Acres under water at any level, counted from the cells that the lake can reach.
export function areas(heights, reach, datum, cell, peak) {
  const low = 500, per = 5, counts = new Float64Array(Math.ceil((peak + 2 - low) * per) + 1);
  for (let i = 0; i < heights.length; i++) if (reach[i]) counts[Math.min(counts.length - 1, Math.max(0, Math.ceil(((heights[i] - datum) / FT - low) * per)))]++;
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  return feet => {
    const x = Math.min(counts.length - 1.001, Math.max(0, (feet - low) * per)), i = Math.floor(x);
    return (counts[i] + (counts[i + 1] - counts[i]) * (x - i)) * cell * cell * ACRES;
  };
}

// In a close-up, start from the cells that the whole lake reaches and fill outward.
export function fill(heights, side, full, start) {
  const out = new Uint8Array(side * side), stack = [];
  for (let i = 0; i < out.length; i++) if (heights[i] <= full && start(i % side, Math.floor(i / side))) { out[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), c = i % side, r = (i - c) / side;
    for (let y = Math.max(0, r - 1); y <= Math.min(side - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(side - 1, c + 1); x++) {
      const j = y * side + x;
      if (!out[j] && heights[j] <= full) { out[j] = 1; stack.push(j); }
    }
  }
  return out;
}

// A shoreline runs between a wet cell and a dry one, so let water reach one cell further.
export function widen(reach, cols) {
  const out = reach.slice();
  for (let i = cols + 1; i < reach.length - cols - 1; i++) if (reach[i - 1] || reach[i + 1] || reach[i - cols] || reach[i + cols]) out[i] = 1;
  return out;
}

export const fineMeters = (codes, { zero, knee }, step) => {
  const under = Math.round((knee - zero) / step), out = new Float32Array(codes.length);
  for (let i = 0; i < out.length; i++) out[i] = codes[i] < under ? zero + codes[i] * step : knee + codes[i] - under;
  return out;
};

async function get(url, as) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url + " " + response.status);
  return response[as]();
}
export async function loadRecords() {
  const [levels, closeups] = await Promise.all([get(file("levels.json"), "json"), get(file("closeups.json"), "json")]);
  return { mead: record(levels.mead), powell: record(levels.powell), closeups };
}
export async function loadCloseup(name, { side, step, places }) {
  const [blob, picture] = await Promise.all([get(file(name + ".gz"), "blob"), get(file(name + "-light.webp"), "blob")]);
  const bytes = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return { ...places[name], name, heights: fineMeters(unpack(new Uint8Array(bytes), side, side), places[name], step),
    light: await createImageBitmap(picture, { colorSpaceConversion: "none", premultiplyAlpha: "none" }) };
}
