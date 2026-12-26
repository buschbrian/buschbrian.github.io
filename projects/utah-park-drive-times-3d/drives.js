// Lines and marks that stand on the land: five drives, a thin beam at each park, and the chosen town.
import * as THREE from "three";
import { lineFragment, lineVertex, markFragment, markVertex } from "./shaders.js";

const PIECE = .4; // km
const QUAD = new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3);

function strip(shared, own, from, to, sides) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", QUAD);
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("aFrom", new THREE.InstancedBufferAttribute(new Float32Array(from), 4));
  g.setAttribute("aTo", new THREE.InstancedBufferAttribute(new Float32Array(to), 4));
  g.setAttribute("aSide", new THREE.InstancedBufferAttribute(new Float32Array(sides ?? from.length), 4));
  g.instanceCount = from.length / 4;
  const uniforms = { ...shared, uWide: { value: 2 }, uShift: { value: 0 }, uLift: { value: .15 }, uHigh: { value: 1 }, uAlpha: { value: 1 }, uHead: { value: 2 }, uLight: { value: -1 }, uFadeUp: { value: 0 }, ...own };
  const make = (extra, order) => {
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...uniforms, ...extra }, vertexShader: lineVertex, fragmentShader: lineFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.frustumCulled = false;
    m.renderOrder = order;
    return m;
  };
  // The part behind the land, faint.
  const hidden = uAlpha => { const m = make({ uAlpha }, 4); m.material.depthFunc = THREE.GreaterDepth; return m; };
  return { uniforms, make, hidden, free() { g.dispose(); } };
}

export function beams(shared, spots, colors) {
  return spots.map(([x, z], k) => {
    const s = strip(shared, { uColor: { value: colors[k] }, uFadeUp: { value: 1 } }, [x, z, 0, 0], [x, z, 1, 1]);
    const dim = { value: .3 };
    return { ...s, dim, mesh: s.make({}, 5), behind: s.hidden(dim) };
  });
}

export function marks(shared, spots, colors) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(spots.flatMap(([x, z]) => [x, 0, z]), 3));
  g.setAttribute("aColor", new THREE.Float32BufferAttribute(colors.flatMap(c => [c.x, c.y, c.z]), 3));
  g.setAttribute("aStrong", new THREE.Float32BufferAttribute(spots.map(() => 1), 1));
  const own = { ...shared, uSizePx: { value: 14 }, uLift: { value: .2 } }, both = new THREE.Group();
  for (const [alpha, depthFunc] of [[1, THREE.LessEqualDepth], [.4, THREE.GreaterDepth]]) {
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...own, uAlpha: { value: alpha } }, vertexShader: markVertex, fragmentShader: markFragment, transparent: true, depthWrite: false, depthFunc }));
    m.frustumCulled = false;
    m.renderOrder = 6;
    both.add(m);
  }
  return Object.assign(both, { size: own.uSizePx, geometry: g });
}

// line: [x, z] pairs in the shader's km. Short even pieces follow the steps.
export function drive(shared, line, color, shift) {
  const long = [0];
  for (let i = 1; i < line.length; i++) long.push(long[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = long.at(-1) || 1, n = Math.max(2, Math.ceil(total / PIECE)), from = [], to = [], sides = [], spots = [];
  let j = 1;
  for (let i = 0; i <= n; i++) {
    const at = total * i / n;
    while (j < line.length - 1 && long[j] < at) j++;
    const t = (at - long[j - 1]) / (long[j] - long[j - 1] || 1), p = [0, 1].map(a => line[j - 1][a] + (line[j][a] - line[j - 1][a]) * t);
    spots.push(p);
  }
  // The sideways direction comes from the road over several km, so a lane runs smoothly past small bends.
  const side = spots.map((_, i) => {
    const a = spots[Math.max(0, i - 12)], b = spots[Math.min(n, i + 12)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(a[1] - b[1]) / d, (b[0] - a[0]) / d];
  });
  for (let i = 0; i < n; i++) {
    from.push(...spots[i], i / n, 0);
    to.push(...spots[i + 1], (i + 1) / n, 0);
    sides.push(...side[i], ...side[i + 1]);
  }
  const s = strip(shared, { uColor: { value: color }, uShift: { value: shift }, uHead: { value: 0 } }, from, to, sides);
  return { ...s, front: s.make({}, 5), behind: s.hidden({ value: .16 }) };
}
