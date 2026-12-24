// The walking network and the schedule, without any drawing. Distances are in meters, times in seconds after midnight.
export const LIMIT = 800; // a 10-minute walk at 4.8 km/h
export const PACE = LIMIT / 600;
export const WAITS = { ten: 600, fifteen: 900 };
const FAR = 9999;

// A gzip file: the length of a JSON header, the header, then arrays on 4-byte boundaries.
export function unpack(buffer) {
  const size = new Uint32Array(buffer, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const types = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int32: Int32Array, float32: Float32Array };
  for (const [name, [type, at, length]] of Object.entries(head.arrays)) head[name] = new types[type](buffer, 4 + size + at, length);
  return head;
}

export async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return unpack(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export function network(data, unit) {
  const { a, b, length, x, y, sx, sy, count } = data, nodes = x.length, edges = a.length;
  const first = new Uint32Array(nodes + 1), link = new Uint32Array(edges * 2), via = new Uint32Array(edges * 2), start = new Uint32Array(edges + 1);
  for (let e = 0; e < edges; e++) { first[a[e] + 1]++; first[b[e] + 1]++; start[e + 1] = start[e] + count[e]; }
  for (let n = 0; n < nodes; n++) first[n + 1] += first[n];
  const at = first.slice();
  for (let e = 0; e < edges; e++) { link[at[a[e]]] = b[e]; via[at[a[e]]++] = e; link[at[b[e]]] = a[e]; via[at[b[e]]++] = e; }

  // Every street as points in meters from the corner.
  const line = e => {
    const out = [[x[a[e]] * unit, y[a[e]] * unit]];
    for (let i = start[e]; i < start[e + 1]; i++) out.push([sx[i] * unit, sy[i] * unit]);
    out.push([x[b[e]] * unit, y[b[e]] * unit]);
    return out;
  };

  // Meters to every node from the nearest source, [node, meters already walked]. FAR past the limit.
  const heapNode = new Uint32Array(edges * 2 + nodes), heapCost = new Float64Array(edges * 2 + nodes);
  function walk(sources, limit = LIMIT) {
    const out = new Float32Array(nodes).fill(FAR);
    let size = 0;
    const push = (n, cost) => {
      const d = Math.fround(cost); // the same rounding as the result, or a street of no length would loop
      if (d > limit || d >= out[n]) return;
      out[n] = d;
      let i = size++;
      while (i) { const up = (i - 1) >> 1; if (heapCost[up] <= d) break; heapCost[i] = heapCost[up]; heapNode[i] = heapNode[up]; i = up; }
      heapCost[i] = d; heapNode[i] = n;
    };
    for (const [n, d] of sources) push(n, d);
    while (size) {
      const n = heapNode[0], d = heapCost[0], lastNode = heapNode[--size], lastCost = heapCost[size];
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= size) break;
        if (down + 1 < size && heapCost[down + 1] < heapCost[down]) down++;
        if (heapCost[down] >= lastCost) break;
        heapCost[i] = heapCost[down]; heapNode[i] = heapNode[down]; i = down;
      }
      heapCost[i] = lastCost; heapNode[i] = lastNode;
      if (d > out[n]) continue;
      for (let k = first[n]; k < first[n + 1]; k++) push(link[k], d + length[via[k]]);
    }
    return out;
  }

  // Paths that touch nothing else on the map, such as a roof deck, are no place to start a walk.
  const group = new Int32Array(nodes).fill(-1), sizes = [], stack = [];
  for (let n = 0; n < nodes; n++) {
    if (group[n] >= 0) continue;
    const id = sizes.push(0) - 1;
    group[n] = id; stack.push(n);
    while (stack.length) {
      const m = stack.pop();
      sizes[id]++;
      for (let k = first[m]; k < first[m + 1]; k++) if (group[link[k]] < 0) { group[link[k]] = id; stack.push(link[k]); }
    }
  }
  const main = sizes.indexOf(Math.max(...sizes)), apart = n => group[n] !== main;

  // The nearest spot on a street, through a grid of 60 m squares.
  const SQUARE = 60, squares = new Map();
  for (let e = 0; e < edges; e++) {
    if (apart(a[e])) continue;
    const p = line(e);
    for (let i = 1; i < p.length; i++) {
      const [x0, x1] = [p[i - 1][0], p[i][0]].sort((m, n) => m - n), [y0, y1] = [p[i - 1][1], p[i][1]].sort((m, n) => m - n);
      for (let c = Math.floor(x0 / SQUARE); c <= x1 / SQUARE; c++) for (let r = Math.floor(y0 / SQUARE); r <= y1 / SQUARE; r++) {
        const key = r * 4096 + c, list = squares.get(key);
        if (!list) squares.set(key, [e]); else if (list.at(-1) !== e) list.push(e);
      }
    }
  }
  function snap(px, py, reach = 120) {
    let best = null;
    const c0 = Math.floor((px - reach) / SQUARE), c1 = Math.floor((px + reach) / SQUARE), r0 = Math.floor((py - reach) / SQUARE), r1 = Math.floor((py + reach) / SQUARE);
    const seen = new Set();
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) for (const e of squares.get(r * 4096 + c) ?? []) {
      if (seen.has(e)) continue;
      seen.add(e);
      const p = line(e);
      let run = 0;
      for (let i = 1; i < p.length; i++) {
        const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, len = Math.hypot(dx, dy);
        const t = len ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (len * len))) : 0;
        const qx = ax + dx * t, qy = ay + dy * t, gap = Math.hypot(px - qx, py - qy);
        if (gap <= reach && (!best || gap < best.gap)) best = { edge: e, along: Math.min(length[e], run + len * t), x: qx, y: qy, gap };
        run += len;
      }
    }
    return best;
  }
  const from = spot => walk([[a[spot.edge], spot.along], [b[spot.edge], length[spot.edge] - spot.along]]);
  return { nodes, edges, line, walk, snap, from, apart, sizes: sizes.sort((m, n) => n - m) };
}

// The longest wait in a window, counting the last departure before it and the first one after it.
export function longestWait(times, w0, w1) {
  let before = -1, gap = 0;
  for (const t of times) {
    if (t <= w0) { before = t; continue; }
    if (before < 0) return Infinity;
    gap = Math.max(gap, t - before); before = t;
    if (t >= w1) return gap;
  }
  return before === w0 && w0 === w1 ? 0 : Infinity;
}

export function schedule(data) {
  const days = {}, cache = new Map();
  for (const day of ["weekday", "saturday", "sunday"]) {
    const owner = data[`${day}Stop`], size = data[`${day}Size`], raw = data[`${day}Time`], groups = [], byStop = data.stops.map(() => []);
    for (let g = 0, at = 0; g < owner.length; at += size[g++]) {
      const part = raw.subarray(at, at + size[g]), group = { stop: owner[g], times: part.map(v => v & 131071), trips: part.map(v => v >>> 17) };
      groups.push(group); byStop[owner[g]].push(group);
    }
    days[day] = { groups, byStop };
  }
  // The stops for an hour: any departure, a wait of 15 minutes at most, and 10 at most.
  function tiers(day, hour) {
    const key = `${day}${hour}`;
    if (!cache.has(key)) {
      const w0 = hour * 3600, w1 = w0 + 3600, any = new Set(), fifteen = new Set(), ten = new Set();
      for (const { stop, times } of days[day].groups) {
        if (times.some(t => t >= w0 && t < w1)) any.add(stop);
        const wait = longestWait(times, w0, w1);
        if (wait <= WAITS.fifteen) fifteen.add(stop);
        if (wait <= WAITS.ten) ten.add(stop);
      }
      cache.set(key, { any, fifteen, ten });
    }
    return cache.get(key);
  }
  // What a person can still catch: reach is [stop, meters]. For each route and direction, the soonest trip, from the
  // shortest walk among the stops where that trip can be caught.
  function next(day, now, reach, within = 3600) {
    const trips = new Map(), best = new Map();
    for (const [stop, meters] of reach) for (const group of days[day].byStop[stop]) for (let i = 0; i < group.times.length; i++) {
      const time = group.times[i], trip = group.trips[i];
      if (time < now + meters / PACE) continue;
      if (time > now + within) break;
      const old = trips.get(trip);
      if (!old) trips.set(trip, { sign: data.tripSign[trip], stop, meters, time, first: time });
      else {
        old.first = Math.min(old.first, time);
        if (meters < old.meters) Object.assign(old, { stop, meters, time });
      }
    }
    for (const t of trips.values()) if (!(best.get(t.sign)?.first <= t.first)) best.set(t.sign, t);
    return [...best.values()].sort((m, n) => m.time - n.time);
  }
  // One stop in one hour: its departures, the longest wait toward the best served next stop, and the first and last of the day.
  // The wait is Infinity when service starts or ends in the hour, because one side of it is missing.
  function hour(day, h, stop) {
    const groups = days[day].byStop[stop], w0 = h * 3600, w1 = w0 + 3600, all = groups.flatMap(g => [...g.times]);
    const busy = groups.filter(g => g.times.some(t => t >= w0 && t < w1));
    return { count: all.filter(t => t >= w0 && t < w1).length, ways: busy.length, first: Math.min(...all), last: Math.max(...all),
      wait: Math.min(Infinity, ...busy.map(g => longestWait(g.times, w0, w1))) };
  }
  return { tiers, next, hour };
}
