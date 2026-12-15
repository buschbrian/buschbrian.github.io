// Vertical cross-sections of a triangle mesh, as plain arrays.
// positions: flat [x, y, z, ...]; indices: flat [a, b, c, ...].
// Scene axes: +x east, +y up, -z north.
//
// Two plane directions:
//   "ns" runs north-south. It holds x = offset. The profile runs south to north.
//   "ew" runs east-west. It holds z = offset. The profile runs west to east.
// The result has only the segments where triangles cross the plane. It does
// not join gaps or fill a solid volume.

export const SECTION_AXES = Object.freeze(["ew", "ns"]);

const MIN_SEGMENT = 1e-9;

export function meshBounds(positions) {
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (y < b.minY) b.minY = y;
    if (y > b.maxY) b.maxY = y;
    if (z < b.minZ) b.minZ = z;
    if (z > b.maxZ) b.maxZ = z;
  }
  return b;
}

// Offset range for a plane: inside the mesh bounds and within halfWidth of
// the arch center. Returns null when the two ranges do not overlap.
export function sectionRange(bounds, axis, center, halfWidth = 60) {
  const lo = axis === "ns" ? bounds.minX : bounds.minZ;
  const hi = axis === "ns" ? bounds.maxX : bounds.maxZ;
  const c = axis === "ns" ? center[0] : center[2];
  const min = Math.max(lo, c - halfWidth);
  const max = Math.min(hi, c + halfWidth);
  if (!(min <= max)) return null;
  return { min, max, center: Math.max(min, Math.min(max, c)) };
}

export function clampOffset(range, offset) {
  if (!range || !Number.isFinite(offset)) return range ? range.center : null;
  return Math.max(range.min, Math.min(range.max, offset));
}

// Profile coordinate u for a 3D point on the plane.
function along(axis, x, z) {
  return axis === "ns" ? -z : x;
}

// A vertex this close to the plane, in meters, is on the plane.
export const ON_PLANE = 1e-9;

const sideOf = d => (d > ON_PLANE ? 1 : d < -ON_PLANE ? -1 : 0);
const pointKey = p => `${p[0].toFixed(6)},${p[1].toFixed(6)},${p[2].toFixed(6)}`;

// Returns segments as [u0, y0, u1, y1, x0, z0, x1, z1].
// u is distance along the profile, y is height. x and z place the segment in 3D.
//
// Each vertex is above (+), below (-) or on (0) the plane. For each triangle:
//  - Vertices on both sides: one segment between the two points where the
//    triangle meets the plane. A vertex on the plane is one of those points.
//  - Exactly two vertices on the plane: that edge lies in the plane.
//  - All three on the plane (a coplanar face): its edges lie in the plane.
//    An edge that two coplanar faces share is inside a flat patch and is left
//    out, so a flat patch gives only its outline.
//  - Only one vertex on the plane, and the others on one side: a point
//    contact, with no segment.
// An edge in the plane is given once, even when two triangles share it.
export function sectionSegments(positions, indices, axis, offset) {
  const out = [];
  const coord = axis === "ns" ? 0 : 2;
  const planeEdges = new Map();
  const vertex = i => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  const push = (p, q) => {
    if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < MIN_SEGMENT) return;
    out.push([along(axis, p[0], p[2]), p[1], along(axis, q[0], q[2]), q[1], p[0], p[2], q[0], q[2]]);
  };
  const addPlaneEdge = (p, q, coplanar) => {
    const kp = pointKey(p);
    const kq = pointKey(q);
    if (kp === kq) return;
    const key = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
    let edge = planeEdges.get(key);
    if (!edge) {
      edge = { p, q, coplanar: 0, other: 0 };
      planeEdges.set(key, edge);
    }
    if (coplanar) edge.coplanar += 1;
    else edge.other += 1;
  };
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const d0 = positions[indices[t] * 3 + coord] - offset;
    const d1 = positions[indices[t + 1] * 3 + coord] - offset;
    const d2 = positions[indices[t + 2] * 3 + coord] - offset;
    const s0 = sideOf(d0);
    const s1 = sideOf(d1);
    const s2 = sideOf(d2);
    // Most triangles are wholly on one side. Skip them before any allocation.
    if (s0 === s1 && s1 === s2 && s0 !== 0) continue;
    const s = [s0, s1, s2];
    const v = [vertex(indices[t]), vertex(indices[t + 1]), vertex(indices[t + 2])];
    const d = [d0, d1, d2];
    const zeros = s.filter(x => x === 0).length;
    if (zeros === 3) {
      addPlaneEdge(v[0], v[1], true);
      addPlaneEdge(v[1], v[2], true);
      addPlaneEdge(v[2], v[0], true);
      continue;
    }
    if (zeros === 2) {
      const on = [0, 1, 2].filter(i => s[i] === 0);
      addPlaneEdge(v[on[0]], v[on[1]], false);
      continue;
    }
    if (!(s.includes(1) && s.includes(-1))) continue;
    const pts = [];
    for (let i = 0; i < 3; i += 1) if (s[i] === 0) pts.push(v[i]);
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
      if (s[i] * s[j] !== -1) continue;
      const k = d[i] / (d[i] - d[j]);
      pts.push([0, 1, 2].map(c => v[i][c] + (v[j][c] - v[i][c]) * k));
    }
    if (pts.length === 2) push(pts[0], pts[1]);
  }
  for (const edge of planeEdges.values()) {
    if (edge.coplanar === 1 || (edge.coplanar === 0 && edge.other > 0)) push(edge.p, edge.q);
  }
  return out;
}

export function profileExtent(segments) {
  if (!segments.length) return null;
  const e = { uMin: Infinity, uMax: -Infinity, yMin: Infinity, yMax: -Infinity };
  for (const [u0, y0, u1, y1] of segments) {
    e.uMin = Math.min(e.uMin, u0, u1);
    e.uMax = Math.max(e.uMax, u0, u1);
    e.yMin = Math.min(e.yMin, y0, y1);
    e.yMax = Math.max(e.yMax, y0, y1);
  }
  return e;
}

// Scales a profile into a box with one scale for both axes, so the shape keeps
// its true proportions. Returns an SVG path with one move per segment.
export function profileLayout(segments, width, height, pad = 28) {
  const extent = profileExtent(segments);
  if (!extent) return null;
  const spanU = Math.max(extent.uMax - extent.uMin, 1);
  const spanY = Math.max(extent.yMax - extent.yMin, 1);
  const scale = Math.min((width - pad * 2) / spanU, (height - pad * 2) / spanY);
  const ox = pad + ((width - pad * 2) - spanU * scale) / 2;
  const oy = height - pad - ((height - pad * 2) - spanY * scale) / 2;
  const sx = u => ox + (u - extent.uMin) * scale;
  const sy = y => oy - (y - extent.yMin) * scale;
  const parts = [];
  for (const [u0, y0, u1, y1] of segments) {
    parts.push(`M${sx(u0).toFixed(1)} ${sy(y0).toFixed(1)}L${sx(u1).toFixed(1)} ${sy(y1).toFixed(1)}`);
  }
  return { path: parts.join(""), extent, scale, sx, sy };
}

// Nice tick step for an axis span in meters.
export function tickStep(span, targetTicks = 5) {
  if (!(span > 0)) return 1;
  const raw = span / targetTicks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) {
    if (raw <= m * pow) return m * pow;
  }
  return 10 * pow;
}
