// Day 24's lines: every stream as a ribbon on the ground, and the drops that run along them. A ribbon keeps its width on
// screen and takes the brighter color where two meet, so joints and crossings leave no beads.
import { GROUND_GLSL } from "./day24-ground.js";

const RIBBON = `
  uniform vec2 res; uniform float near;
  varying vec3 vAt; varying vec2 vSize; varying float vFar;   // along and across the ribbon; its length and half width in pixels
  // Bends the quad around the segment a-b. The line is moved a little toward the eye, so that the ground does not cut it.
  void ribbon(vec3 a, vec3 b, float width) {
    vec4 va = viewMatrix * vec4(a, 1.0), vb = viewMatrix * vec4(b, 1.0);
    if (va.z > -near && vb.z > -near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (va.z > -near) va = mix(vb, va, (vb.z + near) / (vb.z - va.z));
    if (vb.z > -near) vb = mix(va, vb, (va.z + near) / (va.z - vb.z));
    vec4 ca = projectionMatrix * vec4(va.xyz * 0.990, 1.0), cb = projectionMatrix * vec4(vb.xyz * 0.990, 1.0);
    vec2 pa = ca.xy / ca.w * res * 0.5, pb = cb.xy / cb.w * res * 0.5, d = pb - pa;
    float len = length(d), h = width * 0.5 + 1.0, end = position.x * 2.0 - 1.0;
    d = len > 1e-3 ? d / len : vec2(1.0, 0.0);
    vec4 c = position.x < 0.5 ? ca : cb;
    c.xy += (d * end + vec2(-d.y, d.x) * position.y) * h / (res * 0.5) * c.w;
    gl_Position = c;
    vAt = vec3(position.x * len + end * h, position.y * h, 1.0) * c.w;
    vSize = vec2(len, width * 0.5); vFar = c.w;
  }`;
const EDGE = `
  varying vec3 vAt; varying vec2 vSize; varying float vFar; uniform float fogDensity;
  float ribbon() {
    vec2 p = vAt.xy / vAt.z;
    float r = length(vec2(p.x - clamp(p.x, 0.0, vSize.x), p.y));
    return smoothstep(vSize.y + 0.6, vSize.y - 0.6, r) * exp(-vFar * vFar * fogDensity * fogDensity);
  }`;

const quad = (THREE) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const glow = (THREE, o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, ...o });

const TILE = 72, FAR = 190, SLACK = 0.3;   // km: tiles farther than FAR draw lines that stray up to SLACK from the full ones

// The points of a line that a simpler one keeps (Douglas-Peucker).
function simpler(xy, from, to, slack) {
  const keep = [from], stack = [[from, to]];
  while (stack.length) {
    const [a, b] = stack.pop(), ax = xy[2 * a], ay = xy[2 * a + 1], dx = xy[2 * b] - ax, dy = xy[2 * b + 1] - ay, L = dx * dx + dy * dy || 1e-9;
    let worst = slack, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.min(1, Math.max(0, ((xy[2 * i] - ax) * dx + (xy[2 * i + 1] - ay) * dy) / L)), d = Math.hypot(ax + dx * t - xy[2 * i], ay + dy * t - xy[2 * i + 1]);
      if (d > worst) { worst = d; at = i; }
    }
    if (at < 0) keep.push(b); else stack.push([at, b], [a, at]);   // the first half comes off the stack first
  }
  return keep;
}

// Line l has counts[l] points from starts[l] on, as x and y in km, with the km still to go to the end of the water.
// The table that comes back holds a color and a width for every line.
export function makeStreams(ctx, world, ground, { order, starts, counts, xy, left, lines }) {
  const { THREE } = ctx, W = 512, table = new Float32Array(W * Math.ceil(lines / W) * 4);
  const style = Object.assign(new THREE.DataTexture(table, W, table.length / W / 4, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
  const bins = new Map();   // the segments of each tile, in full and simpler, big rivers first
  const push = (a, b, l, level) => {
    const x = (xy[2 * a] + xy[2 * b]) / 2, y = (xy[2 * a + 1] + xy[2 * b + 1]) / 2, key = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = { x: (Math.floor(x / TILE) + 0.5) * TILE, z: -(Math.floor(y / TILE) + 0.5) * TILE, levels: [[], []] });
    bin.levels[level].push(a, b, l);
  };
  for (const l of order) {
    const from = starts[l], to = from + counts[l] - 1;
    for (let v = from; v < to; v++) push(v, v + 1, l, 0);
    const few = simpler(xy, from, to, SLACK);
    for (let i = 1; i < few.length; i++) push(few[i - 1], few[i], l, 1);
  }
  let n = 0, k = 0;
  for (const b of bins.values()) n += (b.levels[0].length + b.levels[1].length) / 3;
  const STRIDE = 9, data = new Float32Array(n * STRIDE), buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
  const { wideWater, lowWater, fineWater, wideBox, lowBox, fineBox } = ground.uniforms;
  const uniforms = { style: { value: style }, wideWater, lowWater, fineWater, wideBox, lowBox, fineBox,
    res: { value: new THREE.Vector2() }, near: { value: 0.3 }, ratio: { value: 1 }, time: { value: 0 }, flow: { value: 1 }, wet: { value: 0 },
    fogDensity: ground.uniforms.fogDensity };
  const material = glow(THREE, { uniforms, vertexShader: `
    ${RIBBON}
    attribute vec3 a, b, c;   // both ends; km still to go at each, and the line
    uniform sampler2D style, wideWater, lowWater, fineWater; uniform vec4 wideBox, lowBox, fineBox; uniform float ratio;
    varying vec3 vC; varying float vLeft, vKeep, vLong;
    vec2 uvIn(vec4 b) { vec2 p = (a.xz - b.xy) / (b.zw - b.xy); return vec2(p.x, 1.0 - p.y); }
    bool within(vec2 p) { return all(greaterThan(p, vec2(0.0))) && all(lessThan(p, vec2(1.0))); }
    void main() {
      int id = int(c.z + 0.5);
      vec4 s = texelFetch(style, ivec2(id % ${W}, id / ${W}), 0);
      float far = distance(cameraPosition, position.x < 0.5 ? a : b);
      float width = s.a * clamp(pow(430.0 / far, 0.55), 0.5, 5.0);
      width = min(width, 3.0 + 0.3 * width);
      vec2 p = uvIn(fineBox), q = uvIn(lowBox);
      float wet = within(p) ? textureLod(fineWater, p, 0.0).r : within(q) ? textureLod(lowWater, q, 0.0).r : textureLod(wideWater, uvIn(wideBox), 0.0).r;
      float under = smoothstep(0.5, 0.56, wet) * smoothstep(1400.0, 500.0, far);
      vC = s.rgb * min(width, 1.0) * mix(1.0, 0.5, under);
      vLeft = position.x < 0.5 ? c.x : c.y;
      vKeep = smoothstep(260.0, 90.0, far); vLong = smoothstep(7500.0, 3300.0, far);   // a pulse shorter than a few pixels would be a row of dots
      ribbon(a, b, max(width, 1.0) * ratio);
    }`, fragmentShader: `
    ${EDGE}
    varying vec3 vC; varying float vLeft, vKeep, vLong; uniform float time, flow, wet;
    // a pulse has a sharp front and a long tail, and it runs toward the end of the water
    float pulse(float km, float speed) { float x = fract(vLeft / km + time * speed / km); return exp(-x * 5.0) * smoothstep(0.0, 0.03, x); }
    void main() {
      float on = ribbon();
      if (on < 0.004) discard;
      float p = vLeft < 0.0 ? 0.0 : flow * (mix(0.2, pulse(46.0, 11.0), vLong) + 0.8 * vKeep * pulse(7.3, 3.4)) + wet;
      gl_FragColor = vec4(vC * (vLeft < 0.0 ? 1.0 : 0.62 + 1.5 * p) * on, 1.0);
    }` });
  const tiles = [...bins.values()].map((b) => ({ ...b, meshes: b.levels.map((list) => {
    const g = quad(THREE), first = k / STRIDE;
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < list.length; i += 3) {
      for (const v of [list[i], list[i + 1]]) {
        const x = xy[2 * v], z = -xy[2 * v + 1], y = ground.height(x, z) + 0.02;
        data[k++] = x; data[k++] = y; data[k++] = z;
        low = Math.min(low, y); high = Math.max(high, y);
      }
      data[k++] = left[list[i]]; data[k++] = left[list[i + 1]]; data[k++] = list[i + 2];
    }
    for (const [i, name] of ["a", "b", "c"].entries()) g.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 3, first * STRIDE + 3 * i));
    g.instanceCount = list.length / 3;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x, (low + high) / 2, b.z), TILE * 0.95);
    const mesh = new THREE.Mesh(g, material);
    mesh.renderOrder = 2; mesh.visible = g.instanceCount > 0; world.scene.add(mesh);
    return mesh;
  }) }));
  function look(camera) {
    const e = camera.position;
    for (const { x, z, meshes: [full, simple] } of tiles) {
      const near = Math.hypot(Math.max(0, Math.abs(e.x - x) - TILE / 2), e.y, Math.max(0, Math.abs(e.z - z) - TILE / 2)) < FAR;
      full.visible = near; simple.visible = !near;
    }
  }
  return { table, style, uniforms, look };
}

// Drops and their trails. Each is a chain of short ribbons; add() is called again for every frame.
export function makeDrops(ctx, world, ground, streams, room) {
  const { THREE } = ctx, g = quad(THREE), data = new Float32Array(room * 12), buffer = new THREE.InstancedInterleavedBuffer(data, 12);
  buffer.setUsage(THREE.DynamicDrawUsage);
  for (const [i, name] of ["a", "b", "c"].entries()) g.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
  g.instanceCount = 0;
  const { res, near, ratio, fogDensity } = streams.uniforms;
  const mesh = new THREE.Mesh(g, glow(THREE, { uniforms: { ...ground.shape, res, near, ratio, fogDensity }, vertexShader: `
    ${GROUND_GLSL} ${RIBBON}
    attribute vec4 a, b, c;   // x, z, height over the ground, strength; color and width
    uniform float ratio; varying vec3 vC;
    void main() {
      vec3 p = vec3(a.x, ground(a.xy) + a.z + 0.03, a.y), q = vec3(b.x, ground(b.xy) + b.z + 0.03, b.y);
      float far = distance(cameraPosition, p);
      vC = c.rgb * (position.x < 0.5 ? a.w : b.w);
      ribbon(p, q, max(1.2, c.a * clamp(pow(430.0 / far, 0.4), 0.7, 3.0)) * ratio);
    }`, fragmentShader: `
    ${EDGE}
    varying vec3 vC;
    void main() { float on = ribbon(); if (on < 0.004) discard; gl_FragColor = vec4(vC * on, 1.0); }` }));
  // where a canyon rim hides a drop, it still shows, but dim
  const hidden = new THREE.Mesh(g, mesh.material.clone());
  Object.assign(hidden.material, { uniforms: mesh.material.uniforms, depthFunc: THREE.GreaterDepth, fragmentShader: mesh.material.fragmentShader.replace("vC * on", "vC * on * 0.4") });
  for (const m of [mesh, hidden]) { m.frustumCulled = false; m.renderOrder = 3; world.scene.add(m); }
  let n = 0;
  return {
    clear() { n = 0; },
    add(ax, az, ay, as, bx, bz, by, bs, color, k, width) {
      if (n >= room) return;
      data.set([ax, az, ay, as, bx, bz, by, bs, color.r * k, color.g * k, color.b * k, width], n++ * 12);
    },
    send() {
      g.instanceCount = n; mesh.visible = hidden.visible = n > 0;
      buffer.clearUpdateRanges(); buffer.addUpdateRange(0, n * 12); buffer.needsUpdate = true;
    },
  };
}
