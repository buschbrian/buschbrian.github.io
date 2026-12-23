// Where the flood north of Red Rock Pass could spread.
//
// The route is a line. Here the low ground along it becomes the zero, as in a relative elevation
// map of a river, and water fills everything within DEEP meters of it that joins the route.
// The depth is a choice made for the picture. The model says nothing about water past the outlet.
export const DEEP = 45; // m, the most the drawn flood stands above the valley floor
const REACH = 62; // cells of 90 m that the water may spread from the route

export function floodReach(route, routeGrid, dem, cols) {
  const { cols: w, rows: h, left, top } = route, size = w * h;
  const ground = new Float32Array(size);
  // The terrain has 270 m cells. Blend between them so the shore is not a staircase.
  for (let r = 0, i = 0; r < h; r++) {
    const y = Math.max(0, (top + r + .5) / 3 - .5), v = Math.floor(y), fy = y - v;
    for (let c = 0; c < w; c++, i++) {
      const x = (left + c + .5) / 3 - .5, u = Math.floor(x), fx = x - u, k = v * cols + u;
      ground[i] = ((dem[k] * (1 - fx) + dem[k + 1] * fx) * (1 - fy) + (dem[k + cols] * (1 - fx) + dem[k + cols + 1] * fx) * fy) / 10;
    }
  }
  // The valley floor at each step of the way: the lowest ground close to the line, never rising downstream.
  const floor = new Float32Array(256).fill(Infinity), queue = new Int32Array(size);
  const along = new Uint8Array(size), from = new Int32Array(size).fill(-1);
  let tail = 0;
  for (let i = 0; i < size; i++) {
    const p = routeGrid[i * 2];
    if (!p || routeGrid[i * 2 + 1] < 215) continue;
    floor[p] = Math.min(floor[p], ground[i]);
    along[i] = p;
    from[i] = i;
    queue[tail++] = i;
  }
  for (let p = 0, last = floor.find(Number.isFinite); p < 256; p++) floor[p] = last = Math.min(last, floor[p]);
  const calm = floor.map((_, p) => {
    let sum = 0;
    for (let q = p - 4; q <= p + 4; q++) sum += floor[Math.min(255, Math.max(0, q))];
    return sum / 9;
  });
  // Walk outward from the line. A cell takes its place along the route from the cell that reached it.
  const out = new Uint8Array(size * 2);
  for (let i = 0; i < size; i++) out[i * 2 + 1] = 255;
  for (let head = 0; head < tail; head++) {
    const i = queue[head], p = along[i], above = Math.max(0, ground[i] - calm[p]) / DEEP;
    // Water thins toward the limit of the walk, so it never ends in a straight edge.
    const c = i % w, r = (i - c) / w, o = from[i] % w, away = Math.hypot(c - o, r - (from[i] - o) / w);
    const thin = Math.max(0, away / REACH - .55) * 2.2;
    const level = Math.min(1, above + thin);
    out[i * 2] = p;
    out[i * 2 + 1] = Math.round(level * 255);
    if (level >= 1) continue;
    for (const [near, inside] of [[i - 1, c > 0], [i + 1, c < w - 1], [i - w, r > 0], [i + w, r < h - 1]]) {
      if (!inside || from[near] >= 0) continue;
      from[near] = from[i];
      along[near] = p;
      queue[tail++] = near;
    }
  }
  return out;
}
