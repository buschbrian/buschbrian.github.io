// Day 24's ground: Utah and the land around it at 300 m, on top of the explorer's 2 km West. The surface is drawn as
// square patches that get finer near the eye (after Filip Strugar's continuous distance-dependent level of detail).
const PATCH = 64, LEVELS = 4;
const RANGE = [110, 260, 900];   // km: a patch of level n is split when it is nearer than RANGE[n - 1]
const EDGE = 24;                 // km over which the fine ground turns into the West's own

// Height at x, z (km), from the fine grid inside its box and from the West elsewhere. Streams and drops use it too.
export const GROUND_GLSL = `
  uniform highp sampler2D fineH, westH; uniform vec4 fineAt, westAt;   // x and z of the first cell, cell size, rows
  float heightIn(highp sampler2D t, vec2 p) {
    ivec2 s = textureSize(t, 0);
    p = clamp(p, vec2(0.0), vec2(s - 1));
    ivec2 i = min(ivec2(p), s - 2);
    vec2 f = p - vec2(i);
    return mix(mix(texelFetch(t, i, 0).r, texelFetch(t, i + ivec2(1, 0), 0).r, f.x),
      mix(texelFetch(t, i + ivec2(0, 1), 0).r, texelFetch(t, i + ivec2(1, 1), 0).r, f.x), f.y);
  }
  float ground(vec2 xz) {
    vec2 p = (xz - fineAt.xy) / fineAt.z;
    if (p.x > 0.0 && p.y > 0.0 && p.x < float(textureSize(fineH, 0).x - 1) && p.y < fineAt.w - 1.0) return heightIn(fineH, p);
    return heightIn(westH, (xz - westAt.xy) / westAt.z);
  }`;

const VERTEX = `
  ${GROUND_GLSL}
  varying vec3 vW;
  #ifdef FINE
  attribute vec4 at;   // corner, size, distance at which the next level takes over
  uniform vec3 eye;
  #endif
  void main() {
    #ifdef FINE
    vec2 g = position.xy * ${PATCH}.0, xz = at.xy + position.xy * at.z;
    float k = smoothstep(0.72, 0.97, length(vec3(xz.x, 0.0, xz.y) - eye) / at.w);
    xz -= mod(g, 2.0) * k * at.z / ${PATCH}.0;   // slide onto the next level's grid before it takes over
    vec2 far = fineAt.xy + (vec2(textureSize(fineH, 0)) - 1.0) * fineAt.z;
    xz = min(xz, far);
    vW = vec3(xz.x, heightIn(fineH, (xz - fineAt.xy) / fineAt.z), xz.y);
    #else
    vW = position;
    #endif
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;

const FRAGMENT = `
  uniform sampler2D lightTex, lakeTex, tintTex, westN; uniform vec4 fineAt, westAt; uniform vec2 fineSize, westSize;
  uniform vec3 moon, fogColor, eyeAt; uniform float fogDensity;
  varying vec3 vW;
  void main() {
    vec2 uv = (vW.xz - fineAt.xy) / fineAt.z / fineSize, w = ((vW.xz - westAt.xy) / westAt.z + 0.5) / westSize;
    vec2 n = texture2D(westN, vec2(w.x, 1.0 - w.y)).rg * 2.0 - 1.0;
    vec2 in4 = min(uv, 1.0 - uv) * fineSize * fineAt.z;
    float inside = min(in4.x, in4.y), open = 0.0, shore = -600.0;
    vec4 basin = vec4(0.0);
    #ifdef FINE
    uv.y = 1.0 - uv.y;
    vec3 light = texture2D(lightTex, uv).rgb * 2.0 - 1.0;
    float fine = smoothstep(0.0, ${EDGE}.0, inside);
    n = mix(n, light.xy, fine); open = light.z * fine;
    shore = (texture2D(lakeTex, uv).r * 255.0 / 254.0 - 0.5) * 1200.0;   // meters from the shore, positive in the water
    basin = texture2D(tintTex, uv);
    #else
    if (inside > 2.0) discard;
    #endif
    vec3 nrm = vec3(n.x, sqrt(max(1.0 - dot(n, n), 0.0)), n.y);
    float lit = max(dot(nrm, moon), 0.0) / moon.y, high = smoothstep(3.0, 11.0, vW.y);
    vec3 col = mix(vec3(0.034, 0.040, 0.053), vec3(0.074, 0.081, 0.095), high) * (0.16 + 0.84 * pow(min(lit, 2.2), 1.25)) * (1.0 + 0.7 * open);
    vec3 toEye = eyeAt - vW; float d = length(toEye);
    // the basins show from far away; near the ground, the rock has its own color
    float wide = smoothstep(90.0, 480.0, d);
    vec3 rock = mix(mix(vec3(1.36, 0.94, 0.72), vec3(1.10, 1.02, 0.86), smoothstep(3.2, 5.2, vW.y)), vec3(0.78, 1.0, 0.88), smoothstep(5.4, 7.8, vW.y));
    rock = mix(rock, vec3(1.15, 1.24, 1.38), smoothstep(8.6, 10.4, vW.y));
    vec3 paint = 0.30 + basin.rgb * 1.4;
    col *= mix(vec3(0.55), mix(rock, paint, 0.12 + 0.76 * wide), basin.a);
    // contours every 100 m, stronger every 500 m, that come in near the ground
    float h = vW.y / 0.3, dh = max(fwidth(h), 1e-4), line = 1.0 - smoothstep(0.0, 1.3, abs(fract(h - 0.5) - 0.5) / dh), major = 1.0 - smoothstep(0.0, 1.3, abs(fract(h / 5.0 - 0.5) - 0.5) * 5.0 / dh);
    col += col * (0.35 * line + 0.5 * major) * smoothstep(0.45, 0.15, dh) * (1.0 - smoothstep(60.0, 200.0, d)) * smoothstep(0.0, 1.0, inside);
    if (vW.y < 0.0006) col = vec3(0.007, 0.013, 0.022);   // the sea
    float px = max(fwidth(shore), 1.0), water = smoothstep(-px, px, shore);
    if (shore > -590.0) {
      float graze = pow(1.0 - max(toEye.y / d, 0.0), 4.0);
      vec3 lake = vec3(0.004, 0.008, 0.013) + basin.rgb * (0.030 + 0.10 * graze) + fogColor * graze * 0.8;
      col = mix(col, lake, water) + basin.rgb * 0.34 * exp(-abs(shore) / max(70.0, px * 0.9));
    }
    float fog = 1.0 - exp(-d * d * fogDensity * fogDensity);
    gl_FragColor = vec4(mix(col, fogColor, fog), 1.0);
  }`;

export function makeGround(ctx, world, meta, { heights, light, lakes, basins }) {
  const { THREE, terrain, surf, HV } = ctx, { x0, y1, cols, rows, km, step } = meta.grid;
  const west = { x: terrain.te[0] / 1000 + terrain.res / 2000, z: -(terrain.te[3] / 1000 - terrain.res / 2000), step: ctx.grid.step, cols: ctx.grid.cols };
  west.rows = HV.length / west.cols;
  const fx = x0 + km / 2, fz = -y1 + km / 2;

  const H = new Float32Array(cols * rows);
  for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
    const y = heights[i] * step / 1000 * ctx.EX, edge = Math.min(r, c, rows - 1 - r, cols - 1 - c) * km / EDGE;
    if (edge >= 1) { H[i] = y; continue; }
    const base = surf(HV, fx + c * km, fz + r * km), k = edge * edge * (3 - 2 * edge);
    H[i] = base + (y - base) * k;
  }
  function height(x, z) {
    const u = (x - fx) / km, v = (z - fz) / km;
    if (u <= 0 || v <= 0 || u >= cols - 1 || v >= rows - 1) return surf(HV, x, z);
    const c = Math.floor(u), r = Math.floor(v), s = u - c, t = v - r, i = r * cols + c;
    return (H[i] * (1 - s) + H[i + 1] * s) * (1 - t) + (H[i + cols] * (1 - s) + H[i + cols + 1] * s) * t;
  }

  const floats = (data, w, h) => Object.assign(new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.FloatType), { needsUpdate: true });
  // each basin takes a little of the color of the place where its water ends; the alpha says what lies in Utah
  const bw = cols / 2, bh = rows / 2, paint = new Uint8Array(bw * bh * 4), rgb = meta.order.map((k) => new THREE.Color(meta.colors[k]).toArray().map((v) => Math.round(v * 255)));
  for (let r = 0; r < bh; r++) for (let c = 0; c < bw; c++) {
    const k = basins[r * bw + c], o = ((bh - 1 - r) * bw + c) * 4;
    paint.set([...rgb[k & 7], k < 8 ? 255 : 0], o);
  }
  const tint = new THREE.DataTexture(paint, bw, bh);
  tint.minFilter = tint.magFilter = THREE.LinearFilter; tint.needsUpdate = true;

  const shape = { fineH: { value: floats(H, cols, rows) }, westH: { value: floats(HV, west.cols, west.rows) },
    fineAt: { value: new THREE.Vector4(fx, fz, km, rows) }, westAt: { value: new THREE.Vector4(west.x, west.z, west.step, west.rows) } };
  const uniforms = { ...shape, lightTex: { value: light }, lakeTex: { value: lakes }, tintTex: { value: tint }, westN: { value: ctx.normTex },
    fineSize: { value: new THREE.Vector2(cols, rows) }, westSize: { value: new THREE.Vector2(west.cols, west.rows) },
    moon: { value: new THREE.Vector3(-0.58, 0.57, -0.58).normalize() }, eye: { value: new THREE.Vector3() }, eyeAt: { value: new THREE.Vector3() },
    fogColor: { value: world.scene.fog.color }, fogDensity: { value: world.scene.fog.density } };
  const material = (defines) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, defines });
  const outside = material({});
  world.scene.traverse((o) => { if (o.isMesh && o.material.map === ctx.reliefTex) o.material = outside; });

  const geo = new THREE.InstancedBufferGeometry(), dots = [], tris = [];
  for (let j = 0; j <= PATCH; j++) for (let i = 0; i <= PATCH; i++) dots.push(i / PATCH, j / PATCH, 0);
  for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) {
    const a = j * (PATCH + 1) + i, b = a + PATCH + 1;
    tris.push(a, b, a + 1, b, b + 1, a + 1);
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(dots, 3)); geo.setIndex(tris);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(4 * 1200), 4); at.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("at", at);
  const mesh = new THREE.Mesh(geo, material({ FINE: "" }));
  mesh.frustumCulled = false; world.scene.add(mesh);

  const cone = new THREE.Frustum(), m = new THREE.Matrix4(), box = new THREE.Box3();
  const xEnd = fx + (cols - 1) * km, zEnd = fz + (rows - 1) * km, root = PATCH * km * 2 ** (LEVELS - 1);
  function split(x, z, level, eye) {
    if (x >= xEnd || z >= zEnd) return;
    const size = PATCH * km * 2 ** level;
    box.min.set(x, 0, z); box.max.set(x + size, 13, z + size);
    if (!cone.intersectsBox(box)) return;
    const near = Math.hypot(Math.max(x - eye.x, 0, eye.x - x - size), eye.y, Math.max(z - eye.z, 0, eye.z - z - size));
    if (level && near < RANGE[level - 1]) {
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) split(x + i * size / 2, z + j * size / 2, level - 1, eye);
    } else if (geo.instanceCount < 1200) at.setXYZW(geo.instanceCount++, x, z, size, RANGE[level] ?? 1e6);
  }
  function look(camera) {   // before each frame, for the camera that draws it
    camera.updateMatrixWorld();
    cone.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    uniforms.eye.value.copy(camera.position); uniforms.eyeAt.value.copy(camera.position);
    geo.instanceCount = 0;
    for (let z = fz; z < zEnd; z += root) for (let x = fx; x < xEnd; x += root) split(x, z, LEVELS - 1, camera.position);
    at.needsUpdate = true;
  }
  return { height, look, shape, uniforms, grid: { fx, fz, km, cols, rows } };
}
