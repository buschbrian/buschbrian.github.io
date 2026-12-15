// Two-point measurement math and the plan view for the camera locator.
// Plain arrays only. Scene axes: +x east, +y up, -z north.

export const M_TO_FT = 3.28084;

export function measureParts(a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  return {
    direct: Math.hypot(dx, dy, dz),
    horizontal: Math.hypot(dx, dz),
    rise: Math.abs(dy),
  };
}

// Lengths are rounded to the nearest half meter or whole foot. The model is an
// estimate, so finer digits would suggest more than it can show.
export function formatLength(meters, units) {
  if (units === "m") return `${(Math.round(meters * 2) / 2).toFixed(1)} m`;
  return `${Math.round(meters * M_TO_FT).toLocaleString("en-US")} ft`;
}

export function formatElevation(localY, floorAslM, units) {
  const asl = floorAslM + localY;
  if (units === "m") return `${Math.round(asl).toLocaleString("en-US")} m above sea level`;
  return `${Math.round(asl * M_TO_FT).toLocaleString("en-US")} ft above sea level`;
}

export function describeMeasurement(a, b, units, surfaces = []) {
  const p = measureParts(a, b);
  const where = surfaces.length === 2 && surfaces[0] === surfaces[1]
    ? `Both points are on the ${surfaces[0]}.`
    : surfaces.length === 2
      ? `Point A is on the ${surfaces[0]}. Point B is on the ${surfaces[1]}.`
      : "";
  return {
    ...p,
    text:
      `Estimate from the model. Direct length ${formatLength(p.direct, units)}. ` +
      `Horizontal ${formatLength(p.horizontal, units)}. Rise ${formatLength(p.rise, units)}.` +
      (where ? ` ${where}` : ""),
  };
}

// Squared distance from point p to triangle abc (closest point method from
// Ericson, Real-Time Collision Detection, 5.1.5). All inputs are [x, y, z].
export function distanceSqToTriangle(p, a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const at = (o, u, s, v = [0, 0, 0], t = 0) => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
  const dist2 = q => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dist2(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dist2(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return dist2(at(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dist2(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return dist2(at(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    return dist2(at(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  }
  const sum = va + vb + vc;
  if (sum === 0) return dist2(a);
  return dist2(at(a, ab, vb / sum, ac, vc / sum));
}

// Shortest distance from p to a triangle mesh. Triangles whose bounding box is
// farther than maxDistance are skipped. Returns Infinity when none is near.
export function distanceToMesh(positions, indices, p, maxDistance = Infinity) {
  let best = Infinity;
  const v = i => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ia = indices[t] * 3;
    const ib = indices[t + 1] * 3;
    const ic = indices[t + 2] * 3;
    let skip = false;
    for (let k = 0; k < 3 && !skip; k += 1) {
      const lo = Math.min(positions[ia + k], positions[ib + k], positions[ic + k]);
      const hi = Math.max(positions[ia + k], positions[ib + k], positions[ic + k]);
      if (p[k] < lo - maxDistance || p[k] > hi + maxDistance) skip = true;
    }
    if (skip) continue;
    const d = distanceSqToTriangle(p, v(indices[t]), v(indices[t + 1]), v(indices[t + 2]));
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// A shared link rounds points to 0.01 m, so 0.25 m is a safe match.
export const ENDPOINT_TOLERANCE_M = 0.25;

// Checks shared measurement points against the geometry that is loaded and
// visible. meshes: { arch, terrain }, each { positions, indices } or null when
// that surface is not available. Terrain may also carry innerCut, the radius
// in meters where the terrain is not drawn. A point with a null surface (an
// older link) can match either surface. Points are never moved.
export function verifyEndpoints(points, meshes, tolerance = ENDPOINT_TOLERANCE_M) {
  const kept = [];
  const dropped = [];
  const onSurface = (name, pos) => {
    const mesh = meshes[name];
    if (!mesh) return "unavailable";
    if (name === "terrain" && Math.hypot(pos[0], pos[2]) < (mesh.innerCut || 0)) return "off-surface";
    return distanceToMesh(mesh.positions, mesh.indices, pos, tolerance) <= tolerance ? "ok" : "off-surface";
  };
  for (const point of points) {
    const candidates = point.surface ? [point.surface] : ["arch", "terrain"];
    let result = "off-surface";
    let matched = null;
    let anyUnavailable = false;
    for (const name of candidates) {
      if (name !== "arch" && name !== "terrain") continue;
      const r = onSurface(name, point.pos);
      if (r === "ok") {
        matched = name;
        break;
      }
      if (r === "unavailable") anyUnavailable = true;
    }
    if (matched) {
      kept.push({ surface: matched, pos: point.pos.slice() });
    } else {
      if (anyUnavailable) result = "unavailable";
      dropped.push({ surface: point.surface, pos: point.pos.slice(), reason: result });
    }
  }
  return { kept, dropped };
}

// Plan view, north up. Returns a function from scene [x, y, z] to SVG [x, y].
export function planProjector(points, width, height, pad = 16) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[2]);
    maxZ = Math.max(maxZ, p[2]);
  }
  if (!Number.isFinite(minX)) return null;
  const spanX = Math.max(maxX - minX, 1);
  const spanZ = Math.max(maxZ - minZ, 1);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
  const ox = pad + ((width - pad * 2) - spanX * scale) / 2;
  const oy = pad + ((height - pad * 2) - spanZ * scale) / 2;
  const project = p => [ox + (p[0] - minX) * scale, oy + (p[2] - minZ) * scale];
  project.scale = scale;
  return project;
}

// Keeps every nth point and the last point, to make short SVG paths.
export function thin(points, every) {
  if (every <= 1) return points.slice();
  const out = points.filter((_, i) => i % every === 0);
  if (points.length && out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}
