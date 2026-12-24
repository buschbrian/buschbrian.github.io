// Day 5 (Sight): the Canyon Overlook Trail at its own scale, true vertical, with a viewshed worked out on the GPU.
// The eye can be dragged along the trail (or anywhere), and the whole walk can be replayed, gathering what came
// into sight and marking the ground only the rim shows.
//
// The viewshed is a radial sweep on the 10 m 3DEP DEM. Pass A samples the terrain along 8192 rays from the eye
// every 10 m and stores each sample's elevation angle (as a tangent, earth curvature and refraction as GDAL's
// -cc 0.85714). Pass B turns each ray into a running maximum, the horizon so far, by log-step doubling (11 passes).
// Pass C decides each DEM cell: in sight if its own angle clears the horizon of everything nearer on its ray
// (interpolated between the two rays either side). Reductions sum the cells for the areas.
// Units: kilometres in the scene, metres in the shaders. x = east, z = south, y = up.

const RAYS = 8192, STEP = 10, MAX_R = 12000;
const GOLD = '#efb12d', PALE = '#f4d98f', RED = '#d0435a';

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day05.json", "assets/explore/day05-dem.bin", "assets/explore/day05-inset-h.bin"];

export default async function build(ctx) {
  const { THREE, json, $, renderer } = ctx;
  const meta = await json(XB + 'assets/explore/day05.json');
  const g = meta.grid, cols = g.cols, rows = g.rows, cell = g.cell;
  const q16 = new Uint16Array(await ctx.buffer("assets/explore/day05-dem.bin"));
  const dem = new Float32Array(cols * rows);
  for (let i = 0; i < dem.length; i++) dem[i] = g.zmin + q16[i] * g.zq;
  // display-only textures baked in prep: normals + curvature, sunlight + sky view, for the 10 m surround and the
  // 1 m lidar inset; and the inset's own mesh heights (already feathered into the surround's vertex surface)
  const SH = meta.shade, IN = SH.inset;
  const tex = async (path) => {
    const t = await ctx.picture(path);
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const [normTex, shadeTex, inNormTex, inShadeTex, inH] = await Promise.all([
    tex('assets/explore/day05-norm.jpg'), tex('assets/explore/day05-shade.webp'),
    tex('assets/explore/day05-inset-norm.jpg'), tex('assets/explore/day05-inset-shade.png'),
    ctx.buffer('assets/explore/day05-inset-h.bin').then((b) => new Float32Array(b))]);

  // metres from the grid's south-west corner -> DEM pixel coords (col, row from the north), and heights
  const toPx = (x, y) => [x / cell, rows - y / cell];
  function zAt(x, y) {   // bilinear, as the shader samples it
    const c = x / cell, r = rows - y / cell;
    const cx = Math.min(cols - 2, Math.max(0, Math.floor(c - 0.5))), cy = Math.min(rows - 2, Math.max(0, Math.floor(r - 0.5)));
    const fx = Math.min(1, Math.max(0, c - 0.5 - cx)), fy = Math.min(1, Math.max(0, r - 0.5 - cy));
    const a = dem[cy * cols + cx], b = dem[cy * cols + cx + 1], d = dem[(cy + 1) * cols + cx], e = dem[(cy + 1) * cols + cx + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
  const V3 = (x, y, z) => new THREE.Vector3(x / 1000, z / 1000, -y / 1000);

  // ---------------- GPU viewshed ----------------
  const demTex = new THREE.DataTexture(dem, cols, rows, THREE.RedFormat, THREE.FloatType);
  demTex.minFilter = demTex.magFilter = THREE.NearestFilter; demTex.needsUpdate = true;
  // 2 m lidar inset heightfield uploaded to GPU so passA resolves the sharp sandstone rim lip (restoring the last-15 m red reveal)
  const insetDemTex = new THREE.DataTexture(inH, IN.nx, IN.ny, THREE.RedFormat, THREE.FloatType);
  insetDemTex.minFilter = insetDemTex.magFilter = THREE.NearestFilter; insetDemTex.needsUpdate = true;
  const rtOpt = (fmt = THREE.RedFormat) => ({ type: THREE.FloatType, format: fmt, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const maxSteps = MAX_R / STEP;
  const polar = [new THREE.WebGLRenderTarget(RAYS, maxSteps, rtOpt()), new THREE.WebGLRenderTarget(RAYS, maxSteps, rtOpt())];
  // R8 holds 0/1 exactly, so every pass that texelFetches level 0 reads what an R32F target held; the mips are
  // for the terrain's display only (no 10 m blocks up close, no sparkle far off)
  const visRT = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
  const first = [new THREE.WebGLRenderTarget(cols, rows, rtOpt()), new THREE.WebGLRenderTarget(cols, rows, rtOpt())];
  const red = [];   // reduction chain 2500 -> 500 -> 100 -> 20 -> 4 -> 1
  for (let n = cols; n > 1;) { const f = n % 5 === 0 ? 5 : 4; n = Math.ceil(n / f); red.push({ f, rt: new THREE.WebGLRenderTarget(n, n, rtOpt(THREE.RGBAFormat)) }); }
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; quadScene.add(quad);
  const VS = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const HEAD = 'precision highp float; precision highp sampler2D; precision highp int;\n';
  const ZAT = `
    uniform sampler2D dem, insetDem; uniform ivec2 size, insetSize; uniform vec4 insetBox; uniform float insetStep;
    float zAt(vec2 p) {
      vec2 q = p - 0.5; ivec2 i = clamp(ivec2(floor(q)), ivec2(0), size - 2); vec2 f = clamp(q - vec2(i), 0.0, 1.0);
      float a = texelFetch(dem, i, 0).r, b = texelFetch(dem, i + ivec2(1, 0), 0).r;
      float c = texelFetch(dem, i + ivec2(0, 1), 0).r, d = texelFetch(dem, i + ivec2(1, 1), 0).r;
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float zHybrid(vec2 p, float cellM) {
      float xm = p.x * cellM, ym = (float(size.y) - p.y) * cellM;
      float res = zAt(p);
      if (xm > insetBox.x + 2.0 && xm < insetBox.z - 2.0 && ym > insetBox.y + 2.0 && ym < insetBox.w - 2.0) {
        vec2 q = vec2((xm - insetBox.x) / insetStep, (insetBox.w - ym) / insetStep);
        ivec2 i = clamp(ivec2(floor(q)), ivec2(0), insetSize - 2); vec2 f = clamp(q - vec2(i), 0.0, 1.0);
        float a = texelFetch(insetDem, i, 0).r, b = texelFetch(insetDem, i + ivec2(1, 0), 0).r;
        float c = texelFetch(insetDem, i + ivec2(0, 1), 0).r, d = texelFetch(insetDem, i + ivec2(1, 1), 0).r;
        res = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      return res;
    }`;
  const common = () => ({ dem: { value: demTex }, insetDem: { value: insetDemTex },
    size: { value: new THREE.Vector2(cols, rows) }, insetSize: { value: new THREE.Vector2(IN.nx, IN.ny) },
    insetBox: { value: new THREE.Vector4(IN.xa, IN.yb, IN.xb, IN.yt) }, insetStep: { value: IN.step },
    obs: { value: new THREE.Vector2() },
    eye: { value: 0 }, cell: { value: cell }, stepM: { value: STEP }, nRays: { value: RAYS }, nSteps: { value: 800 },
    cc: { value: meta.viewshed.cc }, rE: { value: meta.viewshed.r_earth }, radius: { value: 8000 }, margin: { value: 0.5 } });
  const mk = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: HEAD + fs, uniforms, depthTest: false, depthWrite: false });
  const U = common();
  const passA = mk(`${ZAT}
    uniform vec2 obs; uniform float eye, cell, stepM, cc, rE; uniform int nRays;
    void main() {
      int i = int(gl_FragCoord.x), j = int(gl_FragCoord.y);
      float th = (float(i) + 0.5) / float(nRays) * 6.28318530718;
      vec2 dir = vec2(cos(th), -sin(th));
      float d = float(j + 1) * stepM;
      float v = -1e9;
      if (j < 60) {
        // Fine 2 m lidar sub-samples within each 10 m step near the observer capture the sharp overlook cliff lip
        for (int sub = 0; sub < 5; sub++) {
          float ds = d - float(sub) * 2.0;
          if (ds < 2.0) continue;
          vec2 p = obs + dir * ds / cell;
          if (p.x >= 0.5 && p.y >= 0.5 && p.x <= float(size.x) - 0.5 && p.y <= float(size.y) - 0.5) {
            v = max(v, (zHybrid(p, cell) - cc * ds * ds / (2.0 * rE) - eye) / ds);
          }
        }
      } else {
        vec2 p = obs + dir * d / cell;
        if (p.x >= 0.5 && p.y >= 0.5 && p.x <= float(size.x) - 0.5 && p.y <= float(size.y) - 0.5)
          v = (zAt(p) - cc * d * d / (2.0 * rE) - eye) / d;
      }
      gl_FragColor = vec4(v, 0.0, 0.0, 1.0);
    }`, U);
  const passB = mk(`
    uniform sampler2D src; uniform int k;
    void main() {   // radix 4: after the pass with stride k each sample holds the max of the 4k nearest it, itself included
      ivec2 t = ivec2(gl_FragCoord.xy);
      float a = texelFetch(src, t, 0).r;
      for (int m = 1; m < 4; m++) if (t.y >= m * k) a = max(a, texelFetch(src, t - ivec2(0, m * k), 0).r);
      gl_FragColor = vec4(a, 0.0, 0.0, 1.0);
    }`, { src: { value: null }, k: { value: 1 } });
  const passC = mk(`
    uniform sampler2D dem, horizon; uniform ivec2 size; uniform vec2 obs; uniform float eye, cell, stepM, cc, rE, radius, margin;
    uniform int nRays, nSteps;
    void main() {
      ivec2 t = ivec2(gl_FragCoord.xy);
      vec2 dv = (vec2(t) + 0.5 - obs) * cell; dv.y = -dv.y;
      float d = length(dv), vis = 0.0;
      if (d <= radius) {
        int k = int(floor(d / stepM - margin)) - 1;
        if (k < 0) vis = 1.0;
        else {
          k = min(k, nSteps - 1);
          float th = atan(dv.y, dv.x); if (th < 0.0) th += 6.28318530718;
          float fi = th / 6.28318530718 * float(nRays) - 0.5, fr = fract(fi);
          int ia = (int(floor(fi)) + nRays) % nRays, ib = (ia + 1) % nRays;
          float h = mix(texelFetch(horizon, ivec2(ia, k), 0).r, texelFetch(horizon, ivec2(ib, k), 0).r, fr);
          float z = texelFetch(dem, t, 0).r;
          vis = (z - cc * d * d / (2.0 * rE) - eye) / d >= h ? 1.0 : 0.0;
        }
      }
      gl_FragColor = vec4(vis, 0.0, 0.0, 1.0);
    }`, Object.assign(U, { horizon: { value: null } }));
  const passW = mk(`
    uniform sampler2D prev, vis; uniform float s;
    void main() {
      ivec2 t = ivec2(gl_FragCoord.xy);
      float f = texelFetch(prev, t, 0).r;
      if (texelFetch(vis, t, 0).r > 0.5) f = min(f, s);
      gl_FragColor = vec4(f, 0.0, 0.0, 1.0);
    }`, { prev: { value: null }, vis: { value: null }, s: { value: 0 } });
  const passClear = mk('uniform float v; void main(){ gl_FragColor = vec4(v, 0.0, 0.0, 1.0); }', { v: { value: 1e6 } });
  // first reduction reads either the live mask (r) or the walk's first-seen distance (r: ever seen, g: only at the rim)
  const passR0 = mk(`
    uniform sampler2D src; uniform ivec2 srcSize; uniform int f, mode; uniform float rimS;
    void main() {
      ivec2 o = ivec2(gl_FragCoord.xy) * f; vec4 s = vec4(0.0);
      for (int y = 0; y < 5; y++) for (int x = 0; x < 5; x++) {
        if (x >= f || y >= f) continue;
        ivec2 t = o + ivec2(x, y); if (t.x >= srcSize.x || t.y >= srcSize.y) continue;
        float v = texelFetch(src, t, 0).r;
        if (mode == 0) s.r += v;
        else { s.r += v < 1e5 ? 1.0 : 0.0; s.g += (v < 1e5 && v >= rimS) ? 1.0 : 0.0; }
      }
      gl_FragColor = s;
    }`, { src: { value: null }, srcSize: { value: new THREE.Vector2() }, f: { value: 5 }, mode: { value: 0 }, rimS: { value: 0 } });
  const passR = mk(`
    uniform sampler2D src; uniform ivec2 srcSize; uniform int f;
    void main() {
      ivec2 o = ivec2(gl_FragCoord.xy) * f; vec4 s = vec4(0.0);
      for (int y = 0; y < 5; y++) for (int x = 0; x < 5; x++) {
        if (x >= f || y >= f) continue;
        ivec2 t = o + ivec2(x, y); if (t.x < srcSize.x && t.y < srcSize.y) s += texelFetch(src, t, 0);
      }
      gl_FragColor = s;
    }`, { src: { value: null }, srcSize: { value: new THREE.Vector2() }, f: { value: 5 } });
  function run(mat, target, w, h) {
    quad.material = mat;
    const prev = renderer.getRenderTarget();
    target.viewport.set(0, 0, w ?? target.width, h ?? target.height); target.scissorTest = false;
    renderer.setRenderTarget(target); renderer.render(quadScene, quadCam);
    renderer.setRenderTarget(prev);
  }
  const px = new Float32Array(4);
  // the sums are read back asynchronously: a synchronous float read stalls ~90 ms on this machine's ANGLE/D3D11
  // Every computation belongs to a run: a new eye, reach or height starts one, and so does each walk. A readback
  // publishes only if its run is still current; within a run, only the latest single-eye readback does.
  let runId = 0, seq = 0, lastLive = 0;
  function reduceAsync(src, mode, rimS, done) {
    reduceGPU(src, mode, rimS);
    const run = runId, id = ++seq, out = new Float32Array(4);
    if (mode === 0) lastLive = id;
    renderer.readRenderTargetPixelsAsync(red.at(-1).rt, 0, 0, 1, 1, out)
      .then(() => {
        if (run !== runId || (mode === 0 && id !== lastLive)) return;
        done([out[0] * cell * cell / 1e6, out[1] * cell * cell / 1e6]);
      })
      .catch((e) => console.warn('day05 area readback failed', e));
  }
  function reduceGPU(src, mode = 0, rimS = 0) {
    let s = src, w = cols, h = rows;
    red.forEach((r, k) => {
      const m = k === 0 ? passR0 : passR;
      Object.assign(m.uniforms.src, { value: s.texture }); m.uniforms.srcSize.value.set(w, h); m.uniforms.f.value = r.f;
      if (k === 0) { m.uniforms.mode.value = mode; m.uniforms.rimS.value = rimS; }
      run(m, r.rt); s = r.rt; w = r.rt.width; h = r.rt.height;
    });
  }
  function reduce(src, mode = 0, rimS = 0) {
    let s = src, w = cols, h = rows;
    red.forEach((r, k) => {
      const m = k === 0 ? passR0 : passR;
      Object.assign(m.uniforms.src, { value: s.texture }); m.uniforms.srcSize.value.set(w, h); m.uniforms.f.value = r.f;
      if (k === 0) { m.uniforms.mode.value = mode; m.uniforms.rimS.value = rimS; }
      run(m, r.rt); s = r.rt; w = r.rt.width; h = r.rt.height;
    });
    renderer.readRenderTargetPixels(s, 0, 0, 1, 1, px);
    return [px[0] * cell * cell / 1e6, px[1] * cell * cell / 1e6];
  }
  // one viewshed: eye at (x, y) metres on the grid, absolute eye height in metres
  function viewshed(x, y, eyeAbs, radius) {
    const [c, r] = toPx(x, y);
    U.obs.value.set(c, r); U.eye.value = eyeAbs; U.radius.value = radius;
    const n = Math.ceil(radius / STEP) + 1;
    U.nSteps.value = n;
    run(passA, polar[0], RAYS, n);
    let a = 0;
    for (let k = 1; k < n; k *= 4) { passB.uniforms.src.value = polar[a].texture; passB.uniforms.k.value = k; run(passB, polar[1 - a], RAYS, n); a = 1 - a; }
    U.horizon.value = polar[a].texture;
    run(passC, visRT);
  }

  // ---------------- scene ----------------
  // Light: a low warm sun from the south-west (the same one the prep's shadows were cast from), a cool sky fill
  // weighted by how much sky each point sees, and haze that thickens with distance and low in the canyons.
  const sunAz = SH.sun_az * Math.PI / 180, sunAlt = SH.sun_alt * Math.PI / 180;
  const SUN = new THREE.Vector3(Math.sin(sunAz) * Math.cos(sunAlt), Math.sin(sunAlt), -Math.cos(sunAz) * Math.cos(sunAlt));
  const HAZE = new THREE.Color(0.46, 0.52, 0.62), HAZE_SUN = new THREE.Color(0.92, 0.66, 0.42);   // linear
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color().copy(HAZE), 0.045);   // for the trail line; the terrain does its own
  const sky = new THREE.Mesh(new THREE.SphereGeometry(250, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN }, haze: { value: HAZE }, hazeSun: { value: HAZE_SUN } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 sun, haze, hazeSun; varying vec3 vD;
      void main() {
        float e = clamp(vD.y, -0.05, 1.0), s = max(dot(vD, sun), 0.0);
        vec3 zen = vec3(0.13, 0.25, 0.52), mid = vec3(0.32, 0.45, 0.70);
        vec3 c = mix(mid, zen, smoothstep(0.15, 0.85, e));
        c = mix(mix(haze, hazeSun, pow(s, 4.0)), c, smoothstep(0.0, 0.22, e));
        c += vec3(1.0, 0.72, 0.45) * (pow(s, 64.0) * 2.0 + pow(s, 8.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }` }));
  // drawn last, at the far plane, so it only fills what the terrain leaves (no full-screen overdraw)
  sky.renderOrder = 1e6; scene.add(sky);

  // the 10 m surround: a vertex every BASE_ST cells, with a hole where the lidar inset sits (its edge runs along
  // these vertex lines, and the inset's own edge heights are this mesh's, so the two meet without a seam)
  const ST = SH.base_stride, gw = Math.floor((cols - 1) / ST) + 1, gh = Math.floor((rows - 1) / ST) + 1;
  const kOf = (x) => Math.round((x / cell - 0.5) / ST), rOf = (y) => Math.round((rows - y / cell - 0.5) / ST);
  const kA = kOf(IN.xa), kB = kOf(IN.xb), rT = rOf(IN.yt), rB = rOf(IN.yb);
  const pos = new Float32Array(gw * gh * 3), uv = new Float32Array(gw * gh * 2);
  for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) {
    const i = r * gw + c, col = c * ST, row = r * ST;
    pos[i * 3] = (col + 0.5) * cell / 1000; pos[i * 3 + 1] = dem[row * cols + col] / 1000; pos[i * 3 + 2] = -(rows - row - 0.5) * cell / 1000;
    uv[i * 2] = (col + 0.5) / cols; uv[i * 2 + 1] = (row + 0.5) / rows;
  }
  const idxs = [];
  for (let r = 0; r < gh - 1; r++) for (let c = 0; c < gw - 1; c++) {
    if (c >= kA && c + 1 <= kB && r >= rT && r + 1 <= rB) continue;   // under the inset
    const a = r * gw + c, b = a + gw;
    idxs.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('tuv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idxs), 1));
  geo.computeBoundingSphere();

  // the inset: the 1 m lidar on a 2 m mesh, with a short skirt hanging from its edge to close any hairline crack
  const inW = IN.nx, inHn = IN.ny, step = IN.step;
  const hIn = (x, y) => {   // inset surface (metres), bilinear on its own vertex grid
    const fi = (x - IN.xa) / step, fj = (IN.yt - y) / step;
    const i = Math.min(inW - 2, Math.max(0, Math.floor(fi))), j = Math.min(inHn - 2, Math.max(0, Math.floor(fj)));
    const u = Math.min(1, Math.max(0, fi - i)), v = Math.min(1, Math.max(0, fj - j));
    const a = inH[j * inW + i], b = inH[j * inW + i + 1], c = inH[(j + 1) * inW + i], d = inH[(j + 1) * inW + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  const inside = (x, y) => x >= IN.xa && x <= IN.xb && y >= IN.yb && y <= IN.yt;
  const surface = (x, y) => (inside(x, y) ? hIn(x, y) : zAt(x, y));   // what is drawn, for draping
  const igeo = new THREE.BufferGeometry();
  {
    const edge = [];
    for (let i = 0; i < inW; i++) edge.push([i, 0]);
    for (let j = 1; j < inHn; j++) edge.push([inW - 1, j]);
    for (let i = inW - 2; i >= 0; i--) edge.push([i, inHn - 1]);
    for (let j = inHn - 2; j > 0; j--) edge.push([0, j]);
    const nv = inW * inHn, ne = edge.length;
    const p = new Float32Array((nv + ne) * 3), u10 = new Float32Array((nv + ne) * 2), ut = new Float32Array((nv + ne) * 2);
    const put = (k, i, j, drop) => {
      const x = IN.xa + i * step, y = IN.yt - j * step, z = inH[j * inW + i] - drop;
      p[k * 3] = x / 1000; p[k * 3 + 1] = z / 1000; p[k * 3 + 2] = -y / 1000;
      u10[k * 2] = x / (cols * cell); u10[k * 2 + 1] = (rows * cell - y) / (rows * cell);
      ut[k * 2] = (x - IN.xa) / (IN.xb - IN.xa); ut[k * 2 + 1] = (IN.yt - y) / (IN.yt - IN.yb);
    };
    for (let j = 0; j < inHn; j++) for (let i = 0; i < inW; i++) put(j * inW + i, i, j, 0);
    edge.forEach(([i, j], e) => put(nv + e, i, j, 4));
    const ix = [];
    for (let j = 0; j < inHn - 1; j++) for (let i = 0; i < inW - 1; i++) {
      const a = j * inW + i, b = a + inW;
      ix.push(a, b, a + 1, b, b + 1, a + 1);
    }
    for (let e = 0; e < ne; e++) {
      const [i0, j0] = edge[e], [i1, j1] = edge[(e + 1) % ne];
      const a = j0 * inW + i0, b = j1 * inW + i1, c = nv + e, d = nv + (e + 1) % ne;
      ix.push(a, c, b, b, c, d);
    }
    igeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    igeo.setAttribute('uv', new THREE.BufferAttribute(u10, 2));
    igeo.setAttribute('tuv', new THREE.BufferAttribute(ut, 2));
    igeo.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
    igeo.computeBoundingSphere();
  }

  const col3 = (h) => new THREE.Color(h);
  const shared = {   // one set of uniforms for both meshes (the viewshed textures are set below)
    vis: { value: null }, firstSeen: { value: null }, mode: { value: 0 }, sNow: { value: 0 }, rimS: { value: 0 },
    size: { value: new THREE.Vector2(cols, rows) }, obs: { value: new THREE.Vector2() }, radius: { value: 8000 }, cell: { value: cell },
    gold: { value: col3(GOLD) }, pale: { value: col3(PALE) }, red: { value: col3(RED) },
    sunDir: { value: SUN }, haze: { value: HAZE }, hazeSun: { value: HAZE_SUN },
  };
  const inSpanW = IN.xb - IN.xa, inSpanH = IN.yt - IN.yb;
  const terrainMat = (nt, st_, curvGain, isInset = false) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...shared,
      normTex: { value: nt }, shadeTex: { value: st_ }, curvGain: { value: curvGain },
      baseNormTex: { value: normTex }, baseShadeTex: { value: shadeTex },
      isInset: { value: isInset ? 1 : 0 }, inSpan: { value: new THREE.Vector2(inSpanW, inSpanH) },
    },
    vertexShader: `attribute vec2 tuv; varying vec2 vUv, vT; varying vec3 vW;
      void main() { vUv = uv; vT = tuv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp sampler2D;
      uniform sampler2D normTex, shadeTex, baseNormTex, baseShadeTex, vis, firstSeen; uniform int mode; uniform float rimS, radius, cell, curvGain, isInset;
      uniform ivec2 size; uniform vec2 obs, inSpan; uniform vec3 gold, pale, red, sunDir, haze, hazeSun;
      varying vec2 vUv, vT; varying vec3 vW;
      vec2 seenRim(vec2 uv) {   // bilinear "ever seen" and "seen only at the rim" from the first-seen distances
        vec2 p = uv * vec2(size) - 0.5; ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i), s = vec2(0.0);
        for (int k = 0; k < 4; k++) {
          ivec2 o = ivec2(k & 1, k >> 1);
          float fs = texelFetch(firstSeen, clamp(i + o, ivec2(0), size - 1), 0).r;
          float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
          s += w * vec2(fs < 1e5 ? 1.0 : 0.0, (fs < 1e5 && fs >= rimS) ? 1.0 : 0.0);
        }
        return s;
      }
      float crisp(float v) { float fw = max(fwidth(v), 1e-4); return smoothstep(0.5 - fw, 0.5 + fw, v); }
      void main() {
        vec3 nm = texture2D(normTex, vT).rgb;
        vec3 sh = texture2D(shadeTex, vT).rgb;          // sunlit, sky view, broad slope
        float cg = curvGain;
        if (isInset > 0.5) {
          // Feather the 1 m lidar normals and shade into the 10 m surround over the outer 45 m so no straight seam shows
          float edgeM = min(min(vT.x, 1.0 - vT.x) * inSpan.x, min(vT.y, 1.0 - vT.y) * inSpan.y);
          float blend = smoothstep(0.0, 45.0, edgeM);
          nm = mix(texture2D(baseNormTex, vUv).rgb, nm, blend);
          sh = mix(texture2D(baseShadeTex, vUv).rgb, sh, blend);
          cg = mix(0.9, curvGain, blend);
        }
        vec2 nxz = nm.rg * 2.0 - 1.0;
        vec3 n = normalize(vec3(nxz.x, sqrt(max(0.0, 1.0 - dot(nxz, nxz))), nxz.y));
        if (!gl_FrontFacing) n = vec3(0.0, 1.0, 0.0);
        // rock or flat is decided on the ground's broad slope (~50 m, baked the same for both meshes), not pixel noise
        float slope = sh.b, elev = vW.y * 1000.0;
        // Zion's rock by height: red slopes low, salmon then cream Navajo sandstone high, sage-tan flats
        vec3 rock = mix(vec3(0.60, 0.34, 0.24), vec3(0.80, 0.52, 0.38), smoothstep(1250.0, 1550.0, elev));
        rock = mix(rock, vec3(0.90, 0.83, 0.70), smoothstep(1650.0, 1950.0, elev));
        vec3 alb = pow(mix(vec3(0.60, 0.56, 0.45), rock, smoothstep(0.05, 0.22, slope)), vec3(2.2));
        float ndl = max(dot(n, sunDir), 0.0);
        vec3 light = vec3(1.0, 0.76, 0.52) * 2.1 * ndl * sh.r
                   + vec3(0.42, 0.52, 0.72) * 0.95 * (0.3 + 0.7 * max(dot(n, vec3(-0.24, 0.93, 0.28)), 0.0)) * sh.g   // sky, brighter from the open west
                   + vec3(0.16, 0.09, 0.05) * (1.0 - n.y) * sh.g    // warm bounce off the rock
                   + vec3(0.20, 0.11, 0.06) * (1.0 - sh.r) * sh.g;  // and into the shade, so shadow stays warm
        light *= 1.0 + clamp((nm.b - 0.5) * cg, -0.25, 0.25);   // ridges catch light, gullies keep shade
        vec3 c = 1.0 - exp(-alb * light * 1.15);         // soft shoulder instead of clipping
        // the viewshed: thresholded on the filtered mask, so its edge is a crisp, antialiased line at every distance
        float v = texture2D(vis, vUv).r, a = crisp(v);
        float edgeLine = (1.0 - smoothstep(0.0, 1.6 * max(fwidth(v), 1e-4), abs(v - 0.5))) * step(0.02, v) * step(v, 0.98);
        float lum = 0.25 + 0.75 * clamp(dot(light, vec3(0.3, 0.5, 0.2)), 0.0, 1.4);   // keeps the relief under the colour
        if (mode == 1) {
          vec2 sr = seenRim(vUv);
          c = mix(c, pale * lum, 0.70 * crisp(sr.x));
          c = mix(c, red * lum, 0.80 * crisp(sr.y));
        }
        bool rimNow = mode == 1 && seenRim(vUv).y > 0.5;
        vec3 g = rimNow ? red : gold;
        c = mix(c, g * lum, 0.72 * a);
        c = mix(c, g * 0.22, 0.7 * edgeLine);
        float d = length((vUv * vec2(size) - obs) * cell);
        c = mix(c, vec3(0.03, 0.12, 0.14), 0.55 * (1.0 - smoothstep(0.0, max(6.0 * cell, fwidth(d) * 1.5), abs(d - radius))));
        // aerial perspective: thicker with distance and low down, warmer looking toward the sun
        vec3 V = vW - cameraPosition; float dist = length(V);
        float low = exp(-max(vW.y - 1.15, 0.0) * 1.2);
        float f = 1.0 - exp(-dist * 0.026 * (0.35 + 0.65 * low));
        c = mix(c, mix(haze, hazeSun, pow(max(dot(normalize(V), sunDir), 0.0), 5.0)), f);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const tmat = terrainMat(normTex, shadeTex, 0.9, false), imat = terrainMat(inNormTex, inShadeTex, 1.6, true);
  shared.vis.value = visRT.texture; shared.firstSeen.value = first[0].texture;
  scene.add(new THREE.Mesh(geo, tmat), new THREE.Mesh(igeo, imat));
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshBasicMaterial({ color: HAZE, fog: false }));
  skirt.rotation.x = -Math.PI / 2; skirt.position.set(cols * cell / 2000, (g.zmin - 50) / 1000, -rows * cell / 2000);
  scene.add(skirt);

  const world = { id: 5, scene, sky, lineMats: [], labels: [], pickRev: 0, near: 0.002, far: 400, minDist: 0.03, maxDist: 60, update() {} };
  // Clip the rendered trail cleanly to the 1 m lidar inset and stop strictly on the overlook platform
  // (never past meta.observer.x over the sheer cliff drop).
  let trailMat = null;
  const walkGroundNear = (x, y) => {
    let best = Infinity, gz = surface(x, y);
    for (const w of meta.walk) {
      const dd = (w.x - x) ** 2 + (w.y - y) ** 2;
      if (dd < best) { best = dd; gz = w.ground; }
    }
    return gz;
  };
  const trailPts = [];
  for (let i = 0; i < meta.trail.length; i++) {
    const [x, y] = meta.trail[i];
    if (!inside(x, y)) continue;
    if (x < meta.observer.x + 0.4) break;
    const dRim = Math.hypot(x - meta.observer.x, y - meta.observer.y);
    const zBase = dRim < 20 ? Math.max(surface(x, y), walkGroundNear(x, y)) : surface(x, y);
    trailPts.push(V3(x, y, zBase + 1.4));
  }
  trailPts.push(V3(meta.observer.x, meta.observer.y, Math.max(surface(meta.observer.x, meta.observer.y), meta.observer.ground) + 1.4));
  {
    const seg = [];
    for (let i = 1; i < trailPts.length; i++) seg.push(...trailPts[i - 1].toArray(), ...trailPts[i].toArray());
    const lg = new ctx.LineSegmentsGeometry(); lg.setPositions(seg);
    // its resolution is set in beforeRender, in CSS pixels as explore.js does for draped lines (not via lineMats,
    // which would overwrite it with drawing-buffer pixels)
    trailMat = new ctx.LineMaterial({ color: '#7a3d12', linewidth: 3.2, worldUnits: false, fog: true });
    const line = new ctx.LineSegments2(lg, trailMat); line.frustumCulled = false; scene.add(line);
  }
  world.labels = meta.summits.map((p) => ({ text: p.name, p: V3(p.x, p.y, zAt(p.x, p.y) + 40) }));
  // the eye: a pin you can drag
  const pin = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: '#ff7a1a', fog: false }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.6, 40), new THREE.MeshBasicMaterial({ color: '#fff6e8', side: THREE.DoubleSide, fog: false }));
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 8).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#ff7a1a', fog: false }));
  pin.add(head, ring, stem); scene.add(pin);
  const walker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff6e8', fog: false }));
  walker.visible = false; scene.add(walker);

  // ---------------- state ----------------
  const walk = meta.walk, rimS = walk.at(-1).s - meta.rim_m;
  tmat.uniforms.rimS.value = rimS;
  const st = { x: meta.observer.x, y: meta.observer.y, ground: meta.observer.ground, eyeH: meta.viewshed.eye_m, radius: meta.viewshed.radius_m,
    snap: true, s: meta.observer.s, dirty: true, area: 0, mode: 0, walking: -1, union: null, seenAt: -1e9, cam: null };
  // Day 5 is 'active' while the main view keeps drawing it: explore.js calls stop() before its own glides too, and a
  // portal flight away is only known by the main view no longer drawing this world.
  const live = () => performance.now() - st.seenAt < 250;
  const sAt = (s) => {   // walk position (metres) and posted lidar ground at distance s along the trail
    let i = walk.findIndex((w) => w.s >= s); if (i <= 0) i = Math.max(1, i === -1 ? walk.length - 1 : 1);
    const a = walk[i - 1], b = walk[i], f = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, ground: a.ground + (b.ground - a.ground) * f };
  };
  const pinBase = new THREE.Vector3();
  function placePin(cam) {
    pinBase.set(st.x / 1000, (st.ground + st.eyeH) / 1000, -st.y / 1000);
    const k = cam ? Math.max(0.006, cam.position.distanceTo(pinBase) * 0.011) : 0.03;
    pin.position.copy(pinBase);
    head.scale.setScalar(k); head.position.set(0, 4 * k, 0);
    ring.scale.setScalar(k); ring.position.set(0, 4 * k, 0); if (cam) ring.quaternion.copy(cam.quaternion);
    stem.scale.set(k, 4 * k, k); stem.position.set(0, 4 * k, 0);
    walker.scale.setScalar(k * 0.8);
  }
  // called for the main view and for portal views; only the main view, while this world is the active one, drives dragging
  world.beforeRender = (cam, r, wpx, hpx) => {
    if (wpx === renderer.domElement.width) { st.seenAt = performance.now(); st.cam = cam; }   // the main view, not a portal's
    placePin(cam);
    const pr = renderer.getPixelRatio();
    if (wpx) trailMat.resolution.set(wpx / pr, hpx / pr);
  };
  const setText = (id, t) => { const e = $(id); if (e) e.textContent = t; };
  function refreshPanel() {
    setText('d05-area', st.area.toFixed(2));
    setText('d05-sub', st.mode === 1 && st.walking < 0 && st.union
      ? `ever in sight on the walk, within ${st.radius / 1000} km`
      : `in sight from the eye, within ${st.radius / 1000} km`);
    setText('d05-where', st.walking >= 0 ? `Walking: ${Math.round(walk[st.walking].s)} m of ${Math.round(walk.at(-1).s)} m`
      : st.snap ? `On the trail, ${Math.round(st.s)} m from the trailhead` : 'Off the trail');
    setText('d05-eyev', `${st.eyeH.toFixed(1)} m`);
    const u = $('d05-union');
    if (u) u.innerHTML = st.union ? `Whole walk here: <b>${st.union[0].toFixed(2)} km²</b> in sight, <b>${st.union[1].toFixed(2)} km²</b> only at the rim (last 15 m). The posted card found ${meta.posted.union_km2} and ${meta.posted.rim_only_km2} km².` : '';
  }
  const bumpPick = () => { world.pickRev = (world.pickRev || 0) + 1; };
  function compute(sync = false) {
    runId++;
    viewshed(st.x, st.y, st.ground + st.eyeH, st.radius);
    tmat.uniforms.obs.value.copy(U.obs.value); tmat.uniforms.radius.value = st.radius;
    st.dirty = false; bumpPick();
    if (sync) { st.area = reduce(visRT)[0]; refreshPanel(); }
    else { refreshPanel(); reduceAsync(visRT, 0, 0, ([a]) => { st.area = a; refreshPanel(); }); }
  }
  // Back to a single eye: whatever a walk gathered (its first-seen mask, its union) goes, and a walk in
  // progress stops. Every control that changes the eye, its height or its reach passes through here.
  function toLive() {
    const hadWalk = st.mode === 1 || st.walking >= 0 || st.union;
    runId++;
    Object.assign(st, { mode: 0, walking: -1, union: null, dirty: true });
    tmat.uniforms.mode.value = 0; walker.visible = false; pin.visible = true;
    if (hadWalk) { passClear.uniforms.v.value = 1e6; run(passClear, first[0]); run(passClear, first[1]); }
    syncControls();
  }
  function goPosted() {   // the posted eye, height and reach
    toLive();
    Object.assign(st, { x: meta.observer.x, y: meta.observer.y, ground: meta.observer.ground, s: meta.observer.s,
      eyeH: meta.viewshed.eye_m, radius: meta.viewshed.radius_m, snap: true });
    syncControls();
  }
  // The panel's inputs mirror the state; while a walk plays, the eye, height, reach and snap are locked (the walk
  // button restarts it, "Posted eye" stops it).
  function syncControls() {
    const playing = st.walking >= 0;
    const e = $('d05-eye'), r = $('d05-r'), s = $('d05-snap'), wb = $('d05-walk');
    if (e) { e.value = st.eyeH; e.disabled = playing; }
    if (r) { r.value = String(st.radius); r.disabled = playing; }
    if (s) { s.checked = st.snap; s.disabled = playing; }
    if (wb) wb.textContent = playing ? 'Restart walk' : 'Walk the trail';
    refreshPanel();
  }
  compute(true);
  const atPosted = st.area;
  // per-cell agreement with gdal_viewshed at the posted observer (debug)
  world.validate = async () => {
    goPosted(); compute(true);
    const bits = new Uint8Array(await ctx.buffer('assets/explore/day05-gdal.bin'));
    const buf = new Float32Array(cols * rows * 4);
    const tmpRT = new THREE.WebGLRenderTarget(cols, rows, rtOpt(THREE.RGBAFormat));
    passR.uniforms.src.value = visRT.texture; passR.uniforms.srcSize.value.set(cols, rows); passR.uniforms.f.value = 1;
    run(passR, tmpRT); renderer.readRenderTargetPixels(tmpRT, 0, 0, cols, rows, buf); tmpRT.dispose();
    let both = 0, gpuOnly = 0, gdalOnly = 0;
    for (let i = 0; i < cols * rows; i++) {
      const gd = (bits[i >> 3] >> (7 - (i & 7))) & 1, gp = buf[i * 4] > 0.5 ? 1 : 0;
      if (gd && gp) both++; else if (gp) gpuOnly++; else if (gd) gdalOnly++;
    }
    const km = (n) => +(n * cell * cell / 1e6).toFixed(3);
    return { gpu_km2: km(both + gpuOnly), gdal_km2: km(both + gdalOnly), agree_km2: km(both), gpu_only_km2: km(gpuOnly), gdal_only_km2: km(gdalOnly),
      iou: +(both / (both + gpuOnly + gdalOnly)).toFixed(4), posted_gdal_10m: meta.posted.gdal_10m_8km };
  };
  // debug: exact sums (cells), for before/after checks
  world.exact = async () => {
    const cells = (km2) => Math.round(km2 * 1e6 / (cell * cell));
    const out = {};
    goPosted(); compute(true); out.posted8 = cells(st.area);
    for (const [s, r] of [[253, 8000], [600, 8000], [769.5, 12000], [769.5, 4000]]) {
      Object.assign(st, sAt(s), { s, radius: r, eyeH: meta.viewshed.eye_m }); compute(true); out[`s${s}_r${r}`] = cells(st.area);
    }
    st.radius = 8000; startWalk();
    while (st.walking >= 0) {
      const w = walk[st.walking];
      Object.assign(st, { x: w.x, y: w.y, ground: w.ground, s: w.s, eyeH: meta.viewshed.eye_m });
      viewshed(w.x, w.y, w.ground + st.eyeH, st.radius);
      passW.uniforms.prev.value = first[fa].texture; passW.uniforms.vis.value = visRT.texture; passW.uniforms.s.value = w.s;
      run(passW, first[1 - fa]); fa = 1 - fa; st.walking++;
      if (st.walking >= walk.length) st.walking = -1;
    }
    const u = reduce(first[fa], 1, rimS); out.union = cells(u[0]); out.rimOnly = cells(u[1]);
    goPosted(); compute(true);
    return out;
  };
  world.computeNow = () => { compute(true); return { area: +st.area.toFixed(3), s: Math.round(st.s), snap: st.snap, radius: st.radius, eyeH: st.eyeH }; };
  world.timeViewshed = (n = 10) => {   // GPU work only, synced once at the end
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { viewshed(st.x, st.y, st.ground + st.eyeH, st.radius); reduceGPU(visRT); }
    renderer.readRenderTargetPixels(red.at(-1).rt, 0, 0, 1, 1, new Float32Array(4));
    return (performance.now() - t0) / n;
  };

  // ---------------- walking the trail ----------------
  function startWalk() {   // the posted walk: posted reach and eye height, a fresh run
    runId++;
    Object.assign(st, { mode: 1, walking: 0, union: null, radius: meta.viewshed.radius_m, eyeH: meta.viewshed.eye_m, snap: true });
    passClear.uniforms.v.value = 1e6; run(passClear, first[0]); run(passClear, first[1]);
    tmat.uniforms.mode.value = 1; walker.visible = true; pin.visible = false;
    walkAcc = 0; syncControls(); bumpPick();
  }
  let fa = 0;
  function walkStep() {
    const w = walk[st.walking];
    st.x = w.x; st.y = w.y; st.ground = w.ground; st.s = w.s; st.eyeH = meta.viewshed.eye_m;
    viewshed(w.x, w.y, w.ground + st.eyeH, st.radius);
    tmat.uniforms.obs.value.copy(U.obs.value); tmat.uniforms.radius.value = st.radius;
    passW.uniforms.prev.value = first[fa].texture; passW.uniforms.vis.value = visRT.texture; passW.uniforms.s.value = w.s;
    run(passW, first[1 - fa]); fa = 1 - fa;
    tmat.uniforms.firstSeen.value = first[fa].texture; tmat.uniforms.sNow.value = w.s;
    walker.position.set(w.x / 1000, (w.ground + 30) / 1000, -w.y / 1000);
    st.walking++; bumpPick();
    if (st.walking >= walk.length) {
      st.walking = -1; walker.visible = false; pin.visible = true; syncControls();
      reduceAsync(first[fa], 1, rimS, (u) => { st.union = u; st.area = u[0]; refreshPanel(); });
    } else reduceAsync(visRT, 0, 0, ([a]) => { st.area = a; refreshPanel(); });
    refreshPanel();
  }
  let walkAcc = 0;
  world.update = (dt) => {
    if (!live()) return;
    if (st.walking >= 0) { walkAcc += dt; if (walkAcc >= 0.05 - 1e-6) { walkAcc = Math.min(walkAcc - 0.05, 0.05); walkStep(); } return; }
    if (st.dirty) compute();
  };
  world.enter = () => { st.seenAt = performance.now(); };
  world.stop = () => { if (st.walking >= 0) goPosted(); };

  // ---------------- dragging the eye ----------------
  const canvas = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hitP = new THREE.Vector3(), W = cols * cell / 1000, Hn = rows * cell / 1000;
  function groundHit(r) {   // march the ray over the DEM, then bisect; scalar maths, no allocation per step
    const { x: ox, y: oy, z: oz } = r.ray.origin, { x: dx, y: dy, z: dz } = r.ray.direction;
    const h = (t) => (oy + dy * t) * 1000 - zAt((ox + dx * t) * 1000, -(oz + dz * t) * 1000);
    let t0 = 0, step = 0.02, t = step;
    for (let n = 0; n < 6000 && t < 80; n++, t += step) {
      const px = ox + dx * t, pz = oz + dz * t;
      if (px < 0 || pz > 0 || px > W || -pz > Hn) { t0 = t; step = Math.min(0.2, step * 1.02); continue; }
      if (h(t) < 0) {
        let a = t0, b = t;
        for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (h(m) < 0) b = m; else a = m; }
        return hitP.set(ox + dx * b, oy + dy * b, oz + dz * b);
      }
      t0 = t; step = Math.min(0.2, step * 1.02);
    }
    return null;
  }
  function moveTo(p) {
    const x = p.x * 1000, y = -p.z * 1000;
    toLive();
    if (st.snap) {   // nearest point on the walked line
      let best = Infinity, bs = st.s;
      for (let i = 1; i < walk.length; i++) {
        const a = walk[i - 1], b = walk[i], vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
        const f = Math.min(1, Math.max(0, ((x - a.x) * vx + (y - a.y) * vy) / L2)), qx = a.x + vx * f, qy = a.y + vy * f;
        const dd = (x - qx) ** 2 + (y - qy) ** 2;
        if (dd < best) { best = dd; bs = a.s + (b.s - a.s) * f; }
      }
      const q = sAt(bs); Object.assign(st, { x: q.x, y: q.y, ground: q.ground, s: bs });
    } else Object.assign(st, { x, y, ground: zAt(x, y) });
    st.dirty = true;
  }
  let dragging = false;
  // the canvas fills the window, so NDC comes straight from the window size
  const evRay = (e) => { ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, st.cam); return ray; };
  // Capture phase, so this runs before OrbitControls' own pointerdown on the same canvas; with ctx.controls the
  // orbit is simply switched off for the drag (the older stopImmediatePropagation path stays as a fallback).
  // (ctx.controls is set after the modules are built, so it is read at event time)
  const hold = (e, on) => { if (ctx.controls) ctx.controls.enabled = !on; else e.stopImmediatePropagation(); };
  canvas.addEventListener('pointerdown', (e) => {
    if (!live() || !st.cam || st.walking >= 0 || e.button !== 0) return;
    if (!evRay(e).intersectObjects([head, ring], false).length) return;
    dragging = true; hold(e, true); canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing';
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (!ctx.controls) e.stopImmediatePropagation();
    const p = groundHit(evRay(e)); if (p) moveTo(p);
  }, true);
  canvas.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false; hold(e, false); canvas.style.cursor = '';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }, true);
  world.pick = (r) => {
    st.cam = r.camera;
    if (dragging) return 'Release to look from here';
    return r.intersectObjects([head, ring], false).length ? '<b>The eye</b><br>Drag it along the trail (or anywhere)' : null;
  };

  // ---------------- view and panel ----------------
  const o3 = V3(st.x, st.y, st.ground);
  const L = V3(st.x - 2600, st.y - 300, zAt(st.x - 2600, st.y - 300));
  world.view = { look: L, pos: new THREE.Vector3(o3.x + 4.2, o3.y + 3.1, o3.z + 2.4) };
  world.panel = () => `<div style="background:rgba(11,15,28,.72);margin:-12px -14px;padding:12px 14px;border-radius:4px"><h4>Ground in sight</h4>
    <div class="row"><span class="big" id="d05-area">${st.area.toFixed(2)}</span><span>km²<br><span id="d05-sub"></span></span></div>
    <div class="hint" id="d05-where"></div>
    <div class="row" style="margin-top:6px"><button id="d05-walk">Walk the trail</button><button id="d05-reset">Posted eye</button></div>
    <div class="row"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="d05-snap" ${st.snap ? 'checked' : ''}>Keep the eye on the trail</label></div>
    <div class="row">Eye <input type="range" id="d05-eye" min="1.7" max="60" step="0.1" value="${st.eyeH}" style="flex:1"><span id="d05-eyev"></span></div>
    <div class="row">Reach <select id="d05-r">${[4000, 8000, 12000].map((r) => `<option value="${r}" ${r === st.radius ? 'selected' : ''}>${r / 1000} km</option>`).join('')}</select></div>
    <div class="row"><span class="sw" style="background:${GOLD}"></span>In sight now</div>
    <div class="row"><span class="sw" style="background:${PALE}"></span>In sight earlier on the walk</div>
    <div class="row"><span class="sw" style="background:${RED}"></span>Only at the rim, the last 15 m</div>
    <div class="hint" id="d05-union"></div>
    <div class="hint">Drag the orange pin to move the eye. Terrain only, bare earth, true vertical scale. A hybrid GPU radial sweep (8,192 rays, 2 m steps across the 1 m lidar inset near the rim, 10 m steps beyond, curvature and refraction as GDAL) finds ${atPosted.toFixed(2)} km² within 8 km at the posted eye (posted 2 m hybrid: ${meta.posted.hybrid_2m_8km} km²).</div>
    <div class="credit">Elevation: USGS 3DEP 10 m. Trail: NPS (archived 2014). Names: GNIS.</div></div>`;
  world.bind = () => {
    $('d05-walk').onclick = () => startWalk();
    $('d05-reset').onclick = () => { goPosted(); refreshPanel(); };
    // read the input before toLive() mirrors the (old) state back into it
    $('d05-snap').onchange = (e) => { const v = e.target.checked; toLive(); st.snap = v; if (v) Object.assign(st, sAt(st.s)); syncControls(); };
    $('d05-eye').oninput = (e) => { const v = +e.target.value; toLive(); st.eyeH = v; syncControls(); };
    $('d05-r').onchange = (e) => { const v = +e.target.value; toLive(); st.radius = v; syncControls(); };
    syncControls(); refreshPanel();
  };
  // Standing gates to the Narrows and the Subway, projected to EPSG:32612 local metres.
  const utm12n = (lat, lon) => {
    const a = 6378137, f = 1 / 298.257223563, e2 = 2 * f - f * f, ep2 = e2 / (1 - e2), k0 = 0.9996;
    const p = lat * Math.PI / 180, dl = (lon + 111) * Math.PI / 180;
    const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
    const N = a / Math.sqrt(1 - e2 * sp * sp), T = tp * tp, C = ep2 * cp * cp, A = dl * cp;
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p
      - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p)
      + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p)
      - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
    const E = 500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const Y = k0 * (M + N * tp * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return [
      Math.min(cols * cell - 300, Math.max(300, E - g.x0)),
      Math.min(rows * cell - 300, Math.max(300, Y - g.y0)),
    ];
  };
  const gatePos = (lat, lon, h) => {
    const [x, y] = utm12n(lat, lon);
    return V3(x, y, zAt(x, y) + 30 + h / 2);
  };
  world.gates = [
    { pos: gatePos(37.2853, -112.9479, 600), to: 14, label: "The Narrows, Day 14", size: 600 / 1000 },
    { pos: gatePos(37.3059, -113.0464, 600), to: 25, label: "The Subway, Day 25", size: 600 / 1000 },
    { pos: gatePos(37.09374, -113.05633, 600), to: 6, label: "Holmes's Zion, Day 6", size: 600 / 1000 },
  ];
  return world;
}
