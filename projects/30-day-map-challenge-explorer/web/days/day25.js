// Day 25, "Is this a map?": the Subway as a gaussian splat. Eighty seconds of GoPro video up the Left Fork of North
// Creek, rebuilt with COLMAP and Brush as 986,045 gaussians (the portfolio's own SPZ files, unpacked by
// src/explore_prep_day25.py). A self-contained WebGL2 splat renderer: one instanced quad per splat, its 2D footprint
// from the 3D covariance (scale and rotation) projected through the camera, drawn far to near in an order a worker
// sorts. Colour is each splat's base colour; the view-dependent part (spherical harmonics) is not evaluated here.
// The model has no north and no scale: its units are its own, and time along the walk is the only measure.

const W = 2048;   // texture width; a splat's data sits at texel (i % W, i / W)
const MARKS = [[0, 'Shallow pool on the slickrock'], [20, 'Slickrock toward the mouth'], [40, 'The walls start to curl'],
  [60, 'Inside the tube'], [80, 'Cascades into a pool']];

const VS = `
  attribute float splatIndex;
  uniform sampler2D tCenter, tColor, tQuat, tScale;
  uniform vec2 viewport;
  varying vec4 vColor; varying vec2 vPos;
  void main() {
    int i = int(splatIndex + 0.5);
    ivec2 t = ivec2(i % ${W}, i / ${W});
    vec3 c = texelFetch(tCenter, t, 0).xyz;
    vec4 cam = modelViewMatrix * vec4(c, 1.0);
    vec4 clip = projectionMatrix * cam;
    float lim = 1.2 * clip.w;
    if (clip.w <= 0.0 || clip.x < -lim || clip.x > lim || clip.y < -lim || clip.y > lim) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec4 q = normalize(texelFetch(tQuat, t, 0) * 2.0 - 1.0);
    vec3 s = exp(texelFetch(tScale, t, 0).xyz * (255.0 / 16.0) - 10.0);
    float x = q.x, y = q.y, z = q.z, w = q.w;
    mat3 R = mat3(1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + w * z), 2.0 * (x * z - w * y),
                  2.0 * (x * y - w * z), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + w * x),
                  2.0 * (x * z + w * y), 2.0 * (y * z - w * x), 1.0 - 2.0 * (x * x + y * y));
    mat3 M = R * mat3(s.x, 0.0, 0.0, 0.0, s.y, 0.0, 0.0, 0.0, s.z);
    mat3 Sigma = M * transpose(M);
    float fx = projectionMatrix[0][0] * viewport.x * 0.5, fy = projectionMatrix[1][1] * viewport.y * 0.5;
    float zc = cam.z;
    mat3 J = mat3(fx / -zc, 0.0, 0.0, 0.0, fy / -zc, 0.0, fx * cam.x / (zc * zc), fy * cam.y / (zc * zc), 0.0);
    mat3 T = J * mat3(modelViewMatrix);
    mat3 cov = T * Sigma * transpose(T);
    float a = cov[0][0] + 0.3, b = cov[0][1], d = cov[1][1] + 0.3;
    float mid = 0.5 * (a + d), rad = length(vec2(0.5 * (a - d), b));
    float l1 = mid + rad, l2 = max(mid - rad, 0.1);
    vec2 dir = abs(b) < 1e-7 ? (a >= d ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) : normalize(vec2(b, l1 - a));
    vec2 major = min(sqrt(2.0 * l1), 1024.0) * dir, minor = min(sqrt(2.0 * l2), 1024.0) * vec2(dir.y, -dir.x);
    gl_Position = vec4(clip.xy / clip.w + (position.x * major + position.y * minor) * 2.0 / viewport, 0.0, 1.0);
    vPos = position.xy;
    vec4 col = texelFetch(tColor, t, 0);
    vColor = vec4(pow(col.rgb, vec3(2.2)), col.a);
  }`;
const FS = `
  varying vec4 vColor; varying vec2 vPos;
  void main() {
    float A = -dot(vPos, vPos);
    if (A < -4.0) discard;
    float B = exp(A) * vColor.a;
    if (B < 1.0 / 255.0) discard;
    gl_FragColor = vec4(vColor.rgb * B, B);
  }`;

export default async function build(ctx) {
  const { THREE, json, $ } = ctx;
  const [meta, walk] = await Promise.all([json(XB + 'assets/explore/day25/day25.json'), json(XB + 'assets/explore/day25/subway-walk.json')]);
  const toThree = (p) => new THREE.Vector3(p[0], p[2], -p[1]);   // the walk's levelled frame is Z up

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#120f0d');
  const sky = new THREE.Object3D(); scene.add(sky);

  // one instanced quad per splat, corners at +-2 so the Gaussian falls to exp(-4) at the edge
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.ShaderMaterial({
    // DoubleSide: the footprint's axes (major, then minor turned clockwise) flip the quad's winding
    vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { tCenter: { value: null }, tColor: { value: null }, tQuat: { value: null }, tScale: { value: null }, viewport: { value: new THREE.Vector2(1, 1) } },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const kinds = {};
  async function load(kind) {
    if (kinds[kind]) return kinds[kind];
    const n = meta.kinds[kind].n;
    const buf = await ctx.buffer(`assets/explore/day25/day25-${kind}.bin`);
    const pos = new Float32Array(buf, 0, n * 3);
    const H = Math.ceil(n / W);
    const center = new Float32Array(W * H * 4);
    for (let i = 0; i < n; i++) { center[4 * i] = pos[3 * i]; center[4 * i + 1] = pos[3 * i + 1]; center[4 * i + 2] = pos[3 * i + 2]; }
    const u8 = (off) => { const a = new Uint8Array(W * H * 4); a.set(new Uint8Array(buf, off, n * 4)); return a; };
    const tex = (data, type) => {
      const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, type);
      t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
      return t;
    };
    const k = {
      n,
      tCenter: tex(center, THREE.FloatType),
      tColor: tex(u8(n * 12), THREE.UnsignedByteType),
      tQuat: tex(u8(n * 16), THREE.UnsignedByteType),
      tScale: tex(u8(n * 20), THREE.UnsignedByteType),
      worker: new Worker(XB + 'web/days/day25-sort.worker.js'),
      order: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
    };
    k.order.setUsage(THREE.DynamicDrawUsage);
    k.worker.postMessage({ centers: pos.slice() });
    k.worker.onmessage = (e) => {
      if (kind !== st.kind) return;
      k.order.array.set(e.data.order); k.order.needsUpdate = true;
      k.order.clearUpdateRanges(); k.order.addUpdateRange(0, e.data.count);
      geo.instanceCount = e.data.count;
      st.drawn = e.data.count; st.inView = e.data.inView; st.sorting = false;
      updateCount();
    };
    kinds[kind] = k;
    return k;
  }
  const st = { kind: 'clean', sorting: false, last: new THREE.Matrix4(), budget: 650000, drawn: 0, inView: 0, dtAvg: 1 / 60,
    playing: false, t: 0, path: true };
  function use(kind) {
    const k = kinds[kind];
    st.kind = kind; st.sorting = false; st.last.identity();
    for (const key of ['tCenter', 'tColor', 'tQuat', 'tScale']) mat.uniforms[key].value = k[key];
    geo.setAttribute('splatIndex', k.order);
    geo.instanceCount = 0;
  }
  use((await load('clean'), 'clean'));

  // the recovered camera path, three positions a second, as the card draws it
  const points = walk.path.map(toThree);
  const curve = new THREE.CatmullRomCurve3(points);
  const seconds = walk.path.length / walk.fps;
  const pathLine = new THREE.Points(new THREE.BufferGeometry().setFromPoints(points),
    new THREE.PointsMaterial({ color: '#f2c14e', size: 4, sizeAttenuation: false, depthTest: false, transparent: true }));
  pathLine.renderOrder = 5;
  scene.add(pathLine);
  const labels = MARKS.map(([s, text]) => ({ text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${text}`,
    p: points[Math.min(points.length - 1, Math.round(s * walk.fps))].clone().add(new THREE.Vector3(0, 0.12, 0)) }));

  const vp = new THREE.Matrix4(), seq = { n: 0 };
  const camOf = () => ctx.controls?.object;
  const pose = (t) => {
    const cam = camOf(), c = ctx.controls;
    if (!cam || !c) return;
    const u = Math.min(1, Math.max(0, t / seconds));
    cam.position.copy(curve.getPoint(u * 0.96));
    c.target.copy(curve.getPoint(Math.min(1, u * 0.96 + 0.04)));
    cam.lookAt(c.target);
  };
  const flush = () => { const c = ctx.controls; if (!c) return; c.enableDamping = false; c.update(); c.enableDamping = true; };
  const play = (on) => {
    st.playing = on;
    const c = ctx.controls;
    if (c) { c.enabled = !on; if (!on) flush(); }
    const b = $('d25-play'); if (b) b.textContent = on ? 'Pause' : st.t > 0 && st.t < seconds ? 'Resume walk' : 'Walk the recording';
  };
  const updateCount = () => {
    const el = $('d25-count');
    if (el) el.textContent = `${st.drawn.toLocaleString('en-US')} of ${meta.kinds[st.kind].n.toLocaleString('en-US')} splats drawn`;
    const tl = $('d25-time');
    if (tl) tl.textContent = `${Math.floor(st.t / 60)}:${String(Math.floor(st.t % 60)).padStart(2, '0')}`;
  };

  const world = {
    id: 25, scene, sky, lineMats: [], labels,
    near: 0.005, far: 120, minDist: 0.05, maxDist: 40,
    dof: false,   // splats write no depth, so depth of field would blur the whole model
    view: { pos: toThree(walk.bird.position), look: toThree(walk.bird.target) },
    update(dt) {
      st.dtAvg += (dt - st.dtAvg) * 0.1;
      // hold the frame rate: draw fewer of the farthest splats when frames run long, more when there is room
      if (st.dtAvg > 1 / 50) st.budget = Math.max(300000, st.budget * 0.97);
      else if (st.dtAvg < 1 / 58) st.budget = Math.min(meta.kinds[st.kind].n, st.budget * 1.01);
      if (st.playing) {
        st.t += dt;
        if (st.t >= seconds) { st.t = seconds; play(false); }
        pose(st.t);
        const s = $('d25-slider'); if (s && document.activeElement !== s) s.value = st.t;
        updateCount();
      }
    },
    beforeRender(camera, renderer, wpx, hpx) {
      mat.uniforms.viewport.value.set(wpx, hpx);
      const k = kinds[st.kind];
      if (!k || st.sorting) return;
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
      let diff = 0; for (let i = 0; i < 16; i++) diff = Math.max(diff, Math.abs(vp.elements[i] - st.last.elements[i]));
      if (diff < 1e-4 && Math.abs(st.budget - st.lastBudget) < 20000) return;
      st.last.copy(vp); st.lastBudget = st.budget; st.sorting = true;
      k.worker.postMessage({ viewProj: Float32Array.from(vp.elements), budget: Math.round(st.budget), seq: ++seq.n });
    },
    enter() { st.last.identity(); },
    stop() { if (st.playing) play(false); },
    panel: () => `<h4>A walk rebuilt as splats</h4>
      <div class="row" style="justify-content:space-between"><span><span class="big" id="d25-time" style="font-size:26px">0:00</span> of 1:20</span>
        <button id="d25-play">Walk the recording</button></div>
      <input id="d25-slider" type="range" min="0" max="${seconds}" step="0.05" value="${st.t}">
      <div class="row" style="margin-top:6px"><button id="d25-path" class="${st.path ? 'on' : ''}">Camera path</button>
        <button id="d25-raw" class="${st.kind === 'raw' ? 'on' : ''}">All 2,000,000 (48 MB)</button></div>
      <div class="hint" id="d25-count"></div>
      <div class="hint">The cleaned model has 986,045 splats. "All" shows every splat Brush trained, including floaters.
        When needed for frame rate, the viewer thins splats evenly across the view. The model has no north and no scale.
        The GoPro GPS never got a usable fix in the canyon. The model uses its own units, so seconds along the walk are the
        only measure. Each splat shows its base color without view-dependent shading.</div>
      <div class="credit">Video: GoPro HERO13 Black, Nov 12, 2026. Camera positions: COLMAP. Splats: Brush, 25,000 steps.</div>`,
    bind() {
      $('d25-play').onclick = () => { if (st.playing) play(false); else { if (st.t >= seconds) st.t = 0; play(true); } };
      $('d25-slider').oninput = (e) => { if (st.playing) play(false); st.t = +e.target.value; pose(st.t); flush(); updateCount(); };
      $('d25-path').onclick = (e) => { st.path = !st.path; pathLine.visible = st.path; e.target.classList.toggle('on', st.path); };
      $('d25-raw').onclick = async (e) => {
        const want = st.kind === 'raw' ? 'clean' : 'raw';
        e.target.disabled = true; e.target.textContent = want === 'raw' ? 'Loading 48 MB…' : 'All 2,000,000 (48 MB)';
        await load(want); use(want);
        e.target.disabled = false; e.target.classList.toggle('on', want === 'raw');
        e.target.textContent = 'All 2,000,000 (48 MB)';
        st.budget = Math.min(st.budget, meta.kinds[want].n);
      };
      play(st.playing); updateCount();
    },
  };
  if (new URLSearchParams(location.search).has('debug')) Object.assign(world, { _st: st, _dbg: { mesh, mat, geo, kinds } });
  // Standing gate back to Day 5 near the start of the camera walk, sized to a fifth of the canyon width.
  const gateSize = 0.55;
  world.gates = [
    {
      pos: new THREE.Vector3(points[0].x + 0.45, meta.kinds.clean.p01[1] + gateSize / 2, points[0].z - 0.6),
      to: 5,
      label: "Zion, Day 5",
      size: gateSize,
    },
  ];
  return world;
}
