import { downhill, sample } from "./slope.js";

// Hachures: the short downhill strokes that old maps used for slopes. Each one is a piece of a fall line,
// and steeper ground gets thicker strokes. near(x, y) says whether a place is worth drawing.
export function hachures(grid, gap, near) {
  const { cell, cols, rows, x0, y0 } = grid, wide = cols * cell, tall = rows * cell;
  const across = Math.ceil(wide / gap), down = Math.ceil(tall / gap), taken = new Int32Array(across * down).fill(-1);
  const box = (x, y) => { const c = Math.floor((x - x0) / gap), r = Math.floor((y0 - y) / gap); return c >= 0 && r >= 0 && c < across && r < down ? r * across + c : -1; };
  const step = Math.max(cell * 2, 8), most = Math.round(gap * 5 / step), out = [];
  // The same seeds every time, so the strokes stay put when the snow changes.
  let seed = 7;
  const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const order = Array.from(taken, (_, i) => [chance(), i]).sort((a, b) => a[0] - b[0]);
  for (const [, i] of order) {
    const jitterX = chance(), jitterY = chance();
    if (taken[i] >= 0) continue;
    let x = x0 + (i % across + jitterX) * gap, y = y0 - (Math.floor(i / across) + jitterY) * gap;
    if (!near(x, y)) continue;
    const points = [], id = out.length;
    let steep = 0;
    for (let n = 0; n < most; n++) {
      const spot = box(x, y);
      if (spot < 0 || (taken[spot] >= 0 && taken[spot] !== id)) break;
      const here = downhill(grid, x, y);
      if (!(here.slope > 4)) break;
      taken[spot] = id;
      steep += here.slope;
      points.push([x, y, sample(grid, x, y)]);
      x += here.dx * step;
      y += here.dy * step;
    }
    if (points.length < 4) continue;
    steep /= points.length;
    out.push({ points, thick: .5 + Math.min(1.3, steep / 32), shift: chance() * 90, step });
  }
  return out;
}
