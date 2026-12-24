// Day 21, OpenStreetMap: Utah ski runs, rated and measured. The posted strip's 1,608 runs at 14 resorts, draped on
// 10 m USGS 3DEP terrain around each resort cluster (a 40 m mesh with a 10 m winter-relief texture), blended into
// the reel's West. Hover a run for the card's numbers; colour by rating or by pitch along the run; fly to a resort.
// Pitch is the card's: the steepest 100 m along the mapped line on 5 m 3DEP (src/explore_prep_day21.py asserts it).

const RATING = {
  easy: ['#2f9e55', 'Green'], intermediate: ['#1f63c4', 'Blue'], advanced: ['#15161a', 'Black'], expert: ['#c2272d', 'Double black'],
};
const PITCH = [[0, '#fbe7a3'], [12, '#f6c35a'], [22, '#ec8a35'], [30, '#d4482b'], [38, '#9d1a3a'], [46, '#3f0a33']];
const FT = 3.280839895;
const easeIO = (u) => u * u * u * (u * (u * 6 - 15) + 10);

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day21.json", "assets/explore/day21-runs.bin", "assets/explore/day21-p0.bin", "assets/explore/day21-p1.bin", "assets/explore/day21-p2.bin", "assets/explore/day21-p3.bin", "assets/explore/day21-p4.bin", "assets/explore/day21-p5.bin", "assets/explore/day21-p6.bin", "assets/explore/day21-p7.bin"];

export default async function build(ctx) {
  const { THREE, EX, makeWorld, viewOf, surf, HV, realGeo, reliefTex, normTex, terrain, json, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const M = await json(XB + 'assets/explore/day21.json');
  const P = new Float32Array(await ctx.buffer('assets/explore/day21-runs.bin'));

  // ---- patches: UTM grid -> terrain km by each patch's fitted affine map ----
  const patches = await Promise.all(M.patches.map(async (p, k) => {
    const [hbuf, tex] = await Promise.all([
      ctx.buffer(`assets/explore/day21-p${k}.bin`),
      ctx.picture(`assets/explore/day21-p${k}.jpg`),
    ]);
    return { ...p, h: new Uint16Array(hbuf), tex };
  }));
  for (const p of patches) {
    const [ax, ay] = p.affine, [x0, y0, x1, y1] = p.utm;
    p.toT = (ux, uy) => [ax[0] * (ux - x0) + ax[1] * (uy - y0) + ax[2], ay[0] * (ux - x0) + ay[1] * (uy - y0) + ay[2]];
    const det = ax[0] * ay[1] - ax[1] * ay[0];
    p.toU = (tx, ty) => { const dx = tx - ax[2], dy = ty - ay[2]; return [x0 + (ay[1] * dx - ax[1] * dy) / det, y0 + (-ay[0] * dx + ax[0] * dy) / det]; };
    p.feather = Math.min(2000, Math.min(x1 - x0, y1 - y0) * 0.24);
  }
  const inPatch = (p, ux, uy, inset = 0) => ux > p.utm[0] + inset && ux < p.utm[2] - inset && uy > p.utm[1] + inset && uy < p.utm[3] - inset;

  // ---- the West mesh, at the reel's 3x, lowered only where all incident 2 km triangles lie inside a patch ----
  const geo = realGeo.clone();
  geo.userData.hv = HV;
  const gp = geo.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const tx = gp.getX(i), ty = -gp.getZ(i);
    for (const p of patches) {
      const [ux, uy] = p.toU(tx, ty);
      if (inPatch(p, ux, uy, 2050)) { gp.setY(i, gp.getY(i) - 3.0); break; }
    }
  }
  const world = makeWorld({ id: 21, sky: 'day', tint: [1, 1, 1], fog: 0.0013, geo });

  // Shared procedural winter alpine shader so the surrounding West and every 10 m resort patch edge match seamlessly
  const [tx0, ty0, tx1, ty1] = terrain.te.map((v) => v / 1000);
  const wSun = new THREE.Vector3(
    Math.sin(300 * Math.PI / 180) * Math.cos(40 * Math.PI / 180),
    Math.sin(40 * Math.PI / 180),
    -Math.cos(300 * Math.PI / 180) * Math.cos(40 * Math.PI / 180),
  );
  const WINTER_FN = `
    uniform sampler2D westRelief, westNorm;
    uniform vec4 westTe;
    uniform vec3 wSun;
    float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float wNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
                 mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    vec3 winterWestColor(vec3 wp) {
      vec2 wuv = clamp((vec2(wp.x, -wp.z) - westTe.xy) / (westTe.zw - westTe.xy), 0.001, 0.999);
      vec2 ng = texture2D(westNorm, wuv).rg * 2.0 - 1.0;
      vec3 n = normalize(vec3(ng.x, sqrt(max(1.0 - dot(ng, ng), 0.0)), ng.y));
      float elev = wp.y / ${EX.toFixed(1)};
      float slope = 1.0 - n.y;
      float n1 = wNoise(wp.xz * 0.14) * 0.55 + wNoise(wp.xz * 0.42) * 0.30 + wNoise(wp.xz * 1.15) * 0.15;
      float north = clamp(-n.z * 0.5 + 0.5, 0.0, 1.0);
      float snowLine = 1.84 - north * 0.20 + (n1 - 0.5) * 0.24;
      float snowElev = smoothstep(snowLine - 0.24, snowLine + 0.26, elev);
      float snowCliff = 1.0 - smoothstep(0.14, 0.36, slope);
      float snow = clamp(snowElev * (0.22 + 0.78 * snowCliff), 0.0, 1.0);
      vec3 rel = texture2D(westRelief, wuv).rgb;
      float relLum = dot(rel, vec3(0.299, 0.587, 0.114));
      float forestBand = smoothstep(1.68, 2.05, elev) * (1.0 - smoothstep(2.90, 3.30, elev)) * (1.0 - smoothstep(0.18, 0.40, slope));
      float trees = forestBand * smoothstep(0.28, 0.68, n1 * 0.72 + (1.0 - relLum) * 0.42);
      vec3 valley = vec3(0.56, 0.58, 0.62);
      vec3 rock = vec3(0.24, 0.23, 0.22);
      vec3 pine = vec3(0.14, 0.24, 0.17);
      vec3 snowAlb = vec3(0.86, 0.90, 0.96);
      vec3 alb = mix(valley, rock, smoothstep(0.06, 0.22, slope));
      alb = mix(alb, pine, trees * 0.78);
      alb = mix(alb, snowAlb, snow * (1.0 - trees * 0.52));
      float ndl = max(dot(n, wSun), 0.0);
      float skyFill = 0.45 + 0.55 * n.y;
      vec3 lit = vec3(1.0, 0.96, 0.90) * ndl * 0.96 + vec3(0.46, 0.60, 0.82) * skyFill * 0.48 + vec3(0.10, 0.13, 0.18) * 0.20;
      return alb * lit * (0.76 + 0.46 * relLum);
    }`;
  const winterUniforms = () => ({
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    westRelief: { value: reliefTex },
    westNorm: { value: normTex },
    westTe: { value: new THREE.Vector4(tx0, ty0, tx1, ty1) },
    wSun: { value: wSun },
  });
  const westWinterMat = new THREE.ShaderMaterial({
    fog: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
    uniforms: winterUniforms(),
    vertexShader: `#include <fog_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      ${WINTER_FN}
      varying vec3 vW;
      void main() {
        gl_FragColor = vec4(winterWestColor(vW), 1.0);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const westMesh = world.scene.children.find((o) => o.isMesh && o.geometry === geo);
  if (westMesh) { westMesh.material.dispose(); westMesh.material = westWinterMat; }

  // ---- patch meshes: opaque depth-correct 10 m winter relief seamlessly feathered into winterWestColor ----
  for (const p of patches) {
    const [mx, my, step] = p.mesh, [x0, y0, x1, y1] = p.utm;
    const BLEND = p.feather;
    const pos = new Float32Array(mx * my * 3), uv = new Float32Array(mx * my * 2), edgeA = new Float32Array(mx * my), vy = new Float32Array(mx * my);
    for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      const k = j * mx + i, ux = x0 + i * step, uy = y1 - j * step;
      const [tx, ty] = p.toT(ux, uy);
      const edge = Math.min(ux - x0, x1 - ux, uy - y0, y1 - uy);
      const t = Math.min(1, Math.max(0, edge / BLEND)), s = t * t * (3 - 2 * t);
      const h = (p.h[k] / 10 + 1000) / 1000 * EX;
      const westH = surf(HV, tx, -ty);
      let yv = s * h + (1 - s) * westH;
      // In the outer 2.1 km collar where the coarse 2 km West mesh is intact underneath, keep the patch cleanly above it
      if (edge < 2100) {
        const collar = 1 - Math.min(1, Math.max(0, (edge - 1500) / 600));
        yv = Math.max(yv, westH + 0.004 * s) * collar + yv * (1 - collar);
      }
      vy[k] = yv;
      pos[3 * k] = tx; pos[3 * k + 1] = vy[k]; pos[3 * k + 2] = -ty;
      uv[2 * k] = (ux - x0) / (x1 - x0); uv[2 * k + 1] = (uy - y0) / (y1 - y0);
      edgeA[k] = edge;
    }
    const idx = new Uint32Array((mx - 1) * (my - 1) * 6);
    let n = 0;
    for (let j = 0; j < my - 1; j++) for (let i = 0; i < mx - 1; i++) {
      const a = j * mx + i, b = a + mx;
      idx[n++] = a; idx[n++] = b; idx[n++] = a + 1; idx[n++] = b; idx[n++] = b + 1; idx[n++] = a + 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aEdge', new THREE.BufferAttribute(edgeA, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    p.tex.colorSpace = THREE.SRGBColorSpace;
    p.tex.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
    const patchMat = new THREE.ShaderMaterial({
      fog: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      uniforms: { ...winterUniforms(), patchMap: { value: p.tex }, feather: { value: BLEND } },
      vertexShader: `#include <fog_pars_vertex>
        attribute float aEdge;
        varying vec2 vUv; varying vec3 vW; varying float vEdge;
        void main() {
          vUv = uv; vEdge = aEdge;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <fog_pars_fragment>
        ${WINTER_FN}
        uniform sampler2D patchMap; uniform float feather;
        varying vec2 vUv; varying vec3 vW; varying float vEdge;
        void main() {
          vec3 patchCol = texture2D(patchMap, vUv).rgb;
          vec3 westCol = winterWestColor(vW);
          // Organic mountain-ridge breakup along the feather margin so no straight patch box edge ever shows
          float n = wNoise(vW.xz * 0.45) * 0.65 + wNoise(vW.xz * 1.1) * 0.35;
          float d = vEdge + (n - 0.5) * feather * 0.36;
          float m = smoothstep(feather * 0.14, feather * 0.96, d);
          gl_FragColor = vec4(mix(westCol, patchCol, m), 1.0);
          #include <fog_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, patchMat);
    world.scene.add(mesh);
    p.vy = vy;
  }
  // Ground height (km, as drawn) at terrain (x, y north): the patch's vertex grid where there is one, else the West mesh.
  const hAt = (tx, ty) => {
    for (const p of patches) {
      const [ux, uy] = p.toU(tx, ty);
      if (!inPatch(p, ux, uy)) continue;
      const [mx, my, step] = p.mesh;
      const fx = (ux - p.utm[0]) / step, fy = (p.utm[3] - uy) / step;
      const i = Math.min(mx - 2, Math.floor(fx)), j = Math.min(my - 2, Math.floor(fy)), u = fx - i, v = fy - j;
      const a = p.vy[j * mx + i], b = p.vy[j * mx + i + 1], c = p.vy[(j + 1) * mx + i], d = p.vy[(j + 1) * mx + i + 1];
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    }
    return surf(HV, tx, -ty);
  };

  // ---- runs: one fat-line set per rating, coloured by rating or by pitch ----
  const LIFT = 0.012;
  const pitchCol = (() => {
    const stops = PITCH.map(([v, c]) => [v, new THREE.Color(c)]), out = new THREE.Color();
    return (deg) => {
      if (deg <= stops[0][0]) return stops[0][1];
      for (let i = 1; i < stops.length; i++) if (deg <= stops[i][0]) return out.copy(stops[i - 1][1]).lerp(stops[i][1], (deg - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
      return stops[stops.length - 1][1];
    };
  })();
  const sets = {};
  for (const r of Object.keys(RATING)) sets[r] = { pos: [], byRating: [], byPitch: [], segRun: [] };
  const ptY = new Float32Array(P.length / 4);
  for (let i = 0; i < ptY.length; i++) ptY[i] = hAt(P[4 * i], P[4 * i + 1]) + LIFT;
  M.parts.forEach(([run, start, n]) => {
    const rating = M.runs[run][2], s = sets[rating];
    if (!s) return;
    const rc = new THREE.Color(RATING[rating][0]);
    for (let q = start; q < start + n - 1; q++) {
      s.pos.push(P[4 * q], ptY[q], -P[4 * q + 1], P[4 * q + 4], ptY[q + 1], -P[4 * q + 5]);
      s.byRating.push(rc.r, rc.g, rc.b, rc.r, rc.g, rc.b);
      const a = pitchCol(P[4 * q + 3]).clone(), b = pitchCol(P[4 * q + 7]);
      s.byPitch.push(a.r, a.g, a.b, b.r, b.g, b.b);
      s.segRun.push(run);
    }
  });
  const lineMat = (px) => { const m = new LineMaterial({ vertexColors: true, linewidth: px, worldUnits: false, fog: true }); m.alphaToCoverage = true; return m; };
  for (const [r, s] of Object.entries(sets)) {
    const g = new LineSegmentsGeometry(); g.setPositions(s.pos); g.setColors(s.byRating);
    s.obj = new LineSegments2(g, lineMat(r === 'advanced' || r === 'expert' ? 2.6 : 2.4));
    s.obj.frustumCulled = false; s.obj.renderOrder = 2;
    world.scene.add(s.obj); world.lineMats.push(s.obj.material);
  }

  // ---- lifts: cables between towers at the mapped line's vertices (towers 12 m, drawn at the 3x vertical) ----
  const cable = [], towers = [];
  for (const l of M.lifts) {
    const p = l.p, n = p.length / 3, tall = l.type === 'magic_carpet' || l.type === 'rope_tow' ? 0.002 : 0.012;
    const top = [];
    for (let i = 0; i < n; i++) {
      const tx = p[3 * i], ty = p[3 * i + 1], g = hAt(tx, ty), end = i === 0 || i === n - 1;
      top.push([tx, g + (end ? 0.006 : tall) * EX, -ty]);
      if (!end && tall > 0.005) towers.push([tx, g, -ty]);
    }
    for (let i = 0; i < n - 1; i++) cable.push(...top[i], ...top[i + 1]);
  }
  const liftGroup = new THREE.Group();
  {
    const g = new LineSegmentsGeometry(); g.setPositions(cable);
    const m = new LineMaterial({ color: '#2b2e35', linewidth: 1.3, worldUnits: false, fog: true });
    const o = new LineSegments2(g, m); o.frustumCulled = false; liftGroup.add(o); world.lineMats.push(m);
    const tg = new THREE.CylinderGeometry(0.0012, 0.0016, 1, 5).translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ color: '#3a3d44' }), towers.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    towers.forEach((t, i) => im.setMatrixAt(i, m4.compose(v.set(...t), q, sc.set(1, 0.012 * EX, 1))));
    liftGroup.add(im);
    world.scene.add(liftGroup);
  }

  // ---- hovering & pinned run highlight ----
  const hi = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color: '#ffffff', linewidth: 6, worldUnits: false, transparent: true, opacity: 0.85, depthTest: false }));
  hi.frustumCulled = false; hi.renderOrder = 3; hi.visible = false;
  world.scene.add(hi); world.lineMats.push(hi.material);
  const selLine = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color: '#ffb84d', linewidth: 6.5, worldUnits: false, transparent: true, opacity: 0.95, depthTest: false }));
  selLine.frustumCulled = false; selLine.renderOrder = 4; selLine.visible = false;
  world.scene.add(selLine); world.lineMats.push(selLine.material);
  const BIN = 0.05, bins = new Map(), key = (x, y) => Math.floor(x / BIN) * 100003 + Math.floor(y / BIN);
  M.parts.forEach(([run, start, n]) => {
    for (let q = start; q < start + n; q++) { const k = key(P[4 * q], P[4 * q + 1]); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(q); }
  });
  const runOfPoint = new Int32Array(P.length / 4);
  M.parts.forEach(([run, start, n]) => { for (let q = start; q < start + n; q++) runOfPoint[q] = run; });
  const runSegs = (run, liftY = 0.002) => {
    const pos = [];
    for (const [r, start, n] of M.parts) if (r === run) for (let q = start; q < start + n - 1; q++) pos.push(P[4 * q], ptY[q] + liftY, -P[4 * q + 1], P[4 * q + 4], ptY[q + 1] + liftY, -P[4 * q + 5]);
    return pos;
  };
  let hoverRun = -1, selectedRun = -1;
  const highlight = (run) => {
    if (run === hoverRun) return;
    hoverRun = run; hi.visible = run >= 0 && run !== selectedRun;
    if (!hi.visible) return;
    hi.geometry.dispose(); hi.geometry = new LineSegmentsGeometry(); hi.geometry.setPositions(runSegs(run, 0.002));
  };

  // Build ordered downhill 3D samples for a selected run (for SVG profile + "Ski this run" flythrough)
  function runTrack(run) {
    let bestPart = null;
    for (const part of M.parts) if (part[0] === run && (!bestPart || part[2] > bestPart[2])) bestPart = part;
    if (!bestPart) return [];
    const [, start, n] = bestPart;
    const pts = [];
    for (let q = start; q < start + n; q++) {
      pts.push({ x: P[4 * q], y: ptY[q], z: -P[4 * q + 1], elev: P[4 * q + 2], pitch: P[4 * q + 3] });
    }
    if (pts.length > 1 && pts[0].elev < pts[pts.length - 1].elev) pts.reverse();
    let dist = 0;
    pts.forEach((pt, i) => {
      if (i > 0) dist += Math.hypot(pt.x - pts[i - 1].x, pt.z - pts[i - 1].z) * 1000;
      pt.d = dist;
    });
    return pts;
  }

  function runProfileSvg(pts) {
    if (pts.length < 2) return '';
    const W = 264, Hh = 56, pad = 4;
    const maxD = Math.max(pts[pts.length - 1].d, 1);
    const zMin = Math.min(...pts.map((p) => p.elev)), zMax = Math.max(...pts.map((p) => p.elev));
    const dz = Math.max(zMax - zMin, 10);
    const px = (d) => (pad + (d / maxD) * (W - 2 * pad)).toFixed(1);
    const py = (z) => (pad + (1 - (z - zMin) / dz) * (Hh - 2 * pad)).toFixed(1);
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const c = '#' + pitchCol(pts[i].pitch).getHexString();
      segs.push(`<line x1="${px(pts[i].d)}" y1="${py(pts[i].elev)}" x2="${px(pts[i + 1].d)}" y2="${py(pts[i + 1].elev)}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`);
    }
    const area = `M ${px(pts[0].d)},${Hh - pad} ` + pts.map((p) => `L ${px(p.d)},${py(p.elev)}`).join(' ') + ` L ${px(pts[pts.length - 1].d)},${Hh - pad} Z`;
    return `<svg width="${W}" height="${Hh + 14}" style="display:block;margin:6px 0 4px">
      <rect width="${W}" height="${Hh}" rx="4" fill="rgba(255,255,255,.04)"/>
      <path d="${area}" fill="rgba(255,199,154,.12)"/>${segs.join('')}
      <text x="${pad}" y="${Hh + 12}" fill="#b8b0a6" font-size="10">Top ${fmt(Math.round(zMax * FT))} ft</text>
      <text x="${W - pad}" y="${Hh + 12}" fill="#b8b0a6" font-size="10" text-anchor="end">Base ${fmt(Math.round(zMin * FT))} ft</text></svg>`;
  }

  // ---- state ----
  const show = { easy: true, intermediate: true, advanced: true, expert: true };
  let mode = 'rating', picked = null, showLifts = true, skiRide = null;
  world.pickRev = 0;
  const applyMode = () => { for (const s of Object.values(sets)) s.obj.geometry.setColors(mode === 'pitch' ? s.byPitch : s.byRating); world.pickRev++; };
  const applyShow = () => { for (const [r, s] of Object.entries(sets)) s.obj.visible = show[r]; world.pickRev++; };
  function selectRun(run, fly = false) {
    selectedRun = run;
    skiRide = null;
    selLine.visible = run >= 0;
    if (run >= 0) {
      selLine.geometry.dispose(); selLine.geometry = new LineSegmentsGeometry(); selLine.geometry.setPositions(runSegs(run, 0.004));
      const slug = M.runs[run][0];
      picked = M.resorts.find((r) => r.slug === slug) ?? picked;
      if (fly && ctx.controls) {
        const pts = runTrack(run);
        if (pts.length >= 2) {
          const mid = pts[Math.floor(pts.length / 2)];
          const span = Math.max(0.8, Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z));
          const L = new THREE.Vector3(mid.x, mid.y, mid.z);
          const v = viewOf(L, Math.max(2.6, span * 2.2), 0.58);
          glide = { t: 0, T: 1.4, from: ctx.controls.object.position.clone(), fromL: ctx.controls.target.clone(), to: v.pos, toL: v.look };
          ctx.controls.enabled = false;
        }
      }
    }
    world.pickRev++;
    renderPanel();
  }
  function startSkiRide() {
    if (selectedRun < 0 || !ctx.controls) return;
    const pts = runTrack(selectedRun);
    if (pts.length < 2) return;
    glide = null;
    if (ctx.reducedMotion?.matches) {
      const end = pts[pts.length - 1], start = pts[0];
      ctx.controls.object.position.set(start.x, start.y + 0.25, start.z);
      ctx.controls.target.set(end.x, end.y, end.z);
      ctx.controls.update();
      return;
    }
    skiRide = { pts, t: 0, dur: Math.min(14, Math.max(5.5, pts[pts.length - 1].d / 190)) };
    ctx.controls.enabled = false;
    renderPanel();
  }

  // Click any run on the map to pin it and open its elevation/pitch profile
  const canvas = ctx.renderer.domElement;
  let downAt = null;
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || $('where')?.textContent !== 'Inside day 21' || glide || skiRide) return;
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
    if (hoverRun >= 0) selectRun(hoverRun === selectedRun ? -1 : hoverRun, false);
  });

  // labels: resorts, and the highest few named peaks in each patch (all 109 crowd the view)
  const peaksShown = [];
  for (const p of patches) {
    const mine = M.peaks.filter(([, x, y]) => { const [ux, uy] = p.toU(x, y); return inPatch(p, ux, uy, 500); });
    mine.sort((a, b) => b[3] - a[3]);
    peaksShown.push(...mine.slice(0, p.resorts.length > 2 ? 7 : 3));
  }
  world.labels = [
    ...M.resorts.map((r) => ({ text: r.label, p: new THREE.Vector3(r.x, hAt(r.x, r.y) + 0.5, -r.y) })),
    ...peaksShown.map(([name, x, y, z]) => ({ text: `${name} · ${fmt(Math.round(z * FT))} ft`, p: new THREE.Vector3(x, hAt(x, y) + 0.25, -y) })),
  ];

  // ---- flying to a resort or skiing a run (stop() hands the camera back) ----
  let glide = null;
  const resortView = (r) => {
    const L = new THREE.Vector3(r.x, hAt(r.x, r.y), -r.y);
    return viewOf(L, Math.max(5, r.extent_km * 2.4), 0.55);
  };
  const flyResort = (slug) => {
    const r = M.resorts.find((q) => q.slug === slug);
    if (!r || !ctx.controls) return;
    picked = r; skiRide = null; world.pickRev++;
    const cam = ctx.controls.object, v = resortView(r);
    glide = { t: 0, T: Math.min(3.2, 1.4 + cam.position.distanceTo(v.pos) / 120), from: cam.position.clone(), fromL: ctx.controls.target.clone(), to: v.pos, toL: v.look };
    ctx.controls.enabled = false;
    renderPanel();
  };
  world.stop = () => {
    if ((glide || skiRide) && ctx.controls) { glide = null; skiRide = null; ctx.controls.enabled = true; }
  };
  const sampleTrack = (pts, frac, out) => {
    const f = Math.max(0, Math.min(1, frac)) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(f)), t = f - i;
    const a = pts[i], b = pts[i + 1];
    return out.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
  };
  const _pA = new THREE.Vector3(), _pB = new THREE.Vector3(), _pBack = new THREE.Vector3();
  world.update = (dt) => {
    const c = ctx.controls;
    if (skiRide && c) {
      const cam = c.object;
      skiRide.t += dt;
      const u = Math.min(1, skiRide.t / skiRide.dur);
      sampleTrack(skiRide.pts, u, _pA);
      sampleTrack(skiRide.pts, Math.min(1, u + 0.14), _pB);
      _pBack.copy(_pA).sub(_pB);
      if (_pBack.lengthSq() < 1e-6) _pBack.set(0, 0, 1);
      _pBack.y = 0; _pBack.normalize();
      cam.position.copy(_pA).addScaledVector(_pBack, 0.35);
      cam.position.y += 0.22;
      c.target.copy(_pB);
      cam.lookAt(c.target);
      if (u >= 1) { skiRide = null; c.enabled = true; c.enableDamping = false; c.update(); c.enableDamping = !ctx.reducedMotion?.matches; renderPanel(); }
      return;
    }
    if (!glide || !c) return;
    const cam = c.object;
    glide.t += dt;
    const u = easeIO(Math.min(1, glide.t / glide.T));
    cam.position.copy(glide.from).lerp(glide.to, u);
    cam.position.y += Math.sin(Math.PI * u) * Math.min(60, 0.35 * glide.from.distanceTo(glide.to));   // arc over the ridges
    c.target.copy(glide.fromL).lerp(glide.toL, u);
    cam.lookAt(c.target);
    if (u >= 1) { glide = null; c.enabled = true; c.enableDamping = false; c.update(); c.enableDamping = !ctx.reducedMotion?.matches; }
  };

  // ---- view, panel, picking ----
  const core = M.resorts.filter((r) => ['alta', 'snowbird', 'brighton', 'solitude', 'park-city', 'deer-valley'].includes(r.slug));
  const cx = core.reduce((a, r) => a + r.x, 0) / core.length, cy = core.reduce((a, r) => a + r.y, 0) / core.length;
  world.view = viewOf(new THREE.Vector3(cx, hAt(cx, cy), -cy), 30, 0.55);
  world.minDist = 0.4;
  world.near = 0.02;
  const total = (r) => Object.values(r.counts).reduce((a, b) => a + b, 0);
  const renderPanel = () => { const el = $('panel'); if (!el) return; el.innerHTML = world.panel(); world.bind(); };
  world.panel = () => {
    const counts = { easy: 0, intermediate: 0, advanced: 0, expert: 0 };
    for (const r of M.resorts) for (const k in counts) counts[k] += r.counts[k] ?? 0;
    const pr = picked;
    // Top steepest named runs for the active resort (or statewide)
    const topRuns = M.runs.map((r, i) => ({ r, i }))
      .filter(({ r }) => r[1] && (!pr || r[0] === pr.slug))
      .sort((a, b) => b.r[5] - a.r[5]).slice(0, 12);
    let selHtml = '';
    if (selectedRun >= 0) {
      const [slug, name, rating, len, drop, pitch] = M.runs[selectedRun];
      const rl = M.resorts.find((r) => r.slug === slug)?.label ?? slug;
      const tc = rating === 'easy' ? '#58d684' : rating === 'intermediate' ? '#6eb0ff' : rating === 'expert' ? '#ff7078' : '#e8e4dc';
      selHtml = `<h4 style="margin-top:10px">Selected run</h4>
        <div class="hint" style="margin-top:0"><b>${name ?? 'Unnamed run'}</b> · ${rl}<br>
        <span style="color:${tc}">${RATING[rating][1]}</span> · ${fmt(len)} ft · ${fmt(drop)} ft drop · max <b>${pitch.toFixed(1)}°</b></div>
        ${runProfileSvg(runTrack(selectedRun))}
        <div class="row"><button id="d21-ski" class="${skiRide ? 'on' : ''}">${skiRide ? 'Stop ski' : 'Ski this run'}</button><button id="d21-clear">Clear</button></div>`;
    }
    return `<h4>Fly to a resort</h4>
      <select id="d21-resort" style="width:100%"><option value="">The Wasatch, all 14 north to south…</option>${M.resorts.map((r) => `<option value="${r.slug}"${pr && pr.slug === r.slug ? ' selected' : ''}>${r.label} · ${total(r)} runs</option>`).join('')}</select>
      ${pr ? `<div class="hint" style="margin-top:6px"><b>${pr.label}</b>: ${Object.entries(RATING).map(([k, [, n]]) => {
        const tc = k === 'easy' ? '#58d684' : k === 'intermediate' ? '#6eb0ff' : k === 'expert' ? '#ff7078' : '#e8e4dc';
        return `<span style="color:${tc}">${pr.counts[k] ?? 0} ${n.toLowerCase()}</span>`;
      }).join(' · ')}.
        Steepest 100 m: ${pr.steepest}°. Lifts: ${fmt(pr.lift_ft[0])}–${fmt(pr.lift_ft[1])} ft. Longest run: ${pr.longest.name}, ${fmt(pr.longest.length_ft)} ft.</div>` : ''}
      <div class="row" style="margin-top:6px"><select id="d21-top-run" aria-label="Jump to a steep named run" style="width:100%"><option value="">Inspect a steepest run…</option>${topRuns.map(({ r, i }) => `<option value="${i}"${i === selectedRun ? ' selected' : ''}>${r[1]} · ${r[5].toFixed(1)}° (${M.resorts.find((q) => q.slug === r[0])?.label ?? r[0]})</option>`).join('')}</select></div>
      ${selHtml}
      <h4 style="margin-top:10px">Color</h4>
      <div class="row"><button id="d21-rating" class="${mode === 'rating' ? 'on' : ''}">Rating</button><button id="d21-pitch" class="${mode === 'pitch' ? 'on' : ''}">Pitch</button></div>
      ${mode === 'rating'
        ? Object.entries(RATING).map(([k, [c, n]]) => `<label class="row" style="cursor:pointer"><input type="checkbox" data-r="${k}"${show[k] ? ' checked' : ''}><span class="ln" style="border-top:3px solid ${c === '#15161a' ? '#15161a;outline:1px solid #888' : c}"></span><span style="flex:1">${n}</span>${fmt(counts[k])}</label>`).join('')
        : `<div class="row" style="gap:0;margin-top:4px">${PITCH.map(([, c]) => `<span style="flex:1;height:10px;background:${c}"></span>`).join('')}</div>
           <div class="row" style="justify-content:space-between;font-size:11px;opacity:.75;margin-top:2px">${PITCH.map(([v]) => `<span>${v}°</span>`).join('')}</div>
           <div class="hint" style="margin-top:4px">Each stretch shows the steepest 100 m window it lies in along the mapped line on 5 m 3DEP. This applies the card's measure along the run.</div>
           ${Object.entries(RATING).map(([k, [, n]]) => `<label class="row" style="cursor:pointer"><input type="checkbox" data-r="${k}"${show[k] ? ' checked' : ''}><span style="flex:1">${n}</span>${fmt(counts[k])}</label>`).join('')}`}
      <label class="row" style="cursor:pointer"><input type="checkbox" id="d21-lifts"${showLifts ? ' checked' : ''}><span class="ln" style="border-top:2px solid #2b2e35"></span>Lifts with towers at mapped vertices</label>
      <div class="hint">${fmt(M.runs.length)} runs at ${M.resorts.length} resorts. Hover or click any run to inspect its profile and ski down it. Snow clears along mapped runs and above alpine treeline; forest cover comes from NLCD 2025.</div>
      <div class="credit">Runs, lifts, and ratings: © OpenStreetMap contributors, Nov 2, 2026. Terrain: USGS 3DEP. Land cover: Annual NLCD 2025.</div>`;
  };
  world.bind = () => {
    const s = $('d21-resort');
    if (s) s.onchange = () => { if (s.value) flyResort(s.value); else { picked = null; renderPanel(); } };
    const tr = $('d21-top-run');
    if (tr) tr.onchange = () => { if (tr.value !== '') selectRun(+tr.value, true); };
    const sk = $('d21-ski');
    if (sk) sk.onclick = () => { if (skiRide) { skiRide = null; ctx.controls.enabled = true; renderPanel(); } else startSkiRide(); };
    const cl = $('d21-clear');
    if (cl) cl.onclick = () => selectRun(-1, false);
    const lf = $('d21-lifts');
    if (lf) lf.onchange = () => { showLifts = lf.checked; liftGroup.visible = showLifts; };
    const br = $('d21-rating'), bp = $('d21-pitch');
    if (br) br.onclick = () => { mode = 'rating'; applyMode(); renderPanel(); };
    if (bp) bp.onclick = () => { mode = 'pitch'; applyMode(); renderPanel(); };
    for (const cb of document.querySelectorAll('#panel input[data-r]')) cb.onchange = () => { show[cb.dataset.r] = cb.checked; applyShow(); };
  };
  world.pick = (ray) => {
    const hit = ctx.marchHeight(ray, (x, z) => hAt(x, -z), 3000, 0.005);
    if (!hit) { highlight(-1); return null; }
    const x = hit.x, y = -hit.z, cam = ctx.controls?.object;
    const tol = Math.max(0.02, (cam ? cam.position.distanceTo(hit) : 10) * 0.006);
    let best = -1, bd = tol * tol;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const q of bins.get(Math.floor(x / BIN + dx) * 100003 + Math.floor(y / BIN + dy)) ?? []) {
        const rating = M.runs[runOfPoint[q]][2];
        if (!show[rating]) continue;
        const d = (P[4 * q] - x) ** 2 + (P[4 * q + 1] - y) ** 2;
        if (d < bd) { bd = d; best = q; }
      }
    }
    if (best < 0) { highlight(-1); return null; }
    const run = runOfPoint[best], [resort, name, rating, len, drop, pitch] = M.runs[run];
    highlight(run);
    const rl = M.resorts.find((r) => r.slug === resort)?.label ?? resort;
    return `<b>${name ?? 'Unnamed run'}</b> · ${rl}<br><span style="color:${RATING[rating][0] === '#15161a' ? '#e8e4dc' : RATING[rating][0]}">${RATING[rating][1]}</span> · ${fmt(len)} ft long · ${fmt(drop)} ft drop<br>`
      + `Steepest 100 m: <b>${pitch.toFixed(1)}°</b> · here: ${P[4 * best + 3].toFixed(0)}°`;
  };
  return world;
}
