// Day 13: drive times to Utah's five national parks, as a flood. Each park's drive minutes sit on a 1 km grid
// (assets/explore/day13.*, from the posted map's own 15-minute rings); a sheet laid on the terrain mesh reads them per
// pixel and shows only what lies within the slider's minutes, so time pours outward from the visitor centres. By default
// each place is coloured by how many parks it reaches in that time (the card's ramp); one park can be swept alone.

// The terrain's Albers (GRS80), forward, for GNIS place coordinates: Snyder, Map Projections (1987), eqs. 14-12 to 14-15.
function albers(proj) {
  const P = Object.fromEntries(proj.split(' ').filter((s) => s.includes('=')).map((s) => s.replace('+', '').split('=')));
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2), r = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const q = (p) => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); };
  const p1 = +P.lat_1 * r, p2 = +P.lat_2 * r, p0 = +P.lat_0 * r, l0 = +P.lon_0 * r;
  const n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)), C = m(p1) ** 2 + n * q(p1);
  const rho0 = a * Math.sqrt(C - n * q(p0)) / n;
  return (lon, lat) => {
    const rho = a * Math.sqrt(C - n * q(lat * r)) / n, th = n * (lon * r - l0);
    return [rho * Math.sin(th) / 1000, (rho0 - rho * Math.cos(th)) / 1000];
  };
}

// Known GNIS populated places in and around Utah's five-park drive-time footprint (name, lat, lon, priority: 0 major, 1 town).
const GNIS_PLACES = [
  ['Salt Lake City', 40.7608, -111.8910, 0],
  ['Provo', 40.2338, -111.6585, 0],
  ['Ogden', 41.2230, -111.9738, 0],
  ['St. George', 37.0965, -113.5684, 0],
  ['Cedar City', 37.6775, -113.0619, 0],
  ['Logan', 41.7370, -111.8338, 0],
  ['Moab', 38.5733, -109.5498, 0],
  ['Richfield', 38.7725, -112.0841, 0],
  ['Price', 39.5994, -110.8107, 0],
  ['Vernal', 40.4555, -109.5287, 0],
  ['Grand Junction', 39.0639, -108.5506, 0],
  ['Page', 36.9147, -111.4558, 0],
  ['Park City', 40.6461, -111.4980, 1],
  ['Heber City', 40.5070, -111.4133, 1],
  ['Tooele', 40.5308, -112.2983, 1],
  ['Nephi', 39.7102, -111.8363, 1],
  ['Delta', 39.3522, -112.5772, 1],
  ['Ephraim', 39.3597, -111.5863, 1],
  ['Fillmore', 38.9688, -112.3235, 1],
  ['Beaver', 38.2769, -112.6411, 1],
  ['Green River', 38.9953, -110.1618, 1],
  ['Torrey', 38.2989, -111.4188, 1],
  ['Hanksville', 38.3730, -110.7140, 1],
  ['Escalante', 37.7703, -111.6021, 1],
  ['Panguitch', 37.8228, -112.4358, 1],
  ['Kanab', 37.0475, -112.5263, 1],
  ['Springdale', 37.1889, -112.9986, 1],
  ['Hurricane', 37.1753, -113.2899, 1],
  ['Monticello', 37.8711, -109.3429, 1],
  ['Blanding', 37.6242, -109.4782, 1],
  ['Roosevelt', 40.2994, -109.9888, 1],
  ['Mesquite', 36.8055, -114.0672, 1],
];

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day13.json", "assets/explore/day13.bin"];

export default async function build(ctx) {
  const { THREE, makeWorld, draped, surf, look, viewOf, json, terrain, grid, $ } = ctx;
  const meta = await json(XB + 'assets/explore/day13.json');
  const raw = new Uint8Array(await ctx.buffer('assets/explore/day13.bin'));
  const { w, h, parks } = meta, n = w * h, SCALE = meta.scale_min;
  const plane = (k) => raw.subarray(k * n, (k + 1) * n);

  const world = makeWorld({ id: 13, sky: 'night', tint: [0.52, 0.55, 0.62], sat: 0.35, fog: 0.0005 });

  // ---- the minutes, as two textures (four parks in one, the fifth in the other), read cell by cell ----
  // Never filtered: 255 means beyond five hours, not 3,825 minutes, so cells are compared with the slider first and only
  // the resulting coverage is blended (the edge then falls on the cell boundary, where the hover's lookup puts it).
  const texOf = (ks) => {
    const data = new Uint8Array(n * 4);
    ks.forEach((k, j) => { const p = plane(k); for (let i = 0; i < n; i++) data[i * 4 + j] = p[i]; });
    for (let j = ks.length; j < 4; j++) for (let i = 0; i < n; i++) data[i * 4 + j] = 255;
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  };
  const tA = texOf([0, 1, 2, 3]), tB = texOf([4]);

  // ---- a sheet on the same 2 km vertices and triangles as the terrain mesh, over the grid's extent ----
  const [tx0, , , ty1] = terrain.te.map((v) => v / 1000);
  const { cols: gc, step } = grid;
  const gx0 = tx0 + terrain.res / 2000, gz0 = -(ty1 - terrain.res / 2000);
  const hv = world.hv;
  const c0 = Math.max(0, Math.ceil((meta.x0 - gx0) / step)), c1 = Math.min(gc - 1, Math.floor((meta.x0 + w * meta.res - gx0) / step));
  const r0 = Math.max(0, Math.ceil((-meta.ytop - gz0) / step)), r1 = Math.floor((-(meta.ytop - h * meta.res) - gz0) / step);
  const nc = c1 - c0 + 1, nr = r1 - r0 + 1;
  const pos = new Float32Array(nc * nr * 3);
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    const i = r * nc + c, gi = (r + r0) * gc + (c + c0);
    pos[i * 3] = gx0 + (c + c0) * step; pos[i * 3 + 1] = hv[gi]; pos[i * 3 + 2] = gz0 + (r + r0) * step;
  }
  const idx = new Uint32Array((nc - 1) * (nr - 1) * 6);
  let q = 0;
  for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
    const a = r * nc + c, b = (r + 1) * nc + c, cc = (r + 1) * nc + c + 1, d = r * nc + c + 1;
    idx.set([a, b, d, b, cc, d], q); q += 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const col = (c) => new THREE.Color(c);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    tA: { value: tA }, tB: { value: tB }, M: { value: 270 }, sel: { value: -1 }, time: { value: 0 }, flash: { value: 0 },
    rect: { value: new THREE.Vector4(meta.x0, meta.ytop, w * meta.res, h * meta.res) },
    K: { value: meta.K.map(col) }, P: { value: parks.map((p) => col(meta.colors[p])) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: `#include <fog_pars_vertex>
      varying vec2 vXZ; varying vec3 vN;
      void main() {
        vXZ = position.xz; vN = normal;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D tA, tB; uniform vec4 rect; uniform float M, sel, time, flash; uniform vec3 K[5], P[5];
      varying vec2 vXZ; varying vec3 vN;
      vec3 ramp(float i) { return i < 1.5 ? K[0] : i < 2.5 ? K[1] : i < 3.5 ? K[2] : i < 4.5 ? K[3] : K[4]; }
      // One cell's ring for every park: its upper edge in minutes, or -1 beyond five hours.
      void cellMinutes(ivec2 p, out float m[5]) {
        p = clamp(p, ivec2(0), textureSize(tA, 0) - 1);
        vec4 a = texelFetch(tA, p, 0) * 255.0; float b = texelFetch(tB, p, 0).r * 255.0;
        float v[5]; v[0] = a.r; v[1] = a.g; v[2] = a.b; v[3] = a.a; v[4] = b;
        for (int k = 0; k < 5; k++) m[k] = v[k] > 254.5 ? -1.0 : floor(v[k] + 0.5) * 15.0;
      }
      float sharpen(float cov) { float fw = max(fwidth(cov), 1e-3); return smoothstep(0.5 - fw, 0.5 + fw, cov); }
      void main() {
        vec2 uv = vec2((vXZ.x - rect.x) / rect.z, (rect.y + vXZ.y) / rect.w);
        vec2 g = uv * vec2(textureSize(tA, 0)) - 0.5;
        ivec2 i0 = ivec2(floor(g)); vec2 f = fract(g);
        float m00[5], m10[5], m01[5], m11[5];
        cellMinutes(i0, m00); cellMinutes(i0 + ivec2(1, 0), m10); cellMinutes(i0 + ivec2(0, 1), m01); cellMinutes(i0 + ivec2(1, 1), m11);
        vec4 wts = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
        // the nearest cell, for the discrete ring colour and the flash's fade
        float mn[5];
        cellMinutes(ivec2(floor(g + 0.5)), mn);
        float count = 0.0; vec3 front = vec3(0.0); float glow = 0.0;
        for (int k = 0; k < 5; k++) {
          if (sel > -0.5 && float(k) != sel) continue;
          // reached within M: each cell decides, then the four decisions are blended and sharpened
          vec4 inC = vec4(m00[k] >= 0.0 && m00[k] <= M ? 1.0 : 0.0, m10[k] >= 0.0 && m10[k] <= M ? 1.0 : 0.0,
                          m01[k] >= 0.0 && m01[k] <= M ? 1.0 : 0.0, m11[k] >= 0.0 && m11[k] <= M ? 1.0 : 0.0);
          float inside = sharpen(dot(inC, wts));
          count += inside;
          // the ring just reached flashes in its park's colour while time runs, fading as the next ones arrive
          float fresh = mn[k] >= 0.0 ? 1.0 - smoothstep(0.0, 22.0, M - mn[k]) : 0.0;
          float fl = inside * fresh * flash;
          front += P[k] * fl; glow += fl;
        }
        vec4 c;
        if (sel < -0.5) {
          float i0 = floor(count), fr = count - i0;
          vec4 lo = i0 < 0.5 ? vec4(K[0], 0.0) : vec4(ramp(i0), 0.84);
          vec4 hi = vec4(ramp(i0 + 1.0), 0.84);
          c = mix(lo, hi, fr);
        } else {
          int k = int(sel + 0.5);
          float mk = k == 0 ? mn[0] : k == 1 ? mn[1] : k == 2 ? mn[2] : k == 3 ? mn[3] : mn[4];
          vec3 pc = k == 0 ? P[0] : k == 1 ? P[1] : k == 2 ? P[2] : k == 3 ? P[3] : P[4];
          float band = floor(clamp(mk, 0.0, 300.0) / 15.0 + 0.001) / 20.0;
          c = vec4(mix(pc, K[0] * 0.8, smoothstep(0.0, 1.0, band)), 0.86 * count);
        }
        c.rgb = mix(c.rgb, front / max(glow, 1e-3) * 1.25, clamp(glow, 0.0, 1.0) * 0.7);
        c.a = max(c.a, clamp(glow, 0.0, 1.0) * 0.9);
        // light from the northwest, so the ranges show through the color
        c.rgb *= mix(0.42, 1.3, smoothstep(0.15, 1.0, dot(normalize(vN), normalize(vec3(-0.62, 0.62, -0.48)))));
        if (c.a < 0.004) discard;
        gl_FragColor = c;
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sheet = new THREE.Mesh(geo, mat);
  sheet.renderOrder = 2;
  world.scene.add(sheet);

  // ---- park outlines, visitor centres and their names ----
  const tone = (c) => '#' + col(c).multiplyScalar(0.65).add(new THREE.Color(0.35, 0.35, 0.35)).getHexString();
  for (const p of parks) draped(world, meta.outlines[p], { color: meta.colors[p], px: 2.2, lift: 0.08, maxStep: 0.6 });
  const label = (text, color) => {
    const cv = document.createElement('canvas'), g = cv.getContext('2d'), fs = 44;
    g.font = `700 ${fs}px Bahn, "Segoe UI", sans-serif`;
    cv.width = Math.ceil(g.measureText(text).width) + 40; cv.height = fs + 30;
    g.font = `700 ${fs}px Bahn, "Segoe UI", sans-serif`; g.textBaseline = 'middle';
    g.lineWidth = 9; g.strokeStyle = 'rgba(11,14,19,0.92)'; g.strokeText(text, 20, cv.height / 2);
    g.fillStyle = color; g.fillText(text, 20, cv.height / 2);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, sizeAttenuation: false }));
    s.center.set(-0.08, 0.5); s.renderOrder = 20;
    s.scale.set(0.017 * cv.width / cv.height, 0.017, 1);
    return s;
  };
  const dots = [];
  for (const o of meta.origins) {
    const x = o.xy[0], z = -o.xy[1], y = surf(hv, x, z);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({ color: meta.colors[o.park] }));
    dot.position.set(x, y + 1.2, z); dot.renderOrder = 19;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 30, 8, 1, true).translate(0, 15, 0),
      new THREE.MeshBasicMaterial({ color: meta.colors[o.park], transparent: true, opacity: 0.55, depthWrite: false }));
    beam.position.set(x, y, z);
    const s = label(o.park, tone(meta.colors[o.park]));
    s.position.set(x, y + 3, z);
    world.scene.add(dot, beam, s);
    dots.push({ dot, base: y });
  }

  // ---- known GNIS cities and gateway towns: subtle terrain markers + priority-ordered labels ----
  const toAlbers = albers(terrain.proj);
  const places = GNIS_PLACES.map(([name, lat, lon, prio]) => {
    const [x, y] = toAlbers(lon, lat);
    const z = -y, gy = surf(hv, x, z);
    return { name, x, z, y: gy, prio };
  });
  {
    const tm4 = new THREE.Matrix4(), tq = new THREE.Quaternion(), tv = new THREE.Vector3(), ts = new THREE.Vector3();
    const townDots = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f4efe6', transparent: true, opacity: 0.9, depthWrite: false }), places.length);
    const townRings = new THREE.InstancedMesh(new THREE.RingGeometry(1.3, 1.85, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#0b0f1c', transparent: true, opacity: 0.85, depthWrite: false }), places.length);
    places.forEach((pl, i) => {
      const r = pl.prio === 0 ? 2.4 : 1.65;
      townDots.setMatrixAt(i, tm4.compose(tv.set(pl.x, pl.y + 0.55, pl.z), tq, ts.set(r, 1, r)));
      townRings.setMatrixAt(i, tm4.compose(tv.set(pl.x, pl.y + 0.50, pl.z), tq, ts.set(r, 1, r)));
    });
    townRings.renderOrder = 14; townDots.renderOrder = 15;
    world.scene.add(townRings, townDots);
  }
  world.labelRange = 2200;
  world.labels = places.map((pl) => ({
    text: pl.name,
    prio: pl.prio,
    // Keep gateway towns sitting right beside park visitor centers from overlapping the park sprites at statewide zoom
    maxDist: pl.name === 'Moab' || pl.name === 'Springdale' ? 520 : undefined,
    p: new THREE.Vector3(pl.x, pl.y + 2.2, pl.z),
  }));

  // ---- time: the slider, Play, and the share of Utahns it covers ----
  let M = 270, playing = 0, sel = -1;
  const fmtMin = (m) => { m = Math.round(m); const hh = Math.floor(m / 60), mm = m % 60; return hh ? `${hh} h${mm ? ` ${mm} min` : ''}` : `${mm} min`; };
  const shareAt = (m) => { const s = Math.floor(m / 15) * 15; return s < 15 ? [0, 0, 0, 0, 0] : meta.shares[String(Math.min(s, 300))]; };
  const pct = (v) => (v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0) + '%';
  function readout() {
    const s = shareAt(M), m15 = Math.min(300, Math.floor(M / 15) * 15);
    const el = (id) => $(id);
    if (el('d13-min')) el('d13-min').textContent = fmtMin(M);
    if (el('d13-slider') && document.activeElement !== el('d13-slider')) el('d13-slider').value = M;
    if (el('d13-share')) el('d13-share').innerHTML = m15 < 15 ? 'Under 15 minutes from each visitor center, no blocks are counted yet.'
      : `Within ${fmtMin(m15)}, <b>${pct(s[4])}</b> of Utahns can reach all five parks, and <b>${pct(s[0])}</b> can reach at least one.`;
  }
  // explore.js keys its hover cache on pickRev, so a still pointer's tooltip follows the slider and the park buttons
  world.pickRev = 0;
  function setM(v) { const nv = Math.max(0, Math.min(300, v)); if (nv !== M) world.pickRev++; M = nv; uniforms.M.value = M; readout(); }
  const setSel = (k) => { sel = k; uniforms.sel.value = k; world.pickRev++; };
  world.enter = () => { setM(0); playing = 0.001; };
  world.stop = () => { playing = 0; };
  world.update = (dt) => {
    uniforms.time.value += dt;
    uniforms.flash.value += ((playing > 0 ? 1 : 0) - uniforms.flash.value) * (1 - Math.exp(-dt * (playing > 0 ? 6 : 1.2)));
    if (playing > 0) {
      playing += dt;
      const v = Math.min(270, Math.max(0, (playing - 0.6) * 30));   // 30 drive-minutes a second, then rest on the card's 4 h 30
      setM(v);
      if (v >= 270) playing = 0;
    }
    for (const d of dots) d.dot.scale.setScalar(1 + 0.25 * Math.sin(uniforms.time.value * 3));
  };
  world.view = viewOf(look(50, -135), 900, 0.92);
  world.minDist = 20; world.maxDist = 3000;

  const legend = () => sel < 0
    ? `<h4>Parks each place can reach in that time</h4><div class="row" style="gap:3px">
        <span class="sw" style="width:34px;border:1px solid #444;background:transparent"></span>${meta.K.map((c) => `<span class="sw" style="width:34px;background:${c}"></span>`).join('')}</div>
        <div class="row" style="gap:3px;font-size:11px;opacity:.8">${['0', '1', '2', '3', '4', 'All 5'].map((t) => `<span style="width:37px;text-align:center">${t}</span>`).join('')}</div>`
    : `<h4>${parks[sel]}: drive time, 15-minute rings</h4><div class="hint">Nearer rings are brighter. The moving edge shows the slider time.</div>`;
  world.panel = () => `<h4>Drive time from the visitor centers</h4>
    <div class="row" style="justify-content:space-between"><span class="big" id="d13-min"></span><button id="d13-play">Play</button></div>
    <input id="d13-slider" type="range" min="0" max="300" step="1" value="${M}">
    <div class="hint" id="d13-share" style="margin:4px 0 10px"></div>
    <div class="row" style="flex-wrap:wrap;gap:4px"><button id="d13-all" class="${sel < 0 ? 'on' : ''}">All five</button>${parks.map((p, k) =>
      `<button data-k="${k}" class="${sel === k ? 'on' : ''}" style="border-color:${meta.colors[p]}">${p}</button>`).join('')}</div>
    <div style="margin-top:10px">${legend()}</div>
    <div class="hint">Times are rounded up to 15 minutes and stop at five hours.</div>
    <div class="credit">Drive times: ArcGIS Online Service Area, solved Nov 5, 2026, to each park's main visitor center · 2020 Census blocks (${meta.population.toLocaleString('en-US')} people) · NPS park boundaries · Place names: GNIS.</div>`;
  const repaint = () => { const p = $('panel'); if (p) { p.innerHTML = world.panel(); world.bind(); } };
  world.bind = () => {
    $('d13-slider').oninput = (e) => { playing = 0; setM(+e.target.value); };
    $('d13-play').onclick = () => { playing = 0.001; };
    $('d13-all').onclick = () => { setSel(-1); repaint(); };
    for (const b of document.querySelectorAll('#panel button[data-k]')) b.onclick = () => { setSel(+b.dataset.k); repaint(); };
    readout();
  };

  // ---- hover: walk the pointer's ray down to the terrain, then read every park's minutes there ----
  const minutesAt = (x, z) => {
    const c = Math.floor((x - meta.x0) / meta.res), r = Math.floor((meta.ytop + z) / meta.res);
    if (c < 0 || r < 0 || c >= w || r >= h) return null;
    return parks.map((_, k) => plane(k)[r * w + c]);
  };
  const p = new THREE.Vector3();
  world.pick = (ray) => {
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = 0, hit = false, dt = 2;
    for (let i = 0; i < 4000 && t < 6000; i++) {
      p.copy(o).addScaledVector(d, t);
      const gy = surf(hv, p.x, p.z);
      if (p.y <= gy) { hit = true; break; }
      dt = Math.max(0.5, (p.y - gy) * 0.5); t += dt;
    }
    if (!hit) return null;
    const v = minutesAt(p.x, p.z);
    if (!v || v.every((x) => x === meta.beyond)) return null;
    const within = v.filter((x) => x !== meta.beyond && x * SCALE <= M).length;
    let nearPlace = null, nearD2 = 14 * 14;
    for (const pl of places) {
      const d2 = (pl.x - p.x) ** 2 + (pl.z - p.z) ** 2;
      if (d2 < nearD2) { nearD2 = d2; nearPlace = pl; }
    }
    const head = nearPlace ? `<b>${nearPlace.name}</b> · ${within} of 5 parks within ${fmtMin(M)}` : `<b>${within} of 5 parks</b> within ${fmtMin(M)}`;
    return `${head}<br>` + parks.map((name, k) =>
      `<span style="color:${tone(meta.colors[name])}">${name}</span> ${v[k] === meta.beyond ? 'over 5 h' : 'within ' + fmtMin(v[k] * SCALE)}`).join('<br>');
  };
  return world;
}
