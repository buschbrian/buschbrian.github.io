// Day 14: the Narrows as its own lidar world, in kilometres at true scale (no vertical exaggeration).
// Points from assets/explore/day14-points.bin (src/explore_prep_day14.py): the card's 51.5 million drawn points thinned
// to one per 1.5 m cube. Shaded with eye-dome lighting (a depth pass, then a full-screen multiply over the frame), so the
// slot walls read without normals. A walk follows the Riverside Walk and the river as OpenStreetMap maps them.

const RAMP = [[0, '#3f6470'], [2.5, '#d9c3a5'], [25, '#b8714a'], [180, '#c98f63'], [420, '#e2c7a3']];   // the card's height above the river
const VEG = '#6f8a4e', HAZE = '#2a3442';
const CLASS = { 1: '#8a8f99', 2: '#c9a883', 3: '#9fbf6a', 4: '#6f9a4e', 5: '#3f7a3a', 6: '#d05a5a', 9: '#5aa0d8', 17: '#e0e0e0' };
const EYE_DEFAULT = 95;   // default walk camera height, metres above the river: clears cottonwoods and narrow ledges

export default async function build(ctx) {
  const { THREE, json, $, fmt } = ctx;
  const head = await json(XB + 'assets/explore/day14.json');
  const [pbuf, bbuf] = await Promise.all([
    ctx.buffer("assets/explore/day14-points.bin"),
    ctx.buffer("assets/explore/day14-backing.bin"),
  ]);
  const n = head.n;
  const qinv = new THREE.Vector3(...head.q.map((q) => 65535 / q / 1000));   // normalized Uint16 -> km

  // ---- colour ramps as small textures: the card's height ramp and the classification table ----
  const lin = (h) => new THREE.Color(h);   // THREE.Color stores linear values
  const rampTex = (() => {
    const W = 512, data = new Uint8Array(W * 4);
    for (let i = 0; i < W; i++) {
      const h = (i / (W - 1)) ** 2 * 500;   // squared spacing: detail low on the walls
      let k = RAMP.findIndex(([s]) => s > h); if (k < 0) k = RAMP.length; k = Math.max(1, Math.min(RAMP.length - 1, k));
      const [s0, c0] = RAMP[k - 1], [s1, c1] = RAMP[k];
      const c = lin(c0).lerp(lin(c1), Math.min(1, Math.max(0, (h - s0) / (s1 - s0))));
      data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4);
    }
    const t = new THREE.DataTexture(data, W, 1); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  })();
  const classTex = (() => {
    const data = new Uint8Array(64 * 4);
    for (let i = 0; i < 64; i++) { const c = lin(CLASS[i] ?? '#9a948a'); data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4); }
    const t = new THREE.DataTexture(data, 64, 1); t.needsUpdate = true; return t;
  })();

  // ---- geometry ----
  const pos = new Uint16Array(pbuf, 0, n * 3);
  const hag = new Uint16Array(pbuf, n * 6, n);
  const inten = new Uint8Array(pbuf, n * 8, n);
  const flags = new Uint8Array(pbuf, n * 9, n);
  // one geometry per 100 m tile (points shuffled within each tile by the prep), so a prefix is a uniform sample
  const T = head.tiles, NT = T.nx * T.ny, tkm = T.size / 1000;
  const tiles = [];
  for (let t = 0; t < NT; t++) {
    const a = T.offsets[t], b = T.offsets[t + 1];
    if (b <= a) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(a * 3, b * 3), 3, true));
    g.setAttribute('hag', new THREE.BufferAttribute(hag.subarray(a, b), 1, false));
    g.setAttribute('inten', new THREE.BufferAttribute(inten.subarray(a, b), 1, true));
    g.setAttribute('flags', new THREE.BufferAttribute(flags.subarray(a, b), 1, false));
    const tx = t % T.nx, ty = Math.floor(t / T.nx), [z0, z1] = T.z[t];
    const c = new THREE.Vector3((tx + 0.5) * tkm, (z0 + z1) / 2000, -(ty + 0.5) * tkm);
    g.boundingSphere = new THREE.Sphere(c, Math.hypot(tkm / 2, tkm / 2, (z1 - z0) / 2000));
    tiles.push({ t, n: b - a, g, c, r: g.boundingSphere.radius });
  }
  const pg = { boundingSphere: new THREE.Sphere(new THREE.Vector3(0.8, 0.35, -1.5), 2.0) };
  const tileF = new THREE.DataTexture(new Float32Array(NT).fill(1), T.nx, T.ny, THREE.RedFormat, THREE.FloatType);
  tileF.needsUpdate = true;

  const B = head.backing, nb = B.cols * B.rows;
  const bpos = new Uint16Array(bbuf, 0, nb * 3), bhag = new Uint16Array(bbuf, nb * 6, nb);
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bpos, 3, true));
  bg.setAttribute('hag', new THREE.BufferAttribute(bhag, 1, false));
  const idx = new Uint32Array((B.cols - 1) * (B.rows - 1) * 6);
  for (let r = 0, k = 0; r < B.rows - 1; r++) for (let c = 0; c < B.cols - 1; c++) {
    const a = r * B.cols + c, b = a + B.cols;
    idx.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6;
  }
  bg.setIndex(new THREE.BufferAttribute(idx, 1));
  bg.boundingSphere = pg.boundingSphere.clone();

  // ---- materials ----
  const VS_POS = `
    uniform vec3 qinv;
    vec3 decode(vec3 p) { vec3 m = p * qinv; return vec3(m.x, m.z, -m.y); }`;
  const u = {
    qinv: { value: qinv }, ramp: { value: rampTex }, classes: { value: classTex }, mode: { value: 0 },
    ptSize: { value: head.vox * 1.2 / 1000 }, viewH: { value: 1000 }, haze: { value: lin(HAZE) },
    hazeNear: { value: 1.2 }, hazeFar: { value: 9.0 }, veg: { value: lin(VEG) }, tileF: { value: tileF }, tkm: { value: tkm },
    useF: { value: 1 },
  };
  const du = { ...u, viewH: { value: 500 } };   // the depth pass runs at half resolution
  // A drawn fraction f of a tile grows its points by 1/sqrt(f), so coverage holds as detail drops.
  const SIZE = `
    uniform sampler2D tileF; uniform float tkm, ptSize, viewH, useF;
    float pointPx(vec3 p, float dist) {
      float f = useF > 0.5 ? texelFetch(tileF, ivec2(clamp(floor(p.x / tkm), 0.0, 15.0), clamp(floor(-p.z / tkm), 0.0, 29.0)), 0).r : 1.0;
      return clamp(ptSize * inversesqrt(max(f, 0.01)) * projectionMatrix[1][1] * viewH * 0.5 / max(dist, 1e-5), 1.0, viewH / (useF > 0.5 ? 90.0 : 20.0));
    }`;
  const COLOR = `
    uniform sampler2D ramp, classes; uniform float mode; uniform vec3 veg;
    vec3 colourOf(float hagm, float it, float fl) {
      float cls = floor(fl / 2.0);
      bool isVeg = mod(fl, 2.0) > 0.5;
      vec3 c = texture2D(classes, vec2((cls + 0.5) / 64.0, 0.5)).rgb;
      if (mode < 0.5) {
        c = isVeg ? veg : texture2D(ramp, vec2(sqrt(clamp(hagm / 500.0, 0.0, 1.0)), 0.5)).rgb;
        c *= 0.8 + 0.35 * it;
      } else if (mode < 1.5) c = vec3(0.04 + 0.9 * pow(it, 1.6));
      return c;
    }`;
  // The backing is a 4 m grid of a bare-earth DEM: in the slot it bridges the walls, so near the eye it dissolves
  // (dithered, from 80 to 160 m) and the points alone show the canyon there.
  const CUT = `
    varying float vUp;   // fragment height above the eye, km
    void cutNear(float d) {
      float h = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      if (d < mix(0.08, 0.16, h) && vUp > -0.035) discard;   // keep only floor well below the eye
    }`;
  const HAZE_FS = `
    uniform vec3 haze; uniform float hazeNear, hazeFar;
    vec3 hazed(vec3 c, float d) { return mix(c, haze, smoothstep(hazeNear, hazeFar, d) * 0.85); }`;
  const pointsMat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `${VS_POS}
      attribute float hag, inten, flags;
      varying vec3 vCol; varying float vDist;
      ${COLOR}
      ${SIZE}
      void main() {
        vec3 p = decode(position);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vDist = -mv.z;
        gl_PointSize = pointPx(p, vDist);
        vCol = colourOf(hag / 10.0, inten, flags);
        if ((mod(flags, 2.0) > 0.5 && vDist < 0.048) || vDist < 0.014) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // clear trees within 48 m and stray points within 14 m of eye
      }`,
    fragmentShader: `
      varying vec3 vCol; varying float vDist;
      ${HAZE_FS}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        if (dot(c, c) > 0.25) discard;
        gl_FragColor = vec4(hazed(vCol, vDist), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const backMat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: `${VS_POS}
      attribute float hag;
      varying vec3 vCol; varying float vDist, vUp;
      ${COLOR}
      void main() {
        vec3 p = decode(position);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vDist = -mv.z; vUp = p.y - cameraPosition.y;
        vCol = colourOf(hag / 10.0, 0.4, 4.0) * 0.55;   // as the still: shadowed rock behind the points
      }`,
    fragmentShader: `
      varying vec3 vCol; varying float vDist;
      ${HAZE_FS}
      ${CUT}
      void main() { cutNear(vDist); gl_FragColor = vec4(hazed(vCol, vDist), 1.0);
        #include <colorspace_fragment>
      }`,
    polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
  });
  // depth pass for the eye-dome lighting: log2 of view distance in metres, 0 where nothing was drawn
  const depthPts = new THREE.ShaderMaterial({
    uniforms: du,
    vertexShader: `${VS_POS}
      attribute float flags;
      varying float vDist;
      ${SIZE}
      void main() {
        vec3 p = decode(position);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv; vDist = -mv.z;
        gl_PointSize = pointPx(p, vDist);
        if (mod(flags, 2.0) > 0.5 && vDist < 0.03) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `varying float vDist;
      void main() { vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;
        gl_FragColor = vec4(log2(max(vDist * 1000.0, 1.001)), 0.0, 0.0, 1.0); }`,
  });
  const depthBack = new THREE.ShaderMaterial({
    uniforms: du, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
    vertexShader: `${VS_POS} varying float vDist, vUp;
      void main() { vec3 p = decode(position); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vDist = -mv.z; vUp = p.y - cameraPosition.y; }`,
    fragmentShader: `varying float vDist; ${CUT} void main() { cutNear(vDist); gl_FragColor = vec4(log2(max(vDist * 1000.0, 1.001)), 0.0, 0.0, 1.0); }`,
  });

  const scene = new THREE.Scene();
  const points = new THREE.Group();
  const backing = new THREE.Mesh(bg, backMat); backing.frustumCulled = false;
  const depthScene = new THREE.Scene();
  const db = new THREE.Mesh(bg, depthBack); db.frustumCulled = false;
  depthScene.add(db);
  for (const tl of tiles) {
    tl.main = new THREE.Points(tl.g, pointsMat);
    tl.depth = new THREE.Points(tl.g, depthPts);
    points.add(tl.main); depthScene.add(tl.depth);
  }
  scene.add(backing, points);

  // Level of detail: each tile draws the prefix its screen size calls for (about one point per AREA px²), scaled so
  // the visible tiles together draw about BUDGET points; a frame-rate governor moves the budget (quality 0.35 to 2).
  const AREA = 6, NOMINAL = (T.size / head.vox) ** 2, BUDGET = 900_000;
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4();
  let quality = 1, drawnNow = 0, locked = false;
  function lod(camera, viewH) {
    camera.updateMatrixWorld();   // the pose may have just been set (walk, scrub, controls) without a render since
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    const k = viewH / (2 * Math.tan(camera.fov * Math.PI / 360));
    for (const tl of tiles) {
      const d = Math.max(0.02, camera.position.distanceTo(tl.c) - tl.r * 0.5);
      const px = tkm * k / d;
      tl.want = (px * px / AREA) / NOMINAL;
      tl.vis = frustum.intersectsSphere(tl.g.boundingSphere);
    }
    const count = (s) => tiles.reduce((a, tl) => a + (tl.vis ? Math.min(tl.n, Math.max(40, tl.want * s * tl.n)) : 0), 0);
    let lo = 0.05, hi = 50;   // solve the scale that spends the budget (bisection on a monotone count)
    for (let i = 0; i < 18; i++) { const m = Math.sqrt(lo * hi); if (count(m) > BUDGET * quality) hi = m; else lo = m; }
    const fdata = tileF.image.data;
    drawnNow = 0;
    for (const tl of tiles) {
      const f = Math.min(1, Math.max(0.01, tl.want * lo));
      const cnt = near.get(tl.t)?.ready ? 0 : Math.max(Math.min(tl.n, 40), Math.ceil(f * tl.n));
      tl.g.setDrawRange(0, cnt);
      fdata[tl.t] = Math.max(cnt, 1) / tl.n;
      if (tl.vis) drawnNow += cnt;
    }
    tileF.needsUpdate = true;
    // near-field tiles: about one point per 3 px², within their own budget of NEAR_BUDGET points
    let want = 0;
    for (const [t, nt] of near) {
      if (!nt.ready) continue;
      const tl = byT.get(t);
      const d = Math.max(0.01, camera.position.distanceTo(tl.c) - tl.r * 0.5);
      const px = tkm * k / d;
      nt.f = Math.min(1, Math.max(0.04, (px * px / 3) / NEAR_NOMINAL));
      if (tl.vis) want += nt.f * nt.n;
    }
    const scale = Math.min(1, NEAR_BUDGET * quality / Math.max(want, 1));
    for (const [t, nt] of near) {
      if (!nt.ready) continue;
      const cnt = Math.ceil(nt.f * scale * nt.n);
      nt.g.setDrawRange(0, cnt);
      if (byT.get(t).vis) drawnNow += cnt;
    }
  }
  const NEAR_BUDGET = 800_000;

  // ---- the near field: denser tiles along the walk, fetched as the eye comes near and dropped as it leaves ----
  const NEAR = head.near, NEAR_NOMINAL = (T.size / NEAR.vox) ** 2, NEAR_LOAD = 0.35, NEAR_DROP = 0.65;
  const byT = new Map(tiles.map((tl) => [tl.t, tl]));
  const near = new Map();
  const nu = { ...u, ptSize: { value: NEAR.vox * 1.25 / 1000 }, useF: { value: 0 } };
  const ndu = { ...du, ptSize: nu.ptSize, useF: nu.useF };
  const nearMat = new THREE.ShaderMaterial({ uniforms: nu, vertexShader: pointsMat.vertexShader, fragmentShader: pointsMat.fragmentShader });
  const nearDepthMat = new THREE.ShaderMaterial({ uniforms: ndu, vertexShader: depthPts.vertexShader, fragmentShader: depthPts.fragmentShader });
  let loading = 0;
  const nearIds = Object.keys(NEAR.tiles).map(Number);
  function nearField(camera) {
    for (const t of nearIds) {
      const tl = byT.get(t); if (!tl) continue;
      const d = camera.position.distanceTo(tl.c);
      const nt = near.get(t);
      if (!nt && d < NEAR_LOAD && loading < 4) {
        const rec = { ready: false, n: NEAR.tiles[t] };
        near.set(t, rec); loading++;
        fetch(XB + `assets/explore/day14-near/t${t}.bin`).then((r) => r.arrayBuffer()).then((buf) => {
          loading--;
          if (near.get(t) !== rec) return;
          const m = rec.n, g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Uint16Array(buf, 0, m * 3), 3, true));
          g.setAttribute('hag', new THREE.BufferAttribute(new Uint16Array(buf, m * 6, m), 1, false));
          g.setAttribute('inten', new THREE.BufferAttribute(new Uint8Array(buf, m * 8, m), 1, true));
          g.setAttribute('flags', new THREE.BufferAttribute(new Uint8Array(buf, m * 9, m), 1, false));
          g.boundingSphere = tl.g.boundingSphere.clone();
          rec.g = g; rec.main = new THREE.Points(g, nearMat); rec.depth = new THREE.Points(g, nearDepthMat);
          points.add(rec.main); depthScene.add(rec.depth);
          rec.ready = true; depthDirty = true;
        }).catch(() => { loading--; near.delete(t); });
      } else if (nt && nt.ready && d > NEAR_DROP) {
        points.remove(nt.main); depthScene.remove(nt.depth); nt.g.dispose(); near.delete(t); depthDirty = true;
      }
    }
  }

  const depthRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const edl = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: depthRT.texture }, texel: { value: new THREE.Vector2(1 / 4, 1 / 4) }, strength: { value: 0.35 }, radius: { value: 1.4 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tDepth; uniform vec2 texel; uniform float strength, radius; varying vec2 vUv;
      void main() {
        float d = textureLod(tDepth, vUv, 0.0).r;
        if (d <= 0.0) { gl_FragColor = vec4(1.0); return; }
        float s = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7853982;
          float dn = textureLod(tDepth, vUv + vec2(cos(a), sin(a)) * radius * texel, 0.0).r;
          // a very near occluder (log2 of 25 to 130 m) counts for less, so isolated sprites near the eye cast no halo
          s += dn > 0.0 ? max(0.0, d - dn) * (0.1 + 0.9 * smoothstep(4.6, 7.0, dn)) : 0.0;
        }
        float shade = exp(-s / 8.0 * 300.0 * strength);
        gl_FragColor = vec4(vec3(shade), 1.0);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
  }));
  edl.frustumCulled = false; edl.renderOrder = 5;   // after the points, before the iris portal (renderOrder 10)
  scene.add(edl);

  // ---- sky and haze ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { lo: { value: lin(HAZE) }, hi: { value: lin('#0b0e13') }, band: { value: lin('#5b6a82') } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 lo, hi, band; varying vec3 vD;
      void main(){ float e = vD.y; vec3 c = mix(lo, band, smoothstep(-0.02, 0.06, e) * (1.0 - smoothstep(0.06, 0.3, e)));
        c = mix(c, hi, smoothstep(0.1, 0.8, e)); gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // ---- places and the walk ----
  const km = (x, y, z) => new THREE.Vector3(x / 1000, z / 1000, -y / 1000);
  const labels = head.places.map((p) => ({ text: `${p.name} · ${p.mi} mi`, p: km(p.x, p.y, p.z + 25) }));
  const R = head.route;
  const smooth = (arr, w) => arr.map((_, i) => {
    let s = [0, 0, 0], k = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(arr.length - 1, i + w); j++) { s[0] += arr[j][0]; s[1] += arr[j][1]; s[2] += arr[j][2]; k++; }
    return s.map((v) => v / k);
  });
  const baseEye = smooth(R, 2).map(([x, y, z]) => km(x, y, z));
  const baseLook = smooth(R, 6).map(([x, y, z]) => km(x, y, z));
  const L = baseEye.length, stepM = 5;
  const at = (arr, f, out) => { const i = Math.max(0, Math.min(L - 1.001, f)), i0 = Math.floor(i); return out.copy(arr[i0]).lerp(arr[i0 + 1], i - i0); };

  const ctrls = () => ctx.controls ?? window.__explore?.controls ?? null;
  // hand the camera back to orbit around `look`, with no leftover damping momentum
  const handBack = () => {
    const c = ctrls(); if (!c) return;
    c.target.copy(look); c.enabled = true;
    const damp = c.enableDamping; c.enableDamping = false; c.update(); c.enableDamping = damp;
  };
  let isActive = false, walking = false, walkF = 0, walkEye = EYE_DEFAULT, speed = 25, lastMain = -1e9;   // speed: metres per second along the route
  const look = new THREE.Vector3(), eyeV = new THREE.Vector3();
  function poseAt(f, camera) {
    at(baseEye, f, eyeV); at(baseLook, Math.min(L - 1, f + 90 / stepM), look);
    eyeV.y += walkEye / 1000;
    look.y += Math.max(14, walkEye * 0.38) / 1000;
    camera.position.copy(eyeV); camera.lookAt(look);
  }
  const mileAt = (f) => (f * stepM / 1609.344);
  function hudWalk() {
    const b = $('d14-walk'), s = $('d14-prog'), m = $('d14-mile');
    if (b) b.textContent = walking ? 'Pause' : walkF > 0 ? 'Resume walk' : 'Walk the river';
    if (s && document.activeElement !== s) s.value = walkF / (L - 1);
    if (m) {
      const mi = mileAt(walkF), near = head.places.filter((p) => p.mi <= mi + 0.05).pop();
      m.textContent = `${mi.toFixed(2)} mi${near ? ' · past ' + near.name : ''}`;
    }
  }
  function stopWalk(hand = true) {
    if (!walking) return;
    walking = false;
    if (hand) handBack();
    hudWalk();
  }

  const modes = [['Height above river', 0], ['Intensity', 1], ['Class', 2]];
  const legend = () => {
    const m = u.mode.value;
    if (m === 0) return `${RAMP.map(([s, c]) => `<div class="row"><span class="sw" style="background:${c}"></span>${s} m above the river</div>`).join('')}
      <div class="row"><span class="sw" style="background:${VEG}"></span>Trees and shrubs (multi-return)</div>`;
    if (m === 1) return '<div class="hint">Return strength is stretched between the 2nd and 98th percentiles. Each flight strip has its own calibration, so seams show.</div>';
    return [['Ground', 2], ['Low vegetation', 3], ['Medium vegetation', 4], ['High vegetation', 5], ['Unclassified', 1], ['Water', 9], ['Bridge', 17]]
      .map(([t, c]) => `<div class="row"><span class="sw" style="background:${CLASS[c]}"></span>${t}</div>`).join('');
  };
  const sizeV = new THREE.Vector2(), keptClear = new THREE.Color();
  // the depth pass and level of detail are redone only when the eye, the target size, the quality or the near field change
  let dtAvg = 1 / 60, depthKey = '', depthDirty = true;
  const keyOf = (camera, w, h) => {
    const p = camera.position, q = camera.quaternion, e = camera.projectionMatrix.elements;
    return `${p.x},${p.y},${p.z},${q.x},${q.y},${q.z},${q.w},${e[0]},${e[5]},${e[10]},${w},${h},${quality}`;
  };

  const world = {
    id: 14, scene, sky, lineMats: [], labels, _dbg: { u, edl, depthScene, points, backing, get drawn() { return drawnNow; }, get nearTiles() { return [...near.values()].filter((t) => t.ready).length; }, get quality() { return quality; }, lockQuality(q) { quality = q; locked = q != null; } },
    near: 0.0005, far: 80, minDist: 0.02, maxDist: 14,
    view: { look: km(790, 1950, head.floor[195]), pos: km(800, 350, head.floor[35] + 2300) },
    enter() { isActive = true; },
    // the explorer calls this before any glide or flight: end playback and stop posing the camera, so the caller owns
    // it; whether this world is still on screen is read from the camera on its next render
    stop() { walking = false; pendingPose = false; hudWalk(); },
    update(dt) {
      if (performance.now() - lastMain < 250 && dt > 0 && !locked) {   // hold 60 fps on a smoothed frame time
        dtAvg += (dt - dtAvg) * 0.15;
        if (dtAvg > 1 / 55) quality = Math.max(0.35, quality * 0.96);
        else if (dtAvg < 1 / 59) quality = Math.min(1.4, quality * 1.02);
      }
      if (!walking) return;
      walkF += speed * dt / stepM;
      if (walkF >= L - 1) { walkF = L - 1; stopWalk(); }
      hudWalk();
    },
    beforeRender(camera, renderer, wpx, hpx) {
      if (isActive && walking) {
        poseAt(walkF, camera);
        const c = ctrls(); if (c) { c.enabled = false; c.target.copy(look); }
      }
      if (!wpx || !hpx) { renderer.getDrawingBufferSize(sizeV); wpx = sizeV.x; hpx = sizeV.y; }   // size of the target being drawn
      const hw = Math.ceil(wpx / 2), hh = Math.ceil(hpx / 2);
      if (depthRT.width !== hw || depthRT.height !== hh) depthRT.setSize(hw, hh);
      u.viewH.value = hpx; du.viewH.value = hh;
      edl.material.uniforms.texel.value.set(1 / hw, 1 / hh);
      if (isActive) nearField(camera);
      const key = keyOf(camera, wpx, hpx);
      if (key === depthKey && !depthDirty) return;
      depthKey = key; depthDirty = false;
      lod(camera, hpx);
      const cc = renderer.getClearColor(keptClear), ca = renderer.getClearAlpha();
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(depthRT);
      renderer.clear();
      renderer.render(depthScene, camera);
      renderer.setClearColor(cc, ca);
    },
    panel: () => `<div style="background:rgba(11,15,28,.78);margin:-12px;padding:12px;border-radius:4px"><h4>Points</h4>
      <div class="row"><span class="big">108.8M</span><span>lidar points in this 1 by 1.9 mi block (noise removed)</span></div>
      <div class="row"><span class="big" style="font-size:24px">51.5M</span><span>on the card, thinned where flight strips overlap</span></div>
      <div class="row"><span class="big" style="font-size:24px">${(n / 1e6).toFixed(1)}M</span><span>loaded here (first of those points in each ${head.vox} m cube)</span></div>
      <h4 style="margin-top:10px">Color</h4>
      <div class="row">${modes.map(([t, m]) => `<button data-m="${m}" class="${u.mode.value === m ? 'on' : ''}">${t}</button>`).join('')}</div>
      ${legend()}
      <h4 style="margin-top:10px">Walk the Narrows</h4>
      <div class="row" style="justify-content:space-between"><button id="d14-walk">Walk the river</button><span id="d14-mile"></span></div>
      <input id="d14-prog" type="range" min="0" max="1" step="0.0005" value="0">
      <div class="row">Height <input id="d14-eye" type="range" min="35" max="180" step="1" value="${walkEye}" style="flex:1"><span id="d14-eyev">${walkEye} m</span></div>
      <div class="hint">The walk runs from the Temple of Sinawava up the Riverside Walk and river to Orderville Canyon. That route measures ${head.route_mi.toFixed(1)} mi in OpenStreetMap. The camera glides ${walkEye} m above the river and hides nearby trees within 48 m. Terrain uses true scale with no vertical exaggeration. Detail adjusts with distance, drawing about 0.9 million points at once.</div>
      <div class="credit">Lidar: USGS 3DEP, UT_ZionNP_QL2_2016 · DEM: USGS 3DEP 1 m · Route and names: GNIS, © OpenStreetMap contributors.</div></div>`,
    bind() {
      document.querySelectorAll('#panel button[data-m]').forEach((b) => { b.onclick = () => { u.mode.value = +b.dataset.m; rebind(); }; });
      $('d14-walk').onclick = () => {
        if (walking) { stopWalk(); return; }
        if (walkF >= L - 1) walkF = 0;
        walking = true; hudWalk();
      };
      $('d14-prog').oninput = (e) => { walkF = +e.target.value * (L - 1); if (!walking) pendingPose = true; hudWalk(); };
      $('d14-eye').oninput = (e) => {
        walkEye = +e.target.value;
        const ev = $('d14-eyev'); if (ev) ev.textContent = `${walkEye} m`;
        if (!walking) pendingPose = true;
      };
      hudWalk();
    },
  };
  // a single walk pose for scrubbing while paused, applied on the next render; orbit then pivots on the look point
  let pendingPose = false;
  const br = world.beforeRender;
  world.beforeRender = (camera, renderer, wpx, hpx) => {
    // this world is "active" while the explorer's own camera draws it, not a portal's camera looking in
    const main = ctx.controls ? camera === ctx.controls.object : isActive;
    if (main) lastMain = performance.now();
    isActive = main;
    if (pendingPose && main) {
      poseAt(walkF, camera); pendingPose = false;
      handBack();
    }
    br(camera, renderer, wpx, hpx);
  };
  function rebind() { const p = $('panel'); if (p) { p.innerHTML = world.panel(); world.bind(); } }
  // Standing gate back to Day 5 on the canyon floor at the Temple of Sinawava start of the walk.
  const [gx, gy, gz] = R[0];
  world.gates = [
    { pos: km(gx, gy, gz + 30), to: 5, label: "Canyon Overlook, Day 5", size: 60 / 1000 },
  ];
  return world;
}
