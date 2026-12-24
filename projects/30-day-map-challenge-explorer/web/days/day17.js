// Day 17, Light and dark: the Left Fork of North Creek at true scale, lit by the sun of November 12, 2026.
// Terrain, photo positions and the GPS track are the standalone scene's files. Shadows are computed here from the
// terrain; the walker's sun or shade is read from the posted chart (assets/explore/day17.json).

const SCENE = "/notes/left-fork-light-and-dark/3d/";
const FT = 3.28084, MI = 1609.344;
const LAT = 37.30, LON = -113.06;
const GRID_TURN = 1.25;   // degrees from a true bearing to a bearing on the terrain grid, fitted to the photo positions
const EYE = 1.7;
const T0 = 7.5 * 60, T1 = 16.75 * 60, START = 10 * 60;
const SUN_C = "#e0813f", SHADE_C = "#453b60";
const PHOTOS = ["IMG_8380", "IMG_8399", "_DSC9776", "IMG_8422", "IMG_8431"];

// NOAA solar position, apparent elevation and true azimuth in degrees, for a minute of the day in MST.
export function sunPosition(minutes) {
  const rad = Math.PI / 180;
  const n = Date.UTC(2026, 10, 12, 7, minutes) / 86400000 - 10957.5;
  const g = (357.528 + 0.9856003 * n) * rad;
  const lam = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 4e-7 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const h = ((18.697374558 + 24.06570982441908 * n) * 15 + LON) * rad - ra;
  const la = LAT * rad;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h)) / rad;
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(h)) / rad;
  const lift = el > -1 ? 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * rad) / 60 : 0;
  return { el: el + lift, az: (az + 360) % 360 };
}

// For each cell, how far (metres) the terrain's shadow stands above the ground: a sweep away from the sun that
// carries the highest sight line along. Positive is shade.
export function shadowDepth(H, cols, rows, step, sun, out = new Float32Array(cols * rows)) {
  if (sun.el <= 0) return out.fill(1000);
  const a = (sun.az + GRID_TURN) * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a);
  const major = Math.abs(ux) >= Math.abs(uy);
  const nA = major ? cols : rows, nB = major ? rows : cols, sA = major ? 1 : cols, sB = major ? cols : 1;
  const toward = Math.sign(major ? ux : uy), slide = (major ? uy / Math.abs(ux) : ux / Math.abs(uy));
  const drop = step * Math.hypot(1, slide) * Math.tan(sun.el * Math.PI / 180);
  let prev = new Float32Array(nB).fill(-1e9), next = new Float32Array(nB);
  for (let i = 0; i < nA; i++) {
    const at = toward > 0 ? nA - 1 - i : i;
    for (let j = 0; j < nB; j++) {
      const k = at * sA + j * sB;
      let ceil = -1e9;
      if (i > 0) {
        const p = Math.min(nB - 1, Math.max(0, j + slide)), p0 = Math.floor(p), f = p - p0;
        ceil = (f ? prev[p0] * (1 - f) + prev[p0 + 1] * f : prev[p0]) - drop;
      }
      out[k] = ceil - H[k];
      next[j] = Math.max(H[k], ceil);
    }
    [prev, next] = [next, prev];
  }
  return out;
}

// Height above the mean of the surrounding square of cells (metres): below zero in a canyon.
function relief(H, cols, rows, r) {
  const sum = new Float64Array((cols + 1) * (rows + 1)), w = cols + 1;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    sum[(y + 1) * w + x + 1] = H[y * cols + x] + sum[y * w + x + 1] + sum[(y + 1) * w + x] - sum[y * w + x];
  }
  return H.map((h, i) => {
    const x = i % cols, y = (i - x) / cols;
    const a = Math.max(0, x - r), b = Math.min(cols, x + r + 1), c = Math.max(0, y - r), d = Math.min(rows, y + r + 1);
    return h - (sum[d * w + b] - sum[c * w + b] - sum[d * w + a] + sum[c * w + a]) / ((b - a) * (d - c));
  });
}

const clock = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;
const compass = (az) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];

export default async function build(ctx) {
  const { THREE, $, json, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const image = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + " " + r.status);
    return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  };
  const [data, mine, legsData, media, hbmp, albedo] = await Promise.all([
    json(SCENE + "data.json"), json(XB + "assets/explore/day17.json"), json("/assets/data/day-17-left-fork-light.json"),
    json(SCENE + "media.json"), image(SCENE + "terrain.png"), new THREE.TextureLoader().loadAsync(SCENE + "albedo.jpg"),
  ]);

  // ---- heights in metres above the grid's base; row 0 is north ----
  const G = data.grid, C = G.cols, R = G.rows, S = G.step, W = G.width, D = G.depth;
  const cv = document.createElement("canvas"); cv.width = C; cv.height = R;
  const c2d = cv.getContext("2d", { willReadFrequently: true }); c2d.drawImage(hbmp, 0, 0);
  const px = c2d.getImageData(0, 0, C, R).data;
  const H = new Float32Array(C * R);
  for (let i = 0; i < H.length; i++) H[i] = (px[4 * i] << 8 | px[4 * i + 1]) * G.scale;
  const hAt = (x, y) => {   // x east, y south, metres
    const c = Math.min(Math.max(x / S - 0.5, 0), C - 1.001), r = Math.min(Math.max(y / S - 0.5, 0), R - 1.001);
    const c0 = c | 0, r0 = r | 0, fc = c - c0, fr = r - r0, i = r0 * C + c0;
    return H[i] * (1 - fc) * (1 - fr) + H[i + 1] * fc * (1 - fr) + H[i + C] * (1 - fc) * fr + H[i + C + 1] * fc * fr;
  };
  // world units are kilometres at true scale, x east, z south, centred on the grid
  const V = (x, y, lift = 0) => new THREE.Vector3((x - W / 2) / 1000, (hAt(x, y) + lift) / 1000, (y - D / 2) / 1000);
  const surf = (X, Z) => hAt(X * 1000 + W / 2, Z * 1000 + D / 2) / 1000;

  // ---- terrain tiles, with side walls so the block reads as a model ----
  const depth = new Float32Array(C * R);
  const half = new Uint16Array(C * R);
  const shadeTex = new THREE.DataTexture(half, C, R, THREE.RedFormat, THREE.HalfFloatType);
  shadeTex.magFilter = shadeTex.minFilter = THREE.LinearFilter;
  albedo.colorSpace = THREE.SRGBColorSpace; albedo.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
  const uniforms = {
    shade: { value: shadeTex }, albedo: { value: albedo }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunUp: { value: 1 }, natural: { value: 0 }, sunC: { value: new THREE.Color(SUN_C) }, shadeC: { value: new THREE.Color(SHADE_C) },
  };
  const ground = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float bowl;
      varying vec2 vUv; varying vec3 vN; varying float vH, vBowl;
      void main() { vUv = uv; vN = normal; vH = position.y * 1000.0; vBowl = bowl; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D shade, albedo; uniform vec3 sunDir, sunC, shadeC; uniform float sunUp, natural;
      varying vec2 vUv; varying vec3 vN; varying float vH, vBowl;
      void main() {
        vec3 n = normalize(vN);
        float nl = dot(n, sunDir);
        float lit = sunUp * (1.0 - smoothstep(-1.0, 2.0, texture2D(shade, vUv).r)) * smoothstep(-0.02, 0.06, nl);
        float hill = dot(n, normalize(vec3(-0.6, 0.55, -0.58)));   // a fixed north-west light keeps relief in the shade
        vec3 tex = texture2D(albedo, vec2(vUv.x, 1.0 - vUv.y)).rgb;
        float grain = 0.86 + 0.7 * dot(tex, vec3(0.2126, 0.7152, 0.0722));
        // low ground darkens and high ground lifts, so the canyon reads from above; a contour every 40 m (131 ft)
        float open = clamp(0.94 + vBowl / 150.0, 0.34, 1.2);
        float line = 1.0 - 0.16 * (1.0 - smoothstep(0.4, 1.4, abs(fract(vH / 40.0 + 0.5) - 0.5) / fwidth(vH / 40.0)));
        vec3 card = mix(shadeC * (0.3 + 1.0 * max(hill, 0.0)), sunC * (0.08 + 1.2 * pow(max(nl, 0.0), 1.25)), lit) * grain * open * line;
        vec3 sky = vec3(0.16, 0.2, 0.31) * (0.55 + 0.45 * n.y) + vec3(0.09, 0.07, 0.06) * max(hill, 0.0);
        vec3 real = tex * (sky * 1.15 + vec3(1.9, 1.6, 1.25) * lit * max(nl, 0.0)) * mix(1.0, open, 0.7);
        gl_FragColor = vec4(mix(card, real, natural), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const scene = new THREE.Scene();
  {
    const full = new THREE.BufferGeometry();
    const pos = new Float32Array(C * R * 3);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      pos.set([((c + 0.5) * S - W / 2) / 1000, H[r * C + c] / 1000, ((r + 0.5) * S - D / 2) / 1000], 3 * (r * C + c));
    }
    const idx = new Uint32Array((C - 1) * (R - 1) * 6);
    for (let r = 0, k = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++, k += 6) {
      const a = r * C + c, b = a + 1, d = a + C;
      idx.set([a, d, b, b, d, d + 1], k);
    }
    full.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    full.setIndex(new THREE.BufferAttribute(idx, 1));
    full.computeVertexNormals();
    const bowl = relief(H, C, R, Math.round(260 / S));
    const nor = full.attributes.normal.array;
    const N = 6, tw = Math.ceil((C - 1) / N), th = Math.ceil((R - 1) / N);
    for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
      const c0 = tx * tw, r0 = ty * th, nc = Math.min(C - 1, c0 + tw) - c0 + 1, nr = Math.min(R - 1, r0 + th) - r0 + 1;
      const p = new Float32Array(nc * nr * 3), nn = new Float32Array(nc * nr * 3), uv = new Float32Array(nc * nr * 2), bb = new Float32Array(nc * nr);
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        const i = r * nc + c, j = (r0 + r) * C + c0 + c;
        p.set(pos.subarray(3 * j, 3 * j + 3), 3 * i); nn.set(nor.subarray(3 * j, 3 * j + 3), 3 * i);
        uv.set([(c0 + c + 0.5) / C, (r0 + r + 0.5) / R], 2 * i);
        bb[i] = bowl[j];
      }
      const ti = new Uint32Array((nc - 1) * (nr - 1) * 6);
      for (let r = 0, k = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++, k += 6) {
        const a = r * nc + c, b = a + 1, d = a + nc;
        ti.set([a, d, b, b, d, d + 1], k);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(p, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(nn, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setAttribute("bowl", new THREE.BufferAttribute(bb, 1));
      g.setIndex(new THREE.BufferAttribute(ti, 1));
      scene.add(new THREE.Mesh(g, ground));
    }
    const rim = [];
    for (let c = 0; c < C; c++) rim.push(c);
    for (let r = 1; r < R; r++) rim.push(r * C + C - 1);
    for (let c = C - 2; c >= 0; c--) rim.push((R - 1) * C + c);
    for (let r = R - 2; r >= 0; r--) rim.push(r * C);
    const wall = [];
    for (let i = 0; i + 1 < rim.length; i++) {
      const a = pos.subarray(3 * rim[i], 3 * rim[i] + 3), b = pos.subarray(3 * rim[i + 1], 3 * rim[i + 1] + 3);
      wall.push(a[0], a[1], a[2], a[0], -0.25, a[2], b[0], b[1], b[2], b[0], b[1], b[2], a[0], -0.25, a[2], b[0], -0.25, b[2]);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wall, 3));
    scene.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ color: "#2a1d18", side: THREE.DoubleSide })));
  }

  const sky = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { lo: { value: new THREE.Color("#241a19") }, hi: { value: new THREE.Color("#0d0c14") } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }",
    fragmentShader: `uniform vec3 lo, hi; varying vec3 vD;
      void main(){ gl_FragColor = vec4(mix(lo, hi, smoothstep(-0.7, 0.35, vD.y)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // ---- the recorded track: faint whole, solid as far as the walker has come ----
  const lineMats = [];
  const segs = [];
  const segLen = [0];
  for (let i = 0; i + 1 < data.gps.length; i++) {
    const a = data.gps[i], b = data.gps[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
    for (let k = 0; k < n; k++) {
      const p = V(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, 14);
      const q = V(a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n, 14);
      segs.push(p.x, p.y, p.z, q.x, q.y, q.z);
    }
    segLen.push(segs.length / 6);
  }
  const trackLine = (color, linewidth, opacity, order) => {
    const g = new LineSegmentsGeometry(); g.setPositions(segs);
    const m = new LineMaterial({ color, linewidth, transparent: opacity < 1, opacity, depthTest: opacity === 1, depthWrite: false });
    const line = new LineSegments2(g, m);
    line.renderOrder = order; line.frustumCulled = false;
    lineMats.push(m); scene.add(line);
    return line;
  };
  trackLine("#f2e7d8", 1.4, 0.38, 1);
  const casing = trackLine("#1d1310", 5.5, 1, 2), walked = trackLine("#f6ecdd", 2.8, 1, 3);
  walked.material.polygonOffset = true; walked.material.polygonOffsetFactor = -4;

  // ---- markers ----
  const disc = (draw) => {
    const c = document.createElement("canvas"); c.width = c.height = 96;
    const g = c.getContext("2d"); draw(g);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const ring = (fill, r, inner) => disc((g) => {
    g.beginPath(); g.arc(48, 48, r + 8, 0, 7); g.fillStyle = "#1d1310"; g.fill();
    g.beginPath(); g.arc(48, 48, r, 0, 7); g.fillStyle = "#f6ecdd"; g.fill();
    g.beginPath(); g.arc(48, 48, inner, 0, 7); g.fillStyle = fill; g.fill();
  });
  const sprite = (map, size, order) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, sizeAttenuation: false }));
    s.scale.setScalar(size); s.renderOrder = order; scene.add(s);
    return s;
  };
  const walkerMaps = [ring(SHADE_C, 36, 22), ring(SUN_C, 36, 22)];
  const walker = sprite(walkerMaps[0], 0.04, 6);
  const photoMap = ring("#1d1310", 26, 12);
  const photos = PHOTOS.map((id) => {
    const m = media.items.find((i) => i.id === id);
    if (!m) return null;
    const s = sprite(photoMap, 0.022, 5); s.position.copy(V(m.x, m.y, 14));
    return { ...m, p: s.position };
  }).filter(Boolean);

  // ---- miles up the creek, along the mapped trail (the chart's miles) ----
  const bu = data.bottom_up, along = [0];
  for (let i = 1; i < bu.length; i++) along.push(along[i - 1] + Math.hypot(bu[i][0] - bu[i - 1][0], bu[i][1] - bu[i - 1][1]) / MI);
  const atMile = (mi) => {
    let i = along.findIndex((s) => s >= mi); i = i < 0 ? along.length - 1 : Math.max(1, i);
    const f = (mi - along[i - 1]) / (along[i] - along[i - 1] || 1);
    return [bu[i - 1][0] + (bu[i][0] - bu[i - 1][0]) * f, bu[i - 1][1] + (bu[i][1] - bu[i - 1][1]) * f];
  };
  const labels = [1, 2, 3].map((mi) => ({ text: `${mi} mi`, p: V(...atMile(mi), 60), prio: 2 }));
  for (const t of data.trailheads) if (t.name.startsWith("Left Fork")) labels.push({ text: t.name, p: V(t.x, t.y, 60), prio: 1 });
  const subway = data.points.find((p) => p.kind === "subway");
  labels.push({ text: "The Subway", p: V(subway.x, subway.y, 110), prio: 0 });

  // ---- time ----
  const legs = legsData.legs;
  const mins = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
  const walkStart = mine.start, walkEnd = mine.start + mine.walk.length - 1;
  let time = START, playing = false, natural = false, sun = sunPosition(time), shownMinute = -1;
  const walkerAt = (t) => (t < walkStart || t > walkEnd ? null : mine.walk[Math.round(t) - walkStart]);
  const stage = (t) => t < walkStart ? "Before the walk" : t <= mins(legs.walk_in.end_mst) ? "Walking in"
    : t <= mins(legs.walk_out.start_mst) ? "At the Subway" : t <= walkEnd ? "Walking out" : "Off the creek floor";

  function relight() {
    const m = Math.round(time);
    if (m === shownMinute) return;
    shownMinute = m;
    sun = sunPosition(m);
    shadowDepth(H, C, R, S, sun, depth);
    for (let i = 0; i < depth.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.max(-500, Math.min(500, depth[i])));
    shadeTex.needsUpdate = true;
    const a = (sun.az + GRID_TURN) * Math.PI / 180, e = sun.el * Math.PI / 180;
    uniforms.sunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    uniforms.sunUp.value = sun.el > 0 ? 1 : 0;

    // the walker: outside the recorded creek walk the marker waits at the nearer end, hidden
    const w = walkerAt(m), end = w ?? mine.walk[m < walkStart ? 0 : mine.walk.length - 1];
    walker.visible = !!w;
    walker.position.copy(V(end[0], end[1], 16));
    walker.material.map = walkerMaps[end[3]];
    // the nearest track vertex on the current leg gives how much of the line has been walked
    const top = Math.floor(data.gps.length / 2) - 20;
    const [from, to] = m <= mins(legs.at_the_subway.start_mst) + 10 ? [0, top + 40] : [top - 20, data.gps.length];
    let best = from, bd = Infinity;
    for (let i = from; i < Math.min(to, data.gps.length); i++) {
      const d = (data.gps[i][0] - end[0]) ** 2 + (data.gps[i][1] - end[1]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const count = m < walkStart ? 0 : segLen[best];
    walked.geometry.instanceCount = casing.geometry.instanceCount = count;
    world.pickRev++;
  }

  // ---- sun or shade at one spot, marched against the same terrain ----
  const litAt = (x, y, z, s) => {
    if (s.el <= 0) return false;
    const a = (s.az + GRID_TURN) * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a), t = Math.tan(s.el * Math.PI / 180);
    for (let d = S; d < 9000; d += Math.max(S, d * 0.03)) {
      const xx = x + ux * d, yy = y + uy * d;
      if (xx < 0 || yy < 0 || xx > W || yy > D) return true;
      if (hAt(xx, yy) > z + d * t) return false;
    }
    return true;
  };
  const day = Array.from({ length: 40 }, (_, i) => sunPosition(7 * 60 + 7.5 + i * 15));   // 7:00 to 17:00

  // ---- panel ----
  function hud() {
    const w = walkerAt(Math.round(time));
    const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    set("d17-clock", clock(time));
    set("d17-sun", sun.el > 0 ? `Sun ${Math.round(sun.el)}° high in the ${compass(sun.az)}` : "Sun below the horizon");
    set("d17-stage", w ? `${stage(Math.round(time))} · ${w[2].toFixed(1)} mi up the creek` : stage(Math.round(time)));
    const state = $("d17-state");
    if (state) {
      state.textContent = w ? (w[3] ? "Walker in sun" : "Walker in shade") : "No walker at this time";
      state.style.color = w ? (w[3] ? "#f4a259" : "#b7abe0") : "";
    }
    const range = $("d17-time");
    if (range) { range.value = Math.round(time); range.setAttribute("aria-valuetext", `${clock(time)} MST`); }
    const cur = $("d17-cursor");
    if (cur) cur.style.left = `${(time - T0) / (T1 - T0) * 100}%`;
    const play = $("d17-play");
    if (play) play.textContent = playing ? "Pause" : "Play the walk";
  }
  const setTime = (t) => { time = Math.min(T1, Math.max(T0, t)); relight(); hud(); };

  // the posted record along the walk: a bar of sun and shade, on the slider's own time span
  const bar = (() => {
    const pct = (t) => ((t - T0) / (T1 - T0) * 100).toFixed(2);
    const stops = [`transparent 0 ${pct(walkStart)}%`];
    for (let i = 0, from = 0; i < mine.walk.length; i++) {
      if (i + 1 < mine.walk.length && mine.walk[i + 1][3] === mine.walk[from][3]) continue;
      stops.push(`${mine.walk[from][3] ? SUN_C : SHADE_C} ${pct(walkStart + from)}% ${pct(walkStart + i + 1)}%`);
      from = i + 1;
    }
    stops.push(`transparent ${pct(walkEnd + 1)}% 100%`);
    return `linear-gradient(90deg,${stops.join(",")})`;
  })();
  const swatch = (c, label) => `<span style="white-space:nowrap;margin-right:10px"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${c};margin-right:5px"></span>${label}</span>`;

  // On a phone the whole walk is fitted between the title and the panel, from the side that brings it nearest.
  function phoneView() {
    const w = innerWidth, h = innerHeight, free = { left: 72, right: w - 40, top: 275, bottom: h * 0.64 - 34 }, pitch = 0.9;
    const eye = new THREE.PerspectiveCamera(34, w / h, 0.01, 200), p = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3();
    const spots = data.gps.filter((_, i) => i % 12 === 0).map(([a, b]) => V(a, b));
    let best = null;
    for (const bearing of [336, 0, 24, 48]) {
      const a = bearing * Math.PI / 180, out = new THREE.Vector3(-Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch));
      const look = V(2850, 5150);
      let dist = 12;
      for (let pass = 0; pass < 10; pass++) {
        eye.position.copy(look).addScaledVector(out, dist);
        eye.lookAt(look);
        eye.updateMatrixWorld();
        let left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
        for (const s of spots) {
          p.copy(s).project(eye);
          const px = (p.x + 1) * w / 2, py = (1 - p.y) * h / 2;
          left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
        }
        const scale = 2 * dist * Math.tan(17 * Math.PI / 180) / h;
        x.setFromMatrixColumn(eye.matrixWorld, 0); y.setFromMatrixColumn(eye.matrixWorld, 1);
        look.addScaledVector(x, (left + right - free.left - free.right) / 2 * scale).addScaledVector(y, -(top + bottom - free.top - free.bottom) / 2 * scale);
        dist *= Math.max((right - left) / (free.right - free.left), (bottom - top) / (free.bottom - free.top));
      }
      if (!best || dist < best.dist) best = { dist, look, pos: look.clone().addScaledVector(out, dist) };
    }
    return { look: best.look, pos: best.pos };
  }

  const world = {
    id: 17, scene, sky, lineMats, portals: [], labels, pickRev: 0, labelRange: 40,
    near: 0.01, far: 80, minDist: 0.25, maxDist: 24, bloomStrength: 0.08,
    get view() {
      if (innerWidth <= 720) return phoneView();
      // wide screens see the creek run left to right, as in the posted maps; narrow ones look up the canyon
      const tall = innerWidth / innerHeight < 0.9;
      const squeeze = Math.max(0, 1.6 * innerHeight / innerWidth - 1);   // the panel covers more of a squarer window
      const bearing = (tall ? 48 : 336) * Math.PI / 180, pitch = tall ? 0.9 : 0.72, dist = tall ? 11.5 : 5.6 * (1 + 1.2 * squeeze);
      const fwd = new THREE.Vector3(Math.sin(bearing), 0, -Math.cos(bearing));
      const look = V(2850, 5150);
      if (tall) look.addScaledVector(fwd, 0.15);
      else look.addScaledVector(new THREE.Vector3(Math.cos(bearing), 0, Math.sin(bearing)), 0.35 + 1.5 * squeeze).addScaledVector(fwd, -3 * squeeze);
      const pos = look.clone().addScaledVector(fwd, -dist * Math.cos(pitch));
      pos.y += dist * Math.sin(pitch);
      return { look, pos };
    },
    enter() {
      for (const l of labels) l._x = undefined;   // the explorer makes new label elements; place them even if unmoved
      relight(); hud();
    },
    leave() { playing = false; },
    stop() { playing = false; hud(); },
    update(dt) {
      if (!playing) return;
      // the 6 hours of the walk in about half a minute
      time = Math.min(walkEnd, time + dt * 12);
      if (time >= walkEnd) playing = false;
      relight(); hud();
    },
    beforeRender() { relight(); },
    pick(ray) {
      const near = (p) => ray.ray.distanceToPoint(p) / ray.ray.origin.distanceTo(p);
      const w = walkerAt(Math.round(time));
      if (w && near(walker.position) < 0.012) {
        return `<b>${clock(time)} MST · ${w[2].toFixed(2)} mi</b><br>${w[3] ? "In sun" : "In shade"} on the posted chart`;
      }
      const photo = photos.find((p) => near(p.p) < 0.012);
      if (photo) {
        const cols = media.cols, rows = media.rows;
        return `<span style="display:block;width:150px;height:150px;margin:0 0 5px;background:url(${SCENE}media/thumbs.jpg) ${(photo.ti % cols) / (cols - 1) * 100}% ${Math.floor(photo.ti / cols) / (rows - 1) * 100}% / ${cols * 100}% ${rows * 100}%"></span>`
          + `<b>${photo.title ?? "Photo"}</b><br>${photo.time.slice(11, 16).replace(/^0/, "")} MST · Dust &amp; Starlight`;
      }
      const hit = ctx.marchHeight(ray, surf, 40, 0.004);
      if (!hit) return null;
      const x = hit.x * 1000 + W / 2, y = hit.z * 1000 + D / 2;
      if (x < 0 || y < 0 || x > W || y > D) return null;
      const h = hAt(x, y), z = h + EYE;
      const hours = day.reduce((n, s) => n + (litAt(x, y, z, s) ? 1 : 0), 0) / 4;
      return `<b>${fmt(Math.round((h + G.base_m) * FT))} ft</b><br>${litAt(x, y, z, sun) ? "Sun" : "Shade"} at ${clock(time)}, computed<br>About ${hours.toFixed(1)} h of direct sun this day`;
    },
    panel: () => `<h4>November 12, 2026 · MST</h4>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span id="d17-clock" style="font-size:28px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums">${clock(time)}</span><span style="text-align:right"><span id="d17-state" style="font-size:15px;font-weight:700"></span><br><span id="d17-stage" style="opacity:.8"></span></span></div>
      <div id="d17-sun" style="opacity:.72"></div>
      <input id="d17-time" type="range" min="${T0}" max="${T1}" step="1" value="${Math.round(time)}" aria-label="Time of day, November 12, 2026" style="margin:4px 0 0">
      <div aria-hidden="true" style="position:relative;height:6px;margin:0 8px"><div style="height:100%;background:${bar}"></div><div id="d17-cursor" style="position:absolute;top:-2px;width:2px;height:10px;margin-left:-1px;background:#f6ecdd"></div></div>
      <div style="display:flex;gap:6px;margin:8px 0"><button id="d17-play" type="button">Play the walk</button><button id="d17-light" type="button" aria-pressed="${natural}" class="${natural ? "on" : ""}">Natural light</button></div>
      <div>Walk in: <b>${legs.walk_in.model_sun_minutes_eye_1_7_m} of ${legs.walk_in.minutes} min</b> in sun<br>Walk out: <b>${legs.walk_out.model_sun_minutes_eye_1_7_m} of ${legs.walk_out.minutes} min</b> in sun</div>
      <div style="margin-top:5px">${natural ? "" : swatch(SUN_C, "Sun") + swatch(SHADE_C, "Shade")}${swatch("#f6ecdd", "GPS track")}◎ Photos</div>
      <div class="hint" style="margin-top:4px">The ground is shaded here on a 12.5 m mesh. The minutes are the posted totals; the bar and the walker are read off the posted chart.</div>
      <div class="credit" style="margin-top:7px;padding-top:6px">USGS 3DEP and NHD · © OpenStreetMap contributors · pvlib · my GPS track · photos: Dust &amp; Starlight</div>`,
    bind() {
      $("d17-time").oninput = (e) => { playing = false; setTime(+e.target.value); };
      $("d17-play").onclick = () => {
        if (!playing && (time >= walkEnd || time < walkStart || time === START)) time = walkStart;
        playing = !playing;
        setTime(time);
      };
      $("d17-light").onclick = (e) => {
        natural = !natural;
        uniforms.natural.value = natural ? 1 : 0;
        ctx.renderPanel();
        $("d17-light").focus({ preventScroll: true });
      };
      hud();
    },
  };
  relight();
  return world;
}
