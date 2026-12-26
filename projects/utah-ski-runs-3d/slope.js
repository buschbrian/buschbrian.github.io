// Slope, fall lines and off angles on a grid of heights. The page and the pipeline both use this file.
//
// A grid is { z: Float32Array, cols, rows, cell, x0, y0 } in local metres. Row 0 is the north row, and (x0, y0) is the
// centre of the first cell. x goes east and y goes north.
const DEG = 180 / Math.PI;

// Height at a point, from the four cells around it. NaN outside the grid.
export function sample({ z, cols, rows, cell, x0, y0 }, x, y) {
  const c = (x - x0) / cell, r = (y0 - y) / cell;
  if (!(c >= 0 && r >= 0 && c <= cols - 1 && r <= rows - 1)) return NaN;
  const i = Math.min(Math.floor(c), cols - 2), j = Math.min(Math.floor(r), rows - 2), u = c - i, v = r - j, k = j * cols + i;
  return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + cols] * (1 - u) + z[k + cols + 1] * u) * v;
}

// The ground averaged over a circle of about this radius in metres: a Gaussian whose standard deviation is half the
// radius. A radius of 0 returns the grid itself.
export function smooth(grid, radius) {
  const { z, cols, rows, cell } = grid, sigma = radius / 2 / cell;
  if (!(sigma > 0)) return grid;
  const half = Math.ceil(3 * sigma), weights = Array.from({ length: 2 * half + 1 }, (_, k) => Math.exp(-((k - half) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((sum, w) => sum + w, 0), across = new Float32Array(z.length), out = new Float32Array(z.length);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += z[j * cols + Math.min(Math.max(i + k, 0), cols - 1)] * weights[k + half];
    across[j * cols + i] = sum / total;
  }
  const line = new Float64Array(cols);
  for (let j = 0; j < rows; j++) {
    line.fill(0);
    for (let k = -half; k <= half; k++) {
      const from = Math.min(Math.max(j + k, 0), rows - 1) * cols, w = weights[k + half];
      for (let i = 0; i < cols; i++) line[i] += across[from + i] * w;
    }
    for (let i = 0; i < cols; i++) out[j * cols + i] = line[i] / total;
  }
  return { ...grid, z: out };
}

// The steepest way down from a point: the slope in degrees and a unit vector. The vector is 0, 0 on level ground.
export function downhill(grid, x, y) {
  const { cell } = grid;
  const gx = (sample(grid, x + cell, y) - sample(grid, x - cell, y)) / (2 * cell);
  const gy = (sample(grid, x, y + cell) - sample(grid, x, y - cell)) / (2 * cell);
  const rise = Math.hypot(gx, gy);
  return { slope: Math.atan(rise) * DEG, dx: rise ? -gx / rise : rise, dy: rise ? -gy / rise : rise };
}

// The path that always takes the steepest way down. It stops in a hollow, on ground flatter than `flat` degrees, at
// the edge of the grid, or after `length` metres.
export function fallLine(grid, x, y, { step = 5, length = 5000, flat = 1 } = {}) {
  let z = sample(grid, x, y);
  const path = Number.isNaN(z) ? [] : [[x, y, z]];
  for (let gone = step; path.length && gone <= length; gone += step) {
    const here = downhill(grid, x, y);
    if (!(here.slope >= flat)) break;
    const mid = downhill(grid, x + here.dx * step / 2, y + here.dy * step / 2);   // the direction halfway along the step
    const nx = x + mid.dx * step, ny = y + mid.dy * step, nz = sample(grid, nx, ny);
    if (!(nz < z)) break;
    path.push([x = nx, y = ny, z = nz]);
  }
  return path;
}

// For each point of a line, in the order that a skier goes: the slope of the surface, the off angle (0 straight down,
// 90 level across, 180 straight up; NaN on level ground), and the pitch along the line, which is negative uphill.
export function compare(grid, points) {
  return points.map(([x, y], i) => {
    const [ax, ay] = points[Math.max(i - 1, 0)], [bx, by] = points[Math.min(i + 1, points.length - 1)];
    const { slope, dx, dy } = downhill(grid, x, y), run = Math.hypot(bx - ax, by - ay);
    const cos = (dx * (bx - ax) + dy * (by - ay)) / run;
    const off = dx || dy ? Math.acos(Math.min(1, Math.max(-1, cos))) * DEG : NaN;
    return { pitch: Math.atan(Math.tan(slope / DEG) * cos) * DEG, slope, off };
  });
}
