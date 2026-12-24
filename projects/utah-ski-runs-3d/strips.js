// Packs lines for lines.js. A piece is { run, thick, points: [[x, y, z], ...], look: i => [r, g, b, a] }, with y north
// and z up. This file has no imports, so a worker can use it too.
export function pack(pieces) {
  const count = pieces.reduce((n, p) => n + Math.max(0, p.points.length - 1), 0);
  const from = new Float32Array(count * 3), to = new Float32Array(count * 3), a = new Float32Array(count * 4), b = new Float32Array(count * 4), run = new Float32Array(count * 2);
  let k = 0;
  for (const { points, look, run: id = -2, thick = 1 } of pieces) for (let i = 1; i < points.length; i++, k++) {
    const p = points[i - 1], q = points[i], at = look(i - 1), end = look(i);
    from[3 * k] = p[0]; from[3 * k + 1] = p[2]; from[3 * k + 2] = -p[1];
    to[3 * k] = q[0]; to[3 * k + 1] = q[2]; to[3 * k + 2] = -q[1];
    for (let c = 0; c < 4; c++) { a[4 * k + c] = at[c]; b[4 * k + c] = end[c]; }
    run[2 * k] = id; run[2 * k + 1] = thick;
  }
  return { count, from, to, a, b, run };
}
