// Reading the packed files, and the arithmetic of time. No drawing here, so the tests can use it.
export const DAY0 = Date.UTC(1992, 0, 1), DAY = 86400000, LAST = 12054; // LAST is January 1, 2025, counted in days from January 1, 1992.
export const WIDE = 528, DEEP = 624;   // kilometers, east to west and north to south
export const NATURAL = 0, PEOPLE = 1, UNKNOWN = 2;

// Each number is stored as its high byte and low byte in two separate runs.
export function reader(bytes) {
  let at = 0;
  const take = (n) => { if (at + n > bytes.length) throw new Error("Incomplete scene file."); const part = bytes.subarray(at, at + n); at += n; return part; };
  return {
    bytes: (n) => take(n),
    pairs: (n) => { const high = take(n), low = take(n), out = new Uint16Array(n); for (let i = 0; i < n; i++) out[i] = high[i] << 8 | low[i]; return out; },
    end: () => { if (at !== bytes.length) throw new Error("Unexpected data at the end of a scene file."); },
  };
}

// A grid stored as the error of a guess from the cells to the left and above.
export function unpack(bytes, cols, rows) {
  const n = cols * rows;
  if (bytes.length !== n * 2) throw new Error("Incomplete scene file.");
  const out = new Int32Array(n);
  for (let r = 0, i = 0; r < rows; r++) {
    let run = 0;
    for (let c = 0; c < cols; c++, i++) {
      const code = bytes[i] << 8 | bytes[n + i];
      run += code >>> 1 ^ -(code & 1);
      out[i] = run + (r ? out[i - cols] : 0);
    }
  }
  return out;
}

export function readStarts(bytes) {
  const n = bytes.length / 12, r = reader(bytes);
  if (!Number.isInteger(n)) throw new Error("Incomplete scene file.");
  const u = r.pairs(n), v = r.pairs(n), day = r.pairs(n), minute = r.pairs(n), size = r.pairs(n), cause = r.bytes(n), kind = r.bytes(n);
  r.end();
  // Running totals, so the count between any two days is two reads.
  const upTo = [0, 1, 2].map(() => new Uint32Array(LAST + 2));
  for (let i = 0; i < n; i++) upTo[cause[i]][day[i] + 1]++;
  for (const t of upTo) for (let d = 1; d < t.length; d++) t[d] += t[d - 1];
  return { n, u, v, day, minute, cause, kind, upTo, acres: (i) => 10 ** (size[i] / 8000 - 2), logAcres: (i) => size[i] / 8000 - 2 };
}
// Starts of one cause from the first day up to, but not on, the last.
export function between(starts, cause, first, last) {
  const t = starts.upTo[cause], at = (d) => t[Math.min(t.length - 1, Math.max(0, Math.floor(d)))];
  return Math.max(0, at(last) - at(first));
}

export function readBurns(bytes, count) {
  const r = reader(bytes), head = Array.from({ length: 5 }, () => r.pairs(count));
  const sum = (a) => a.reduce((x, y) => x + y, 0), corners = sum(head[2]), edges = sum(head[3]), faces = sum(head[4]);
  const out = { day: head[0], cause: head[1], size: head[2], corners, u: r.pairs(corners), v: r.pairs(corners), edges: r.pairs(edges * 2), faces: r.pairs(faces) };
  r.end();
  return out;
}

export function readStrikes(bytes) {
  const n = bytes.length / 7, r = reader(bytes);
  if (!Number.isInteger(n)) throw new Error("Incomplete scene file.");
  const u = r.pairs(n), v = r.pairs(n), minute = r.pairs(n), tag = r.bytes(n);
  r.end();
  return { n, u, v, minute, count: tag.map((t) => t & 127), utah: tag.map((t) => t >> 7) }; // the top bit marks a strike in Utah
}

export const dayNumber = (year, month = 1, day = 1) => Math.round((Date.UTC(year, month - 1, day) - DAY0) / DAY);
export const dateOf = (day) => new Date(DAY0 + Math.floor(day) * DAY);
export const yearOf = (day) => dateOf(day).getUTCFullYear();
export const say = (day, how = { year: "numeric", month: "long", day: "numeric" }) => dateOf(day).toLocaleDateString("en-US", { timeZone: "UTC", ...how });
export const clock = (minute) => { const m = (Math.floor(minute) % 1440 + 1440) % 1440, h = Math.floor(m / 60); return `${(h + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`; };
// Share of the calendar year that has passed, with February 29 always counted so that every date keeps its place.
export function seasonOf(day) {
  const d = dateOf(day);
  return (Date.UTC(2024, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(2024, 0, 1)) / DAY / 366;
}
// A move between one season and all years runs the date through as many as 32 summers in a second or two. If they all stayed lit, the picture would flash.
// The other years go dark before the date runs, or come back after it. Returns how far the move is, and how dark the other years are.
const part = (t, a, b) => { const v = Math.min(1, Math.max(0, (t - a) / (b - a))); return v * v * (3 - 2 * v); };
export function seasonMove(t, inward) {
  return inward ? [Math.max(0, (t - 0.15) / 0.85), t < 1 ? part(t, 0, 0.25) : 0] : [Math.min(1, t / 0.85), 1 - part(t, 0.72, 1)];
}
export const acresText = (a) => a >= 10 ? Math.round(a).toLocaleString("en-US") : a >= 1 ? String(Math.round(a * 10) / 10) : a >= 0.1 ? String(Math.round(a * 10) / 10) : "less than 0.1";
