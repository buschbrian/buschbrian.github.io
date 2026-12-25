// Day 20, Hexagons: forty years of ground. Utah's land cover in 10-mile hexagons standing at mean elevation (8x, as
// on the card), each topped by its mosaic (rim the most common cover, centre the rarest) for 1985, 2005 and 2025.
// Hover a hexagon for its mix, click to pin it, fly into the card's six close-ups (their NAIP clips draped on the
// hexagon and the annual 1985-2025 series), and carry a lens that shows the 2025 pixels under the glyphs.
// Numbers are the posted map's; src/explore_prep_day20.py asserts them against the card.

const STORY = { water: 'Water and wetland', crops: 'Crops and pasture', developed: 'Developed', forest: 'Forest' };
const easeIO = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day20.json"];

export default async function build(ctx) {
  const { THREE, makeWorld, viewOf, look, surf, json, $, marchHeight } = ctx;
  const D = await json(XB + 'assets/explore/day20.json');
  const ORDER = D.order, YEARS = D.years, NY = YEARS.length;
  const pal = ORDER.map((k) => new THREE.Color(D.palette[k]));
  const H8 = (e) => e / 1000 * 8;   // the posted card's 8x

  const world = makeWorld({ id: 20, sky: 'earth', flat: true, tint: [0.5, 0.47, 0.43], relief: 0.3 });
  const lensWorld = makeWorld({ id: '20-lens', sky: 'earth', flat: true, tint: [0.5, 0.47, 0.43], relief: 0.3 });
  const scene = world.scene;

  // ---- walls: lit by a low south-west sun, darkening toward the base (a cheap ambient occlusion) ----
  const SUN = new THREE.Vector2(-0.62, -0.78).normalize();   // toward the sun, in plan (x east, y north)
  const wallBase = new THREE.Color('#5b5045');
  const wp = [], wc = [];
  for (const c of D.cells) {
    const h = H8(c.e);
    for (const ring of c.wall) {
      const n = ring.length / 2;
      let area = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += ring[2 * i] * ring[2 * j + 1] - ring[2 * j] * ring[2 * i + 1]; }
      const sgn = Math.sign(area) || 1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[2 * i], ay = ring[2 * i + 1], bx = ring[2 * j], by = ring[2 * j + 1];
        const nx = (by - ay) * sgn, ny = -(bx - ax) * sgn, nl = Math.hypot(nx, ny) || 1;
        const lit = 0.45 + 0.75 * Math.max(0, (nx * SUN.x + ny * SUN.y) / nl);
        const top = wallBase.clone().multiplyScalar(lit), bot = top.clone().multiplyScalar(0.42);
        wp.push(ax, 0, -ay, bx, 0, -by, bx, h, -by, ax, 0, -ay, bx, h, -by, ax, h, -ay);
        for (const col of [bot, bot, top, bot, top, top]) wc.push(col.r, col.g, col.b);
      }
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  wg.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
  scene.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

  // crisp edges round every top
  const ep = [];
  for (const c of D.cells) {
    const h = H8(c.e) + 0.05;
    for (const ring of c.wall) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; ep.push(ring[2 * i], h, -ring[2 * i + 1], ring[2 * j], h, -ring[2 * j + 1]); }
    }
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  scene.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: '#241f19', transparent: true, opacity: 0.55 })));

  // ---- a soft shadow on the flat ground, each hexagon's footprint thrown away from the sun by its height ----
  const [bx0, by0, bx1, by1] = D.nlcd.bounds;
  {
    const S = 2048, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const px = (x) => (x - bx0) / (bx1 - bx0) * S, py = (y) => (by1 - y) / (by1 - by0) * S;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    for (const c of D.cells) {
      const off = H8(c.e) * 0.9;   // km, thrown away from the sun
      for (const ring of c.wall) {
        g.beginPath();
        for (let i = 0; i < ring.length; i += 2) {
          const x = px(ring[i] - SUN.x * off), y = py(ring[i + 1] - SUN.y * off);
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.closePath(); g.fill();
      }
    }
    // Blur all the footprints in one pass. A blur filter left on for each fill costs one GPU pass per hexagon (1,023),
    // which can exhaust GPU memory and lose the WebGL context.
    const soft = document.createElement('canvas');
    soft.width = soft.height = S;
    const sg = soft.getContext('2d');
    sg.filter = 'blur(5px)';
    sg.drawImage(cv, 0, 0);
    const tex = new THREE.CanvasTexture(soft);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0, by1 - by0),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.rotation.x = -Math.PI / 2; m.position.set((bx0 + bx1) / 2, 0.02, -(by0 + by1) / 2);
    scene.add(m);
  }

  // ---- glyph tops, one mesh per year; the slider cross-fades neighbouring years ----
  const tops = YEARS.map((y, k) => {
    const tp = [], tc = [];
    for (const c of D.cells) {
      const h = H8(c.e) + 0.004 + 0.012 * k;
      for (const [gi, ring] of c.t[y]) {
        const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
        const col = pal[gi];
        for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) for (const v of t) { tp.push(pts[v].x, h, -pts[v].y); tc.push(col.r, col.g, col.b); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true,
      polygonOffset: true, polygonOffsetFactor: -1 - k, polygonOffsetUnits: -2 - 2 * k }));
    m.renderOrder = 1 + k;
    scene.add(m);
    return m;
  });

  // ---- the lens world: 1985, 2005, and 2025 NLCD pixels (200 m mode) on the same flat ground ----
  const lensTexes = {};
  for (const yr of YEARS) {   // clear until they load: the lens starts off
    const tex = ctx.pictureLater(`assets/explore/day20-nlcd-${yr}.webp`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
    lensTexes[yr] = tex;
  }
  const lensMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      texA: { value: lensTexes[YEARS[NY - 1]] },
      texB: { value: lensTexes[YEARS[NY - 1]] },
      mixT: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D texA, texB; uniform float mixT; varying vec2 vUv;
      void main() {
        vec4 a = texture2D(texA, vUv), b = texture2D(texB, vUv);
        vec4 c = mix(a, b, mixT);
        if (c.a < 0.01) discard;
        gl_FragColor = c;
        #include <colorspace_fragment>
      }`,
  });
  {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0, by1 - by0), lensMat);
    m.rotation.x = -Math.PI / 2; m.position.set((bx0 + bx1) / 2, 0.05, -(by0 + by1) / 2);
    lensWorld.scene.add(m);
  }
  world.lens = { target: lensWorld };

  // ---- the six close-ups: numbered pins, the NAIP clip on the hexagon top, a glide in ----
  const cellById = new Map(D.cells.map((c) => [c.id, c]));
  const pinTex = (n, col) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = col; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#f4efe6'; g.stroke();
    g.fillStyle = '#ffffff'; g.font = '700 64px Bahn, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 68);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const naipMeshes = new Map();
  for (const p of D.panels) {
    const c = cellById.get(p.id), h = H8(c.e);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinTex(p.n, D.palette[p.story]), depthTest: false, sizeAttenuation: false, transparent: true }));
    sp.scale.setScalar(0.034); sp.position.set(c.c[0], h + 14, -c.c[1]); sp.renderOrder = 20;
    scene.add(sp);
    const stem = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.c[0], h, -c.c[1]), new THREE.Vector3(c.c[0], h + 14, -c.c[1])]);
    scene.add(new THREE.Line(stem, new THREE.LineBasicMaterial({ color: '#f4efe6' })));
    p.pin = sp; p.cell = c;
  }
  const loader = new THREE.TextureLoader();
  async function naipFor(p) {
    if (naipMeshes.has(p.id)) return naipMeshes.get(p.id);
    const tex = await loader.loadAsync(XB + `assets/explore/${p.img}`);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
    const pts = []; for (let i = 0; i < p.ring.length; i += 2) pts.push(new THREE.Vector2(p.ring[i], p.ring[i + 1]));
    const h = H8(p.cell.e) + 0.06, pos = [], uv = [];
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) for (const v of t) { pos.push(pts[v].x, h, -pts[v].y); uv.push(p.uv[2 * v], p.uv[2 * v + 1]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
    m.renderOrder = 10; m.userData.want = 0;
    scene.add(m); naipMeshes.set(p.id, m);
    return m;
  }

  // ---- picking: which hexagon is under a ground point, and a heightfield the ray can march ----
  const BIN = 8, bins = new Map(), key = (a, b) => a * 100000 + b;
  for (const c of D.cells) {
    const k = key(Math.floor(c.c[0] / BIN), Math.floor(c.c[1] / BIN));
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(c);
  }
  const inRing = (r, x, y) => {
    let inside = false;
    for (let i = 0, j = r.length / 2 - 1; i < r.length / 2; j = i++) {
      const xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const hexAt = (x, y) => {
    const bx = Math.floor(x / BIN), by = Math.floor(y / BIN);
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (const c of bins.get(key(bx + dx, by + dy)) ?? []) {
      if (Math.abs(c.c[0] - x) > 12 || Math.abs(c.c[1] - y) > 12) continue;
      if (c.wall.some((r) => inRing(r, x, y))) return c;
    }
    return null;
  };
  const heightAt = (x, z) => { const c = hexAt(x, -z); return c ? H8(c.e) : surf(world.hv, x, z); };

  // ---- state: year (0..2 across the three snapshots), playback, selection, glide, lens mode, tile sort ----
  let yearF = NY - 1, playing = false, selected = null, glide = null, showImagery = true, allImagery = false;
  let lensYear = 'sync', tileSort = 'order';
  const panelDelta = (p) => {
    const j = ORDER.indexOf(p.story);
    return Math.abs((p.annual['2025'][j] ?? 0) - (p.annual['1985'][j] ?? 0));
  };
  const panelDevGain = (p) => {
    const j = ORDER.indexOf('developed');
    return (p.annual['2025'][j] ?? 0) - (p.annual['1985'][j] ?? 0);
  };
  const sortedPanels = () => {
    const arr = D.panels.slice();
    if (tileSort === 'change') arr.sort((a, b) => panelDelta(b) - panelDelta(a));
    else if (tileSort === 'developed') arr.sort((a, b) => panelDevGain(b) - panelDevGain(a));
    else if (tileSort === 'elev') arr.sort((a, b) => b.cell.e - a.cell.e);
    else arr.sort((a, b) => a.n - b.n);
    return arr;
  };
  const syncLensTexture = () => {
    if (lensYear !== 'sync' && lensTexes[lensYear]) {
      lensMat.uniforms.texA.value = lensTexes[lensYear];
      lensMat.uniforms.texB.value = lensTexes[lensYear];
      lensMat.uniforms.mixT.value = 0;
      return;
    }
    const i = Math.min(NY - 2, Math.floor(yearF)), t = yearF - i;
    lensMat.uniforms.texA.value = lensTexes[YEARS[i]];
    lensMat.uniforms.texB.value = lensTexes[YEARS[i + 1]];
    lensMat.uniforms.mixT.value = t;
  };
  const syncNaipTargets = () => {
    for (const p of D.panels) {
      const want = allImagery || (showImagery && selected && selected.id === p.id) ? 1 : 0;
      if (want > 0) naipFor(p).then((m) => { m.userData.want = allImagery || (showImagery && selected && selected.id === p.id) ? 1 : 0; });
      else if (naipMeshes.has(p.id)) naipMeshes.get(p.id).userData.want = 0;
    }
  };
  world.pickRev = 0;
  const setYear = (f) => {
    yearF = Math.max(0, Math.min(NY - 1, f));
    const i = Math.min(NY - 2, Math.floor(yearF)), t = yearF - i;
    tops.forEach((m, k) => {
      m.visible = k === i || (k === i + 1 && t > 0.001);
      m.material.opacity = k === i ? 1 : t;
      m.material.depthWrite = k === i;
    });
    syncLensTexture();
    world.pickRev++;
  };
  setYear(yearF);
  const yearLabel = () => {
    const i = Math.round(yearF);
    return Math.abs(yearF - i) < 0.02 ? YEARS[i] : `${YEARS[Math.floor(yearF)]}–${YEARS[Math.ceil(yearF)]}`;
  };
  // the card's rounding: whole percents, a decimal only under 1%
  const fmtPct = (v) => (v < 0.0005 ? '0%' : v < 0.01 ? (100 * v).toFixed(1) + '%' : Math.round(100 * v) + '%');
  const ft = (m) => Math.round(m / 0.3048).toLocaleString('en-US');

  function select(c, fly) {
    selected = c;
    syncNaipTargets();
    const p = c && D.panels.find((q) => q.id === c.id);
    if (c && fly) {
      const L = new THREE.Vector3(c.c[0], H8(c.e), -c.c[1]);
      const v = viewOf(L, p ? 46 : 90, 0.95);
      glide = { t: 0, T: 1.6, from: ctx.controls.object.position.clone(), fromT: ctx.controls.target.clone(), to: v.pos, toT: v.look };
      ctx.controls.enabled = false;
    }
    world.pickRev++;
    ctx.renderPanel();
  }

  world.update = (dt) => {
    if (playing) {
      setYear(yearF + dt / 2.2);
      if (yearF >= NY - 1) { playing = false; ctx.renderPanel(); }
      const s = $('d20-year'); if (s && document.activeElement !== s) s.value = yearF;
      const l = $('d20-ylabel'); if (l) l.textContent = yearLabel();
    }
    for (const m of naipMeshes.values()) m.material.opacity += (m.userData.want - m.material.opacity) * (1 - Math.exp(-dt * 6));
    if (glide) {
      glide.t += dt;
      const u = easeIO(clamp01(glide.t / glide.T)), cam = ctx.controls.object;
      cam.position.copy(glide.from).lerp(glide.to, u);
      ctx.controls.target.copy(glide.fromT).lerp(glide.toT, u);
      cam.lookAt(ctx.controls.target);
      if (u >= 1) { glide = null; ctx.controls.enabled = true; }
    }
    for (const p of D.panels) p.pin.material.opacity = selected && selected.id !== p.id ? 0.5 : 1;
  };
  world.stop = () => {
    playing = false;
    if (glide) { glide = null; ctx.controls.enabled = true; }
  };

  // clicks: pin a hexagon or fly to a close-up (only while Day 20 is the world on screen)
  const canvas = ctx.renderer.domElement;
  let down = null;
  const here = () => $('where')?.textContent === 'Inside day 20';
  const rayAt = (e) => {
    const r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), ctx.controls.object);
    return r;
  };
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !here() || glide || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const ray = rayAt(e);
    for (const p of D.panels) if (ray.intersectObject(p.pin, false).length) { select(p.cell, true); return; }
    const hit = marchHeight(ray, heightAt);
    const c = hit && hexAt(hit.x, -hit.z);
    select(c && selected && c.id === selected.id ? null : c, false);
  });

  world.pick = (ray) => {
    for (const p of D.panels) if (ray.intersectObject(p.pin, false).length) return `<b>${p.n} · ${p.name}</b><br>${p.context}<br><span style="color:#ffc79a">Click to fly in</span>`;
    const hit = marchHeight(ray, heightAt);
    const c = hit && hexAt(hit.x, -hit.z);
    if (!c) return null;
    const i = Math.round(yearF), s = c.s[YEARS[i]], s0 = c.s[YEARS[0]];
    const rows = ORDER.map((k, j) => ({ k, j })).filter(({ j }) => s[j] > 0.0005 || s0[j] > 0.0005)
      .sort((a, b) => s[b.j] - s[a.j]).slice(0, 4)
      .map(({ k, j }) => `<span style="color:${D.palette[k]}">■</span> ${D.names[k]} ${fmtPct(s0[j])} → <b>${fmtPct(s[j])}</b>`).join('<br>');
    return `<b>Hexagon ${c.id}</b> · mean ${ft(c.e)} ft<br>${YEARS[0]} → ${YEARS[i]}<br>${rows}<br><span style="opacity:.7">Click to pin</span>`;
  };

  // ---- panel ----
  const bar = (s) => `<div style="display:flex;height:10px;border-radius:2px;overflow:hidden;margin:2px 0 6px">${ORDER.map((k, i) => s[i] > 0 ? `<span style="width:${100 * s[i]}%;background:${D.palette[k]}"></span>` : '').join('')}</div>`;
  function sparkline(p) {
    const yrs = Object.keys(p.annual), W = 270, Hh = 64;
    const lines = p.lines.map((k) => {
      const i = ORDER.indexOf(k);
      const pts = yrs.map((y, j) => `${(j / (yrs.length - 1) * W).toFixed(1)},${(Hh - p.annual[y][i] * Hh).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${D.palette[k]}" stroke-width="2.4"/>`;
    }).join('');
    const nx = p.note ? ((p.note[0] - 1985) / 40 * W).toFixed(1) : null;
    const note = nx ? `<line x1="${nx}" x2="${nx}" y1="0" y2="${Hh}" stroke="#f4efe6" stroke-dasharray="3 3" opacity=".6"/><text x="${nx}" y="10" fill="#f4efe6" font-size="10" text-anchor="end" dx="-3">${p.note[1]}</text>` : '';
    return `<svg width="${W}" height="${Hh + 14}" style="display:block;margin:6px 0"><rect width="${W}" height="${Hh}" fill="rgba(255,255,255,.05)"/>${note}${lines}
      <text x="0" y="${Hh + 12}" fill="#9c9286" font-size="10">1985</text><text x="${W}" y="${Hh + 12}" fill="#9c9286" font-size="10" text-anchor="end">2025</text></svg>`;
  }
  world.view = viewOf(look(20, -78), 720, 0.78);
  world.panel = () => {
    const i = Math.round(yearF), st = D.state[YEARS[i]], s0 = D.state[YEARS[0]];
    const p = selected && D.panels.find((q) => q.id === selected.id);
    let detail = '';
    if (selected) {
      detail = `<h4 style="margin-top:10px">${p ? `${p.n} · ${p.name}` : `Hexagon ${selected.id}`}</h4>
        <div class="hint" style="margin-top:0">${p ? p.context + ' · ' : ''}Mean elevation ${ft(selected.e)} ft</div>
        ${YEARS.map((y) => `<div style="font-size:11px;opacity:.75">${y}</div>${bar(selected.s[y])}`).join('')}`;
      if (p) {
        detail += `<div class="row" style="justify-content:space-between"><b>Annual, 1985–2025</b><button id="d20-img">${showImagery ? 'Imagery on' : 'Imagery off'}</button></div>
          ${sparkline(p)}
          ${p.lines.map((k) => { const j = ORDER.indexOf(k); return `<div class="row"><span class="ln" style="border-top:3px solid ${D.palette[k]}"></span><span style="flex:1">${STORY[k] ?? D.names[k]}</span>${Math.round(100 * p.annual['1985'][j])}% → <b>${Math.round(100 * p.annual['2025'][j])}%</b></div>`; }).join('')}
          ${p.footnote ? `<div class="hint">${p.footnote.join(' ')}</div>` : ''}
          <div class="credit" style="margin-top:4px">Imagery: USDA NAIP ${p.naip_years.join(', ')} via USGS The National Map.</div>`;
      }
    }
    const ordered = sortedPanels();
    const curIdx = p ? ordered.findIndex((q) => q.id === p.id) : -1;
    return `<h4>Utah's land cover · <span id="d20-ylabel">${yearLabel()}</span></h4>
      <div class="row"><input id="d20-year" type="range" min="0" max="${NY - 1}" step="0.01" value="${yearF}" style="flex:1"><button id="d20-play">${playing ? 'Pause' : 'Play'}</button></div>
      <div class="row" style="justify-content:space-between;font-size:11px;opacity:.7;margin-top:-4px">${YEARS.map((y) => `<span>${y}</span>`).join('')}</div>
      <div class="row" style="margin-top:6px"><span style="flex:1">Lens raster</span><select id="d20-lens-yr" aria-label="NLCD year shown in the lens"><option value="sync"${lensYear === 'sync' ? ' selected' : ''}>Match slider</option>${YEARS.map((y) => `<option value="${y}"${lensYear === y ? ' selected' : ''}>${y} NLCD</option>`).join('')}</select></div>
      ${ORDER.map((k, j) => `<div class="row"><span class="sw" style="background:${D.palette[k]}"></span><span style="flex:1">${D.names[k]}</span>${(100 * s0[j]).toFixed(1)}% → <b>${(100 * st[j]).toFixed(1)}%</b></div>`).join('')}
      <h4 style="margin-top:10px">Six imagery tiles</h4>
      <div class="row" style="justify-content:space-between;gap:6px"><select id="d20-sort" aria-label="Sort close-up tiles" style="flex:1"><option value="order"${tileSort === 'order' ? ' selected' : ''}>Sort: Map order</option><option value="change"${tileSort === 'change' ? ' selected' : ''}>Sort: Largest shift</option><option value="developed"${tileSort === 'developed' ? ' selected' : ''}>Sort: Developed growth</option><option value="elev"${tileSort === 'elev' ? ' selected' : ''}>Sort: Highest elevation</option></select><button id="d20-all-img" class="${allImagery ? 'on' : ''}">${allImagery ? 'All NAIP on' : 'All NAIP'}</button></div>
      <div class="row" style="flex-wrap:wrap;gap:4px">${ordered.map((q) => `<button data-p="${q.id}" class="${selected && selected.id === q.id ? 'on' : ''}" title="${q.name}" style="border-color:${D.palette[q.story]}">${q.n}</button>`).join('')}${ordered.length ? `<button id="d20-prev" title="Previous tile">←</button><button id="d20-next" title="Next tile">→</button>` : ''}</div>
      ${detail}
      <div class="hint">10-mile hexagons. Height shows mean elevation at 8x vertical exaggeration, as on the card. Press L to carry a lens over the 1985, 2005, or 2025 NLCD rasters at 200 m. Sort and step through all six NAIP aerial imagery tiles above.</div>
      <div class="credit">Land cover: Annual NLCD Collection 1.2 (USGS EROS). Elevation: USGS 3DEP.</div>`;
  };
  world.bind = () => {
    const s = $('d20-year');
    s.oninput = () => { playing = false; setYear(+s.value); $('d20-ylabel').textContent = yearLabel(); };
    s.onchange = () => { setYear(Math.round(+s.value)); ctx.renderPanel(); };
    $('d20-play').onclick = () => { if (!playing && yearF >= NY - 1) setYear(0); playing = !playing; ctx.renderPanel(); };
    $('d20-lens-yr').onchange = (e) => { lensYear = e.target.value; syncLensTexture(); ctx.showLens(); };
    $('d20-sort').onchange = (e) => { tileSort = e.target.value; ctx.renderPanel(); };
    $('d20-all-img').onclick = () => { allImagery = !allImagery; syncNaipTargets(); ctx.renderPanel(); };
    for (const b of document.querySelectorAll('#panel button[data-p]')) b.onclick = () => select(D.panels.find((q) => q.id === +b.dataset.p).cell, true);
    const stepTile = (dir) => {
      const ord = sortedPanels();
      const idx = selected ? ord.findIndex((q) => q.id === selected.id) : -1;
      const next = ord[(idx + dir + ord.length) % ord.length];
      if (next) select(next.cell, true);
    };
    const bp = $('d20-prev'), bn = $('d20-next');
    if (bp) bp.onclick = () => stepTile(-1);
    if (bn) bn.onclick = () => stepTile(1);
    const im = $('d20-img');
    if (im) im.onclick = () => {
      showImagery = !showImagery;
      syncNaipTargets();
      ctx.renderPanel();
    };
  };
  world.labels = D.panels.map((p) => ({ text: p.name, p: new THREE.Vector3(p.cell.c[0], H8(p.cell.e) + 15, -p.cell.c[1]) }));
  return world;
}
