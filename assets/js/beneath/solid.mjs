// Turns a box of cells into the surface of a solid. The box comes from prepare_solid.py and is for a slab
// that turns past vertical, which a depth grid cannot hold.

// Surface nets: one point in every cell that the surface crosses, at the middle of the crossings on its
// edges, and one square for every grid line that goes through the surface.
export function solidMesh({ cols, rows, deep, body, top, part, sure }) {
  const layer = cols * rows, corner = [0, 1, cols, cols + 1, layer, layer + 1, layer + cols, layer + cols + 1];
  const edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  const number = new Int32Array(layer * deep).fill(-1), points = [], quads = [], v = new Float32Array(8);
  const read = (field, k, f, g, h) => {
    let sum = 0;
    for (let c = 0; c < 8; c++) sum += field[k + corner[c]] * (c & 1 ? f : 1 - f) * (c & 2 ? g : 1 - g) * (c & 4 ? h : 1 - h);
    return sum;
  };
  for (let d = 0; d < deep - 1; d++) for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const k = d * layer + r * cols + c;
    let inside = 0;
    for (let i = 0; i < 8; i++) { v[i] = body[k + corner[i]] - 127.5; if (v[i] > 0) inside++; }
    if (inside === 0 || inside === 8) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of edges) {
      if (v[a] > 0 === v[b] > 0) continue;
      const t = v[a] / (v[a] - v[b]);
      x += (a & 1) + t * ((b & 1) - (a & 1));
      y += (a >> 1 & 1) + t * ((b >> 1 & 1) - (a >> 1 & 1));
      z += (a >> 2) + t * ((b >> 2) - (a >> 2));
      n++;
    }
    x /= n; y /= n; z /= n;
    // The solid lies where body is large, so the way out is against its slope.
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 8; i++) { nx -= i & 1 ? v[i] : -v[i]; ny -= i & 2 ? v[i] : -v[i]; nz -= i & 4 ? v[i] : -v[i]; }
    number[k] = points.length;
    points.push([c + x, r + y, d + z, nx, ny, nz, (read(top, k, x, y, z) - 128) / 4, read(part, k, x, y, z) / 255, read(sure, k, x, y, z) / 255]);
  }
  const square = (a, b, c, d) => { if (a >= 0 && b >= 0 && c >= 0 && d >= 0) quads.push([a, b, c, d]); };
  for (let d = 0; d < deep - 1; d++) for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const k = d * layer + r * cols + c, here = body[k] > 127.5;
    if (r && d && here !== body[k + 1] > 127.5) square(number[k], number[k - cols], number[k - cols - layer], number[k - layer]);
    if (c && d && here !== body[k + cols] > 127.5) square(number[k], number[k - 1], number[k - 1 - layer], number[k - layer]);
    if (c && r && here !== body[k + layer] > 127.5) square(number[k], number[k - 1], number[k - 1 - cols], number[k - cols]);
  }
  // Top, bottom and edge are drawn one after the other, so each gets its own list.
  const index = [[], [], []];
  for (const q of quads) {
    const mean = i => (points[q[0]][i] + points[q[1]][i] + points[q[2]][i] + points[q[3]][i]) / 4;
    const [a, b, c, d] = q, kind = Math.abs(mean(6)) < 3 ? 0 : mean(7) > 0.85 ? 1 : 2;
    index[kind].push(a, b, c, a, c, d);
  }
  return { points, index };
}
