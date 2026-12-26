// Day 24's ground in three layers: the West from Canada to Baja California with its sea floor at 1.5 km, the lower Colorado
// at 300 m, and Utah at 300 m. A finer layer lies on top of a coarser one and turns into it at its edge. Each is drawn as
// square patches that get finer near the eye (after Filip Strugar's continuous distance-dependent level of detail).
const PATCH = 64, LEVELS = 4, ROOM = 900;
const RANGE = [370, 870, 3000];   // cells: a patch of level n is split when it is nearer than RANGE[n - 1]
const EDGE = 24;                  // km over which a layer turns into the one below it

// Height at x, z (km), from the finest layer there. The sea counts as 0. Streams and drops use it too.
export const GROUND_GLSL = `
  uniform highp sampler2D wideH, lowH, fineH; uniform vec4 wideAt, lowAt, fineAt;   // x and z of the first cell, cell size, rows
  float heightIn(highp sampler2D t, vec2 p) {
    ivec2 s = textureSize(t, 0);
    p = clamp(p, vec2(0.0), vec2(s - 1));
    ivec2 i = min(ivec2(p), s - 2);
    vec2 f = p - vec2(i);
    return mix(mix(texelFetch(t, i, 0).r, texelFetch(t, i + ivec2(1, 0), 0).r, f.x),
      mix(texelFetch(t, i + ivec2(0, 1), 0).r, texelFetch(t, i + ivec2(1, 1), 0).r, f.x), f.y);
  }
  bool within(highp sampler2D t, vec2 p) { vec2 s = vec2(textureSize(t, 0) - 1); return p.x > 0.0 && p.y > 0.0 && p.x < s.x && p.y < s.y; }
  float ground(vec2 xz) {
    vec2 p = (xz - fineAt.xy) / fineAt.z, q = (xz - lowAt.xy) / lowAt.z;
    if (within(fineH, p)) return heightIn(fineH, p);
    if (within(lowH, q)) return heightIn(lowH, q);
    return max(heightIn(wideH, (xz - wideAt.xy) / wideAt.z), 0.0);
  }`;

const VERTEX = `
  uniform highp sampler2D own; uniform vec4 ownAt; uniform vec3 eye;
  attribute vec4 at;   // corner, size, distance at which the next level takes over
  varying vec3 vW;
  ${GROUND_GLSL.slice(GROUND_GLSL.indexOf("  float heightIn"), GROUND_GLSL.indexOf("  bool within"))}
  void main() {
    vec2 g = position.xy * ${PATCH}.0, xz = at.xy + position.xy * at.z;
    float k = smoothstep(0.72, 0.97, length(vec3(xz.x, 0.0, xz.y) - eye) / at.w);
    xz -= mod(g, 2.0) * k * at.z / ${PATCH}.0;   // slide onto the next level's grid before it takes over
    xz = min(xz, ownAt.xy + (vec2(textureSize(own, 0)) - 1.0) * ownAt.z);
    vW = vec3(xz.x, heightIn(own, (xz - ownAt.xy) / ownAt.z), xz.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;

const FRAGMENT = `
  uniform sampler2D wideLight, lowLight, fineLight, wideWater, lowWater, fineWater, tintTex;
  uniform vec4 wideBox, lowBox, fineBox;   // west, north, east and south edges
  uniform vec3 moon, fogColor, eyeAt, gulf, pacific; uniform vec4 mouths[2]; uniform float fogDensity, time;
  varying vec3 vW;
  vec2 uvIn(vec4 b) { vec2 p = (vW.xz - b.xy) / (b.zw - b.xy); return vec2(p.x, 1.0 - p.y); }
  float inner(vec4 b) { vec2 d = min(vW.xz - b.xy, b.zw - vW.xz); return min(d.x, d.y); }
  float rim(float to, float reach, float px) { return exp(-abs(to) / clamp(px * 0.9, 70.0, reach * 0.24)) * smoothstep(reach, reach * 0.6, abs(to)); }
  void main() {
    float inFine = inner(fineBox), inLow = inner(lowBox), kFine = 0.0, kLow = 0.0;   // k: how far this layer has taken over from the one below it
    #if LAYER < 2
    if (inFine > 2.0) discard;
    #endif
    #if LAYER < 1
    if (inLow > 2.0) discard;
    #endif
    // the slope and openness of the ground, and the distance to a shore in meters, positive in the water
    vec3 light = texture2D(wideLight, uvIn(wideBox)).rgb, wide = texture2D(wideWater, uvIn(wideBox)).rgb;
    float px = max(fwidth(vW.x) + fwidth(vW.z), 0.001) * 500.0;   // m on the ground under a pixel
    px = min(px, 2900.0);   // less than the 3,000 m where the distance to a shore stops
    float shore = (wide.r * 255.0 / 254.0 - 0.5) * 6000.0, near = 0.0, sea = smoothstep(0.35, 0.65, min(wide.g, wide.b));
    #if LAYER > 0
    kLow = smoothstep(0.0, ${EDGE}.0, inLow);
    light = mix(light, texture2D(lowLight, uvIn(lowBox)).rgb, kLow);
    near = (texture2D(lowWater, uvIn(lowBox)).r * 255.0 / 254.0 - 0.5) * 1200.0;
    #endif
    #if LAYER > 1
    kFine = smoothstep(0.0, ${EDGE}.0, inFine);
    light = mix(light, texture2D(fineLight, uvIn(fineBox)).rgb, kFine);
    near = mix(near, (texture2D(fineWater, uvIn(fineBox)).r * 255.0 / 254.0 - 0.5) * 1200.0, min(kFine / max(kLow, 0.001), 1.0));
    vec4 utah = texture2D(tintTex, uvIn(fineBox));
    #else
    vec4 utah = vec4(0.0);
    #endif
    // the fine shores do not say how far the land goes on, so they are for near views
    float close = max(kFine, kLow) * smoothstep(500.0, 260.0, px);
    light = light * 2.0 - 1.0;
    vec2 basin = vec2(wide.g * (1.0 - wide.b), wide.b * (1.0 - wide.g));
    float drains = min(basin.x + basin.y, 1.0), open = light.z;
    vec3 tint = (gulf * basin.x + pacific * basin.y) / max(drains, 0.01);
    tint = mix(tint, utah.rgb, utah.a);

    vec3 nrm = vec3(light.x, sqrt(max(1.0 - dot(light.xy, light.xy), 0.0)), light.y);
    float lit = max(dot(nrm, moon), 0.0) / moon.y, high = smoothstep(3.0, 11.0, vW.y);
    vec3 col = mix(vec3(0.034, 0.040, 0.053), vec3(0.074, 0.081, 0.095), high) * (0.16 + 0.84 * pow(min(lit, 2.2), 1.25)) * (1.0 + 0.7 * open);
    vec3 toEye = eyeAt - vW; float d = length(toEye);
    // the basins show from far away; near the ground, the rock has its own color
    float away = smoothstep(90.0, 480.0, d);
    vec3 rock = mix(mix(vec3(1.36, 0.94, 0.72), vec3(1.10, 1.02, 0.86), smoothstep(3.2, 5.2, vW.y)), vec3(0.78, 1.0, 0.88), smoothstep(5.4, 7.8, vW.y));
    rock = mix(rock, vec3(1.15, 1.24, 1.38), smoothstep(8.6, 10.4, vW.y));
    vec3 inState = mix(rock, 0.30 + tint * 1.4, 0.12 + 0.76 * away), around = mix(rock * 0.96, 0.24 + tint * 0.86, 0.10 + 0.72 * away);
    col *= mix(mix(vec3(0.46), around, drains), inState, utah.a);
    // contours every 100 m, stronger every 500 m, that come in near the ground
    float h = vW.y / 0.3, dh = max(fwidth(h), 1e-4), line = 1.0 - smoothstep(0.0, 1.3, abs(fract(h - 0.5) - 0.5) / dh), major = 1.0 - smoothstep(0.0, 1.3, abs(fract(h / 5.0 - 0.5) - 0.5) * 5.0 / dh);
    #if LAYER > 0
    col += col * (0.35 * line + 0.5 * major) * smoothstep(0.45, 0.15, dh) * (1.0 - smoothstep(60.0, 200.0, d)) * max(kFine, kLow);
    #endif

    float graze = pow(1.0 - max(toEye.y / d, 0.0), 4.0);
    // a lake: dark with a lit shore near the eye, a bright shape from far away
    float water = mix(smoothstep(-px, px, shore), smoothstep(-px, px, near), close) * (1.0 - sea);
    float edge = mix(rim(shore, 3000.0, px), rim(near, 600.0, px), close);
    vec3 glow = mix(mix(vec3(0.42, 0.50, 0.58), tint, drains), utah.rgb, kFine);
    vec3 lake = vec3(0.004, 0.008, 0.013) + glow * (0.030 + 0.10 * graze + 0.55 * away) + fogColor * graze * 0.8;
    col = mix(col, lake, water) + glow * 0.34 * edge * (1.0 - sea);
    #if LAYER == 0
    float depth = max(-vW.y, 0.0) / 0.003, m = depth / 500.0, dm = max(fwidth(m), 1e-4);
    if (sea > 0.0) {
      // the sea floor through the water: the shelves are light, the deep is dark, with a line every 500 m of depth
      vec3 bed = mix(vec3(0.042, 0.125, 0.155), vec3(0.010, 0.036, 0.088), 1.0 - exp(-depth / 1500.0)) * (0.10 + 0.90 * pow(min(lit, 2.0), 2.4)) * (1.0 + 1.1 * open);
      bed += vec3(0.010, 0.028, 0.040) * (1.0 - smoothstep(0.0, 1.2, abs(fract(m - 0.5) - 0.5) / dm)) * smoothstep(0.5, 0.2, dm);
      bed += fogColor * graze * 0.5;
      // where the rivers come in, their light goes out over the water in rings
      for (int i = 0; i < 2; i++) {
        float r = distance(vW.xz, mouths[i].xy), ring = fract(r / 26.0 - time * 0.16);
        bed += (i == 0 ? gulf : pacific) * mouths[i].z * (0.34 * exp(-r / 34.0) + 0.30 * exp(-r / 85.0) * exp(-ring * 6.0) * smoothstep(0.0, 0.08, ring));
      }
      col = mix(col, bed, sea);
    }
    col += vec3(0.10, 0.20, 0.25) * exp(-abs(shore) / clamp(px * 1.2, 350.0, 900.0)) * smoothstep(0.02, 0.5, min(wide.g, wide.b));
    #endif
    float fog = 1.0 - exp(-d * d * fogDensity * fogDensity);
    vec2 west = smoothstep(vec2(0.0), vec2(420.0, 160.0), vW.xz - wideBox.xy), east = smoothstep(vec2(0.0), vec2(420.0, 330.0), wideBox.zw - vW.xz);   // the map ends softly
    gl_FragColor = vec4(mix(fogColor, col, (1.0 - fog) * west.x * west.y * east.x * east.y), 1.0);
  }`;

const NAMES = ["wide", "low", "fine"];

// heights, light and water hold one entry for each layer, in the order of NAMES.
export function makeGround(ctx, world, meta, { heights, light, water, basins, mouths }) {
  const { THREE } = ctx, floats = (data, w, h) => Object.assign(new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.FloatType), { needsUpdate: true });
  const layers = [meta.wide, meta.low, { low: 0, ...meta.grid }].map((b, i) => {
    const { cols, rows, km } = b, H = Float32Array.from(heights[i], (v) => (v * b.step + b.low) / 1000 * ctx.EX);
    return { H, cols, rows, km, fx: b.x0 + km / 2, fz: -b.y1 + km / 2, box: new THREE.Vector4(b.x0, -b.y1, b.x0 + cols * km, rows * km - b.y1) };
  });
  // the height in the finest of the first n layers
  function sample(x, z, n) {
    for (let k = n - 1; k >= 0; k--) {
      const { H, cols, rows, km, fx, fz } = layers[k], u = (x - fx) / km, v = (z - fz) / km;
      if (k && (u <= 0 || v <= 0 || u >= cols - 1 || v >= rows - 1)) continue;
      const c = Math.min(cols - 2, Math.max(0, Math.floor(u))), r = Math.min(rows - 2, Math.max(0, Math.floor(v))), s = Math.min(1, Math.max(0, u - c)), t = Math.min(1, Math.max(0, v - r)), i = r * cols + c;
      const y = (H[i] * (1 - s) + H[i + 1] * s) * (1 - t) + (H[i + cols] * (1 - s) + H[i + cols + 1] * s) * t;
      return k ? y : Math.max(0, y);
    }
  }
  for (const n of [1, 2]) {
    const { H, cols, rows, km, fx, fz } = layers[n], wide = Math.ceil(EDGE / km);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const edge = Math.min(r, c, rows - 1 - r, cols - 1 - c);
      if (edge >= wide) { c = cols - 1 - wide; continue; }   // to the other edge of the row
      const e = edge / wide, base = sample(fx + c * km, fz + r * km, n), i = r * cols + c;
      H[i] = base + (H[i] - base) * e * e * (3 - 2 * e);
    }
  }
  const height = (x, z) => sample(x, z, 3);

  // each basin takes a little of the color of the place where its water ends; the alpha says what lies in Utah
  const { cols, rows, km, fx, fz } = layers[2], bw = cols / 2, bh = rows / 2, paint = new Uint8Array(bw * bh * 4);
  const color = (k) => new THREE.Color(meta.colors[k]), rgb = meta.order.map((k) => color(k).toArray().map((v) => Math.round(v * 255)));
  for (let r = 0; r < bh; r++) for (let c = 0; c < bw; c++) {
    const k = basins[r * bw + c];
    paint.set([...rgb[k & 7], k < 8 ? 255 : 0], ((bh - 1 - r) * bw + c) * 4);
  }
  const tint = new THREE.DataTexture(paint, bw, bh);
  tint.minFilter = tint.magFilter = THREE.LinearFilter; tint.needsUpdate = true;

  const shape = {}, uniforms = { tintTex: { value: tint }, gulf: { value: color("gulf") }, pacific: { value: color("pacific") }, mouths: { value: mouths }, time: { value: 0 },
    moon: { value: new THREE.Vector3(-0.58, 0.57, -0.58).normalize() }, eye: { value: new THREE.Vector3() }, eyeAt: { value: new THREE.Vector3() },
    fogColor: { value: world.scene.fog.color }, fogDensity: { value: world.scene.fog.density } };
  layers.forEach((l, i) => {
    shape[`${NAMES[i]}H`] = { value: floats(l.H, l.cols, l.rows) }; shape[`${NAMES[i]}At`] = { value: new THREE.Vector4(l.fx, l.fz, l.km, l.rows) };
    uniforms[`${NAMES[i]}Light`] = { value: light[i] }; uniforms[`${NAMES[i]}Water`] = { value: water[i] }; uniforms[`${NAMES[i]}Box`] = { value: l.box };
  });
  for (const o of world.scene.children) {
    if (o.material?.map === ctx.reliefTex) o.visible = false;           // the explorer's own West
    if (o.geometry?.type === "PlaneGeometry") o.position.y = -20;   // the plane around it, now below the sea floor
  }

  const dots = [], tris = [];
  for (let j = 0; j <= PATCH; j++) for (let i = 0; i <= PATCH; i++) dots.push(i / PATCH, j / PATCH, 0);
  for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) {
    const a = j * (PATCH + 1) + i, b = a + PATCH + 1;
    tris.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const position = new THREE.Float32BufferAttribute(dots, 3);
  layers.forEach((l, i) => {
    const geo = l.geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", position); geo.setIndex(tris);
    l.at = new THREE.InstancedBufferAttribute(new Float32Array(4 * ROOM), 4); l.at.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("at", l.at);
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { LAYER: i },
      polygonOffset: i < 2, polygonOffsetFactor: 2 * (2 - i), polygonOffsetUnits: 4 * (2 - i),   // where two layers overlap, the finer one shows
      uniforms: { ...uniforms, own: shape[`${NAMES[i]}H`], ownAt: shape[`${NAMES[i]}At`] } }));
    mesh.frustumCulled = false; mesh.renderOrder = -i; world.scene.add(mesh);
  });

  const cone = new THREE.Frustum(), m = new THREE.Matrix4(), box = new THREE.Box3();
  function split(l, x, z, level, eye) {
    const size = PATCH * l.km * 2 ** level, { box: b } = l;
    if (x >= b.z - l.km || z >= b.w - l.km) return;
    box.min.set(x, l === layers[0] ? -18 : -0.3, z); box.max.set(x + size, 13.5, z + size);
    if (!cone.intersectsBox(box)) return;
    const range = (n) => RANGE[n] * l.km, near = Math.hypot(Math.max(x - eye.x, 0, eye.x - x - size), eye.y, Math.max(z - eye.z, 0, eye.z - z - size));
    if (level && near < range(level - 1)) {
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) split(l, x + i * size / 2, z + j * size / 2, level - 1, eye);
    } else if (l.geo.instanceCount < ROOM) l.at.setXYZW(l.geo.instanceCount++, x, z, size, level < LEVELS - 1 ? range(level) : 1e6);
  }
  function look(camera) {   // before each frame, for the camera that draws it
    camera.updateMatrixWorld();
    cone.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    uniforms.eye.value.copy(camera.position); uniforms.eyeAt.value.copy(camera.position);
    for (const l of layers) {
      const root = PATCH * l.km * 2 ** (LEVELS - 1);
      l.geo.instanceCount = 0;
      for (let z = l.fz; z < l.box.w; z += root) for (let x = l.fx; x < l.box.z; x += root) split(l, x, z, LEVELS - 1, camera.position);
      l.at.needsUpdate = true;
    }
  }
  return { height, look, shape, uniforms, layers, grid: { fx, fz, km, cols, rows } };
}
