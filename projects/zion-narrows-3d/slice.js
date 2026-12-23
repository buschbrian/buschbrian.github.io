// A cut straight across the river, through the rock surface. It keeps overhangs.
export function slice(world, k, half) {
  const { river } = world, x0 = river.at(river.x, k), z0 = river.at(river.z, k), y0 = river.at(river.level, k), i = Math.floor(k), nx = river.tx[i], nz = river.tz[i], ax = nz, az = -nx, high = half * 2, out = [];
  for (const mesh of world.solid.children) {
    const g = mesh.geometry, box = mesh.box;
    if (!mesh.visible || !box || !g.index) continue;
    if (box.min.x > x0 + half || box.max.x < x0 - half || box.min.z > z0 + half || box.max.z < z0 - half) continue;
    const p = g.attributes.position.array, ix = g.index.array, e = mesh.matrix.elements, s = e[0], [tx, ty, tz] = [e[12], e[13], e[14]], n = p.length / 3, d = new Float32Array(n), a = new Float32Array(n), h = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      const x = p[3 * v] * s + tx - x0, z = tz - p[3 * v + 1] * s - z0;
      d[v] = x * nx + z * nz + 1e-5;
      a[v] = x * ax + z * az;
      h[v] = p[3 * v + 2] * s + ty - y0;
    }
    for (let t = 0; t < ix.length; t += 3) {
      const A = ix[t], B = ix[t + 1], C = ix[t + 2], u = d[A] > 0, v = d[B] > 0, w = d[C] > 0;
      if (u === v && v === w) continue;
      if (Math.abs(a[A]) > half + 9 || h[A] > high + 9) continue;
      const q = [];
      for (const [m, o] of [[A, B], [B, C], [C, A]]) if (d[m] > 0 !== d[o] > 0) { const f = d[m] / (d[m] - d[o]); q.push(a[m] + (a[o] - a[m]) * f, h[m] + (h[o] - h[m]) * f); }
      if (q.length === 4) out.push(q);
    }
  }
  return out;
}
