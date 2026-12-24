// Day 24, Network: where a raindrop in Utah ends up. Every NHDPlus V2 flowline in Utah, coloured by where its water
// ends up and drawn wider for more mean annual flow; lakes filled as on the card (their drainage's colour over the land);
// the card's grey context rivers past the state line. Hover a stream for its name, flow and river miles still to go;
// click it to follow the water downstream to its end; the legend isolates a destination. Moving dots show the
// direction water runs along the network: their speed and density step with flow class and are illustrative only.
// Data: src/explore_prep_day24.py (the posted map's own prepare(), shares and exit miles asserted).
// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day24-net.json", "assets/explore/day24-net.bin"];

export default async function build(ctx) {
  const { THREE, makeWorld, viewOf, look, surf, json, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const meta = await json(XB + 'assets/explore/day24-net.json');
  const buf = await ctx.buffer('assets/explore/day24-net.bin');
  const XY = new Float32Array(buf, 0, meta.vertices * 2);
  const PT = new Int32Array(buf, meta.vertices * 8, meta.parts * 3);
  const rows = meta.rows, NF = rows.length, NP = meta.parts;
  const NAME = 0, DEST = 1, CLS = 2, DOWN = 3, FLOW = 4, PATH = 5, LEN = 6;
  const order = meta.order, destCol = order.map((k) => new THREE.Color(meta.colors[k]));

  const world = makeWorld({ id: 24, sky: 'night', tint: [0.34, 0.38, 0.44], sat: 0.25, fog: 0.0006, relief: 0.35 });
  const hv = world.hv;
  world.view = viewOf(look(25, -60), 760, 0.9);

  // ---- streams: each part draped on the mesh (≤1.2 km steps), one fat-line object per flow class ----
  const MAXSTEP = 1.2, LIFT = 0.05;
  const DP = [], CUM = [], partStart = new Int32Array(NP), partCount = new Int32Array(NP), partLen = new Float32Array(NP);
  const segPos = [[], [], [], [], [], []], segFlow = [[], [], [], [], [], []];
  for (let p = 0; p < NP; p++) {
    const f = PT[3 * p], v0 = PT[3 * p + 1], n = PT[3 * p + 2], cls = rows[f][CLS];
    partStart[p] = DP.length / 3;
    let px = XY[2 * v0], pz = -XY[2 * v0 + 1], py = surf(hv, px, pz) + LIFT, acc = 0;
    DP.push(px, py, pz); CUM.push(0);
    for (let i = 1; i < n; i++) {
      const x = XY[2 * (v0 + i)], z = -XY[2 * (v0 + i) + 1], dx = x - px, dz = z - pz, L = Math.hypot(dx, dz);
      const k = Math.max(1, Math.ceil(L / MAXSTEP));
      for (let s = 1; s <= k; s++) {
        const xx = px + dx * s / k, zz = pz + dz * s / k, yy = surf(hv, xx, zz) + LIFT;
        const j = DP.length - 3;
        segPos[cls].push(DP[j], DP[j + 1], DP[j + 2], xx, yy, zz); segFlow[cls].push(f);
        acc += L / k;
        DP.push(xx, yy, zz); CUM.push(acc);
      }
      px = x; pz = z;
    }
    partCount[p] = DP.length / 3 - partStart[p];
    partLen[p] = acc;
  }
  const DPa = new Float32Array(DP), CUMa = new Float32Array(CUM);
  const lineObjs = [];
  for (let c = 0; c < 6; c++) {
    if (!segPos[c].length) continue;
    const g = new LineSegmentsGeometry();
    g.setPositions(new Float32Array(segPos[c]));
    const m = new LineMaterial({ color: 0xffffff, vertexColors: true, linewidth: Math.max(0.7, meta.widths[c] * 1.2), worldUnits: false, fog: true });
    m.alphaToCoverage = true;
    const obj = new LineSegments2(g, m); obj.frustumCulled = false;
    world.scene.add(obj);
    lineObjs.push({ g, c, flow: Int32Array.from(segFlow[c]) });
  }
  segPos.length = 0;

  // ---- what is lit: everything, one destination, or one traced path ----
  let iso = -1, trace = null, traceInfo = null, flowOn = !ctx.reducedMotion.matches;
  const _c = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
  function recolor() {
    for (const o of lineObjs) {
      const col = new Float32Array(o.flow.length * 6);
      for (let s = 0; s < o.flow.length; s++) {
        const f = o.flow[s], d = rows[f][DEST];
        _c.copy(destCol[d]);
        if (trace) { if (trace.has(f)) _c.lerp(WHITE, 0.3); else _c.multiplyScalar(0.16); }
        else if (iso >= 0 && d !== iso) _c.multiplyScalar(0.12);
        col[6 * s] = col[6 * s + 3] = _c.r; col[6 * s + 1] = col[6 * s + 4] = _c.g; col[6 * s + 2] = col[6 * s + 5] = _c.b;
      }
      o.g.setColors(col);
    }
    respawnAll();
    world.pickRev = (world.pickRev ?? 0) + 1;
  }

  // ---- lakes, filled and (except Great Salt Lake, whose edge would outline the causeways) edged as on the card ----
  const SUB = 1.5;
  for (const lake of meta.lakes) {
    const pos = [];
    const put = (a) => pos.push(a[0], surf(hv, a[0], -a[1]) + 0.04, -a[1]);
    const split = (a, b, c, depth) => {
      const ab = Math.hypot(a[0] - b[0], a[1] - b[1]), bc = Math.hypot(b[0] - c[0], b[1] - c[1]), ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const m = Math.max(ab, bc, ca);
      if (m <= SUB || depth > 12) { put(a); put(b); put(c); return; }
      if (m === ab) { const q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; split(a, q, c, depth + 1); split(q, b, c, depth + 1); }
      else if (m === bc) { const q = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]; split(a, b, q, depth + 1); split(a, q, c, depth + 1); }
      else { const q = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; split(a, b, q, depth + 1); split(q, b, c, depth + 1); }
    };
    for (const rings of lake.polys) {
      const vec = rings.map((r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; });
      const all = vec.flat();
      for (const t of THREE.ShapeUtils.triangulateShape(vec[0], vec.slice(1))) {
        split([all[t[0]].x, all[t[0]].y], [all[t[1]].x, all[t[1]].y], [all[t[2]].x, all[t[2]].y], 0);
      }
      if (lake.edge) ctx.draped(world, rings.map((r) => r.concat(r.slice(0, 2))), { color: meta.colors[lake.dest], px: 1.1, lift: 0.07, maxStep: 1.0 });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: lake.fill, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    world.scene.add(mesh);
  }

  // ---- context rivers past the state line, grey as on the card ----
  const byW = {};
  for (const s of meta.context) (byW[s.w] ??= []).push(s.xy);
  for (const [w, ls] of Object.entries(byW)) ctx.draped(world, ls, { color: '#3b4652', px: Math.max(0.6, +w * 1.1), lift: 0.04, maxStep: 1.5 });

  // ---- flow: dots moving downstream along the parts, density and speed stepping with flow class ----
  const N = 10000;
  const DENS = [0.03, 0.08, 0.3, 0.9, 1.6, 2.6];          // dots per km of stream, by class
  const SPEED = [2.5, 3.5, 5, 7, 10, 14];                 // km per second on screen, by class: illustrative
  const SIZE = [3.2, 3.8, 4.6, 5.6, 7.0, 8.6];            // px
  const partFlow = new Int32Array(NP), nextPart = new Int32Array(NP), firstPart = new Int32Array(NF).fill(-1);
  for (let p = 0; p < NP; p++) { partFlow[p] = PT[3 * p]; if (firstPart[partFlow[p]] < 0) firstPart[partFlow[p]] = p; }
  for (let p = 0; p < NP; p++) {
    const f = partFlow[p];
    if (p + 1 < NP && partFlow[p + 1] === f) nextPart[p] = p + 1;
    else { const dn = rows[f][DOWN]; nextPart[p] = dn >= 0 ? firstPart[dn] : -1; }
  }
  let cdf = new Float64Array(NP), total = 0, totalAll = 0, activeN = N;
  const partSpeed = new Float32Array(NP), partOk = new Uint8Array(NP);
  for (let p = 0; p < NP; p++) { const cls = rows[partFlow[p]][CLS]; totalAll += partLen[p] * DENS[cls]; partSpeed[p] = SPEED[cls]; }
  function rebuildCdf() {
    total = 0;
    for (let p = 0; p < NP; p++) {
      const f = partFlow[p], r = rows[f];
      const ok = trace ? trace.has(f) : iso < 0 || r[DEST] === iso;
      partOk[p] = ok ? 1 : 0;
      total += ok ? partLen[p] * DENS[r[CLS]] * (trace ? 4 : 1) : 0;
      cdf[p] = total;
    }
    // keep the spacing of dots the same when only part of the network is lit (a traced path gets a few more)
    activeN = Math.round(N * Math.min(1, Math.max(trace ? 0.08 : 0.02, total / totalAll)));
    pg?.setDrawRange(0, activeN);
  }
  const pPart = new Int32Array(N), pSeg = new Int32Array(N), pDist = new Float32Array(N);
  const pos = new Float32Array(N * 3), pcol = new Float32Array(N * 3), psize = new Float32Array(N), palpha = new Float32Array(N);
  let seed = 24;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  function spawn(i) {
    if (total <= 0) { pPart[i] = -1; palpha[i] = 0; return; }
    const t = rnd() * total;
    let lo = 0, hi = NP - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < t) lo = mid + 1; else hi = mid; }
    pPart[i] = lo; pDist[i] = rnd() * partLen[lo]; pSeg[i] = 0;
    setLook(i);
  }
  function setLook(i) {
    const r = rows[partFlow[pPart[i]]], c = destCol[r[DEST]];
    pcol[3 * i] = c.r; pcol[3 * i + 1] = c.g; pcol[3 * i + 2] = c.b; psize[i] = SIZE[r[CLS]]; palpha[i] = 1;
  }
  function respawnAll() { rebuildCdf(); for (let i = 0; i < activeN; i++) spawn(i); dirtyLook = true; }
  let dirtyLook = true;
  var pg = new THREE.BufferGeometry();
  const attr = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
  pg.setAttribute('position', attr(pos, 3)); pg.setAttribute('pcol', attr(pcol, 3)); pg.setAttribute('psize', attr(psize, 1)); pg.setAttribute('palpha', attr(palpha, 1));
  const pmat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { pr: { value: 1 } }]),
    fog: true, transparent: true, depthWrite: false,
    vertexShader: `#include <fog_pars_vertex>
      attribute vec3 pcol; attribute float psize; attribute float palpha; uniform float pr; varying vec3 vC; varying float vA;
      void main() {
        vC = pcol; vA = palpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = psize * pr;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      varying vec3 vC; varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.12, r) * vA;
        if (a < 0.02) discard;
        // a pale core in the stream's own hue, so a dot reads against its line without changing the line's colour
        gl_FragColor = vec4(mix(vC, vec3(1.0), 0.35 + 0.5 * smoothstep(0.3, 0.0, r)), a);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(pg, pmat); points.frustumCulled = false; points.renderOrder = 3;
  points.visible = flowOn;
  world.scene.add(points);
  respawnAll();

  world.update = (dt) => {
    if (!flowOn) return;
    for (let i = 0; i < activeN; i++) {
      let p = pPart[i];
      if (p < 0) { spawn(i); dirtyLook = true; continue; }
      let d = pDist[i] + partSpeed[p] * dt, moved = false;
      while (d > partLen[p]) {
        d -= partLen[p];
        const nx = nextPart[p];
        if (nx < 0 || !partOk[nx]) { spawn(i); dirtyLook = true; p = -1; break; }
        p = nx; pSeg[i] = 0; moved = true;
      }
      if (p < 0) continue;
      if (moved) { pPart[i] = p; setLook(i); dirtyLook = true; }
      pDist[i] = d;
      const s0 = partStart[p], cnt = partCount[p];
      let k = pSeg[i];
      while (k < cnt - 2 && CUMa[s0 + k + 1] < d) k++;
      pSeg[i] = k;
      const a = s0 + k, b = Math.min(a + 1, s0 + cnt - 1), span = CUMa[b] - CUMa[a] || 1, t = Math.min(1, Math.max(0, (d - CUMa[a]) / span));
      pos[3 * i] = DPa[3 * a] + (DPa[3 * b] - DPa[3 * a]) * t;
      pos[3 * i + 1] = DPa[3 * a + 1] + (DPa[3 * b + 1] - DPa[3 * a + 1]) * t + 0.4;   // high enough that slopes don't clip the sprite
      pos[3 * i + 2] = DPa[3 * a + 2] + (DPa[3 * b + 2] - DPa[3 * a + 2]) * t;
    }
    pg.attributes.position.needsUpdate = true;
    if (dirtyLook) { pg.attributes.pcol.needsUpdate = pg.attributes.psize.needsUpdate = pg.attributes.palpha.needsUpdate = true; dirtyLook = false; }
  };

  // ---- hover: where the pointer meets the ground, then the nearest stream within a few pixels ----
  const B = 2, bins = new Map(), key = (bx, by) => bx * 100000 + by;
  for (let p = 0; p < NP; p++) {
    const v0 = PT[3 * p + 1], n = PT[3 * p + 2];
    for (let i = 0; i < n - 1; i++) {
      const a = v0 + i, x0 = Math.min(XY[2 * a], XY[2 * a + 2]), x1 = Math.max(XY[2 * a], XY[2 * a + 2]);
      const y0 = Math.min(XY[2 * a + 1], XY[2 * a + 3]), y1 = Math.max(XY[2 * a + 1], XY[2 * a + 3]);
      for (let bx = Math.floor(x0 / B); bx <= Math.floor(x1 / B); bx++) for (let by = Math.floor(y0 / B); by <= Math.floor(y1 / B); by++) {
        const k = key(bx, by); let l = bins.get(k); if (!l) bins.set(k, l = []); l.push(p, i);
      }
    }
  }
  let mainCam = null, lastMain = 0;
  world.beforeRender = (camera) => { if (camera === ctx.controls?.object) { mainCam = camera; lastMain = performance.now(); pmat.uniforms.pr.value = ctx.renderer.getPixelRatio(); } };
  const isActive = () => performance.now() - lastMain < 300;
  function streamAt(ray) {
    if (!mainCam) return null;
    const hit = ctx.marchHeight(ray, (x, z) => surf(hv, x, z));
    if (!hit) return null;
    const x = hit.x, y = -hit.z;
    const kmPerPx = mainCam.position.distanceTo(hit) * 2 * Math.tan(mainCam.fov * Math.PI / 360) / innerHeight;
    const r = Math.max(0.15, 7 * kmPerPx);
    // inside a lake, the lake answers unless a stream is right under the pointer
    let lakeHit = null;
    for (const lake of meta.lakes) for (const rings of lake.polys) {
      let inside = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const yi = ring[i + 1], yj = ring[j + 1];
          if ((yi > y) !== (yj > y) && x < (ring[j] - ring[i]) * (y - yi) / (yj - yi) + ring[i]) inside = !inside;
        }
      }
      if (inside) lakeHit = lake;
    }
    let best = null, bestScore = Infinity, bestDist = Infinity;
    for (let bx = Math.floor((x - r) / B); bx <= Math.floor((x + r) / B); bx++) for (let by = Math.floor((y - r) / B); by <= Math.floor((y + r) / B); by++) {
      const l = bins.get(key(bx, by)); if (!l) continue;
      for (let j = 0; j < l.length; j += 2) {
        const p = l[j], a = PT[3 * p + 1] + l[j + 1];
        const ax = XY[2 * a], ay = XY[2 * a + 1], dx = XY[2 * a + 2] - ax, dy = XY[2 * a + 3] - ay, L2 = dx * dx + dy * dy || 1e-9;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / L2));
        const dist = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (dist > r) continue;
        const score = dist / (1 + 0.3 * rows[PT[3 * p]][CLS]);
        if (score < bestScore) { bestScore = score; bestDist = dist; best = { p, seg: l[j + 1], t }; }
      }
    }
    if (lakeHit && bestDist > 2.5 * kmPerPx) return { lake: lakeHit };
    if (best) {
      // how far along its flowline the pointer is, for the river miles still to go
      const v0 = PT[3 * best.p + 1], n = PT[3 * best.p + 2];
      let along = 0, all = 0;
      for (let i = 0; i < n - 1; i++) {
        const L = Math.hypot(XY[2 * (v0 + i + 1)] - XY[2 * (v0 + i)], XY[2 * (v0 + i + 1) + 1] - XY[2 * (v0 + i) + 1]);
        if (i < best.seg) along += L; else if (i === best.seg) along += L * best.t;
        all += L;
      }
      return { f: PT[3 * best.p], frac: all ? along / all : 0 };
    }
    return lakeHit ? { lake: lakeHit } : null;
  }
  const CLS_TEXT = ['under 10 cfs', '10–100 cfs', '100–500 cfs', '500–2,000 cfs', '2,000–5,000 cfs', 'over 5,000 cfs'];
  const toGo = (k, miles) => k === 'gulf' ? `${fmt(miles)} river miles to Mexico, then the Gulf`
    : k === 'pacific' ? `${fmt(miles)} river miles to the Pacific`
      : k === 'gsl' ? `${fmt(miles)} river miles to Great Salt Lake`
        : k === 'sevier' ? `${fmt(miles)} river miles to Sevier Lake` : `${fmt(miles)} river miles to its desert sink`;
  const nameOf = (f) => meta.streamNames[rows[f][NAME]] || 'An unnamed stream';
  world.pick = (ray) => {
    const h = streamAt(ray);
    if (!h) return null;
    if (h.lake) {
      const k = h.lake.dest;
      return `<b>${h.lake.name}</b><br><span style="color:${meta.colors[k]}">${['gsl', 'sevier', 'closed'].includes(k) && (h.lake.name === 'Great Salt Lake' || h.lake.name === 'Sevier Lake') ? 'where the water ends' : 'drains to ' + meta.names[k]}</span>`
        + (h.lake.name === 'Great Salt Lake' ? '<br>drawn at 4,205 ft' : '');
    }
    const r = rows[h.f], k = order[r[DEST]];
    const miles = Math.round((r[PATH] + r[LEN] * (1 - h.frac)) * 0.621371);
    return `<b>${nameOf(h.f)}</b> → <span style="color:${meta.colors[k]}">${meta.names[k]}</span><br>`
      + `mean annual flow ${r[FLOW] < 10 ? r[FLOW].toFixed(1) : fmt(Math.round(r[FLOW]))} cfs (${CLS_TEXT[r[CLS]]})<br>${toGo(k, miles)}<br><span style="opacity:.7">click to follow it</span>`;
  };

  // ---- click: follow a stream to its end; click open ground to let go ----
  const canvas = ctx.renderer.domElement, ndc = new THREE.Vector2(), ray = new THREE.Raycaster();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = isActive() ? { x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !isActive() || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
    down = null;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, mainCam);
    const h = streamAt(ray);
    if (h && h.f !== undefined) followFrom(h.f);
    else if (trace) { trace = null; traceInfo = null; recolor(); ctx.renderPanel(); }
  });
  function downstream(f0) {
    const path = new Set();
    for (let f = f0; f >= 0 && !path.has(f); f = rows[f][DOWN]) path.add(f);
    return [...path];
  }

  const lakeId = order.indexOf("gsl");
  const bearId = meta.streamNames.indexOf("Bear River");
  const bearMouth = rows.findIndex((r) => r[NAME] === bearId && r[DEST] === lakeId && r[DOWN] < 0 && r[PATH] === 0);
  const bearStart = rows.reduce((best, r, i) => {
    if (bearMouth < 0 || r[NAME] !== bearId || r[DEST] !== lakeId || r[PATH] <= rows[best][PATH]) return best;
    return downstream(i).at(-1) === bearMouth ? i : best;
  }, Math.max(0, bearMouth));

  function outlet(lastId) {
    const r = rows[lastId];
    if (r[DEST] !== lakeId || r[DOWN] >= 0 || r[PATH] !== 0) return null;
    for (let p = NP - 1; p >= 0; p--) {
      if (PT[3 * p] !== lastId) continue;
      const v = PT[3 * p + 1] + PT[3 * p + 2] - 1;
      return { x: XY[2 * v], y: XY[2 * v + 1], name: nameOf(lastId) };
    }
    return null;
  }

  function followFrom(f0) {
    const path = downstream(f0);
    const names = [];
    for (const f of path) { const n = meta.streamNames[rows[f][NAME]]; if (n && names[names.length - 1] !== n) names.push(n); }
    const lastId = path.at(-1), last = rows[lastId], k = order[rows[f0][DEST]];
    const inUtah = path.reduce((s, f) => s + rows[f][LEN], 0) * 0.621371;
    trace = new Set(path); iso = -1;
    // the drawn path stops where the network goes on unseen: into a reservoir or lake, or past the state line
    const endText = { gulf: 'to Mexico, then the Gulf', pacific: 'to the Pacific',
      gsl: 'to Great Salt Lake', sevier: 'to Sevier Lake', closed: 'to its desert sink' }[k];
    traceInfo = { start: nameOf(f0), names, k, inUtah: Math.round(inUtah), left: Math.round(last[PATH] * 0.621371), endText,
      lakeOutlet: k === "gsl" ? outlet(lastId) : null };
    recolor(); ctx.renderPanel();
  }

  world.panel = () => {
    const t = traceInfo;
    const traceHtml = t ? `<h4 style="margin-top:10px">Following ${t.start}</h4>
      <div>${t.names.length ? t.names.join(' → ') : 'unnamed streams'} → <b style="color:${meta.colors[t.k]}">${meta.names[t.k]}</b></div>
      <div class="hint" style="margin-top:4px">${fmt(t.inUtah)} river miles drawn here${t.left >= 1 ? `, then ${fmt(t.left)} more ${t.endText}` : ''}. </div>
      <div class="row" style="flex-wrap:wrap">
        ${t.k === "gsl" ? '<button id="d24-lake" type="button">See where it ends up</button>' : ""}
        <button id="d24-clear" type="button">Clear trace</button>
      </div>` : "";
    return `${bearMouth >= 0 ? '<button id="d24-bear" type="button">Trace the Bear River</button>' : ""}
      ${traceHtml}
      <h4 style="margin-top:10px">Share of Utah's stream miles</h4>
      ${order.map((k, i) => `<button type="button" class="row d24-dest" id="d24-dest-${i}" data-i="${i}" aria-pressed="${iso === i}" style="opacity:${iso < 0 || iso === i ? 1 : 0.45}"><span class="sw" style="background:${meta.colors[k]}"></span><span style="flex:1"><b>${meta.names[k]}</b><br><span style="opacity:.7">${meta.via[k]}</span></span><span class="big" style="font-size:22px;color:${meta.colors[k]}">${meta.share[k]}%</span></button>`).join('')}
      <div class="row" style="margin-top:8px"><button id="d24-flow" class="${flowOn ? 'on' : ''}">Flow ${flowOn ? 'on' : 'off'}</button>${iso >= 0 ? '<button id="d24-all">All destinations</button>' : ''}</div>
      <div class="hint">Stream color shows where the water ends up. Width shows mean annual flow. Choose a stream to trace it or a destination to isolate its streams. Dots show flow direction. Their speed and spacing are illustrative.</div>
      <div class="credit">Data: USGS/EPA NHDPlus V2 with EROM mean annual flow. Lakes: USGS NHD via UGRC; Great Salt Lake at 4,205 ft, USGS topobathymetric model.</div>`;
  };
  world.bind = () => {
    const bear = $("d24-bear");
    if (bear) bear.onclick = () => {
      followFrom(bearStart);
      const p = traceInfo.lakeOutlet;
      if (p) ctx.flyTo(viewOf(look(p.x, p.y), 270, 0.95));
    };
    const lake = $("d24-lake");
    if (lake) lake.onclick = () => {
      const inlet = traceInfo.lakeOutlet;
      ctx.openDay(8, (target) => target.arriveFromStream(inlet));
    };
    for (const el of document.querySelectorAll('.d24-dest')) el.onclick = () => { const i = +el.dataset.i; iso = iso === i ? -1 : i; trace = null; traceInfo = null; recolor(); ctx.renderPanel(); };
    const fl = $('d24-flow'); if (fl) fl.onclick = () => { flowOn = !flowOn; points.visible = flowOn; ctx.renderPanel(); };
    const al = $('d24-all'); if (al) al.onclick = () => { iso = -1; recolor(); ctx.renderPanel(); };
    const cl = $('d24-clear'); if (cl) cl.onclick = () => { trace = null; traceInfo = null; recolor(); ctx.renderPanel(); };
  };
  world.stop = () => {};
  recolor();
  return world;
}
