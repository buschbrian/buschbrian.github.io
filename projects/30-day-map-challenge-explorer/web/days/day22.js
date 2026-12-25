// Day 22, Projections: how long a mapped mile is on the ground. The ground shows SPCS2022, each place in its own zone
// (the card's 79 low-distortion zones, else its regional zone). The lens carried in front of you shows the same ground
// under one other system, chosen in the panel, so you can sweep it across Utah and see where that system drifts.
// Numbers are the posted proof's (src/explore_prep_day22.py asserts them): projection scale x elevation factor, 2 km grid.

const STOPS = [   // ft per mile, and the card's diverging ramp: teal for a mapped mile shorter than the ground's, brown longer
  [-8, '#0d3b37'], [-4, '#1f5f58'], [-2, '#3f8a80'], [-1, '#7fb5aa'], [-0.5, '#cfe0d8'], [0, '#eee6d6'],
  [0.5, '#ead6b6'], [1, '#d8b07e'], [2, '#b9834a'], [4, '#8a5728'], [8, '#5a3414'],
];
// City centers in the terrain's Albers coordinates, in kilometers.
const PLACES = [["Salt Lake City", 9.154, 84.949], ["Moab", 212.420, -156.332]];
const TYPE = { TM: ['#c06a2a', 'Transverse Mercator'], LC1: ['#1a8f80', 'Lambert conformal conic'], OMC: ['#8b4fc0', 'Oblique Mercator'] };

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day22.json", "assets/explore/day22.bin"];

export default async function build(ctx) {
  const { THREE, makeWorld, surf, viewOf, look, draped, json, $ } = ctx;
  const meta = await json(XB + 'assets/explore/day22.json');
  const buf = await ctx.buffer('assets/explore/day22.bin');
  const { rows, cols } = meta, n = rows * cols;
  const xy = new Float32Array(buf, 0, n * 2);
  // feet per mile per node, Float32, NaN where there is no value (Web Mercator's +1,300 to +1,800 survive whole)
  const sys = meta.systems.map((s, k) => ({ ...s, v: new Float32Array(buf, n * 8 + k * n * 4, n) }));
  const zoneOf = new Int8Array(buf, n * 8 + sys.length * n * 4, n);
  const has = (v) => v === v;

  // one grid, draped on the 2 km mesh, shared by the ground and the lens; each gets its own value attribute
  const pos = new Float32Array(n * 3), valid = new Float32Array(n);
  const inside = sys.find((s) => s.key === 'spc83').v;
  const attr = sys.map((s) => {
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const v = s.v[i]; a[2 * i] = has(v) ? v : 0; a[2 * i + 1] = has(v) ? 1 : 0; }
    return new THREE.BufferAttribute(a, 2);
  });
  const idx = [];
  for (let i = 0; i < n; i++) {
    const x = xy[2 * i], z = -xy[2 * i + 1];
    pos[3 * i] = x; pos[3 * i + 1] = surf(ctx.HV, x, z) + 0.15; pos[3 * i + 2] = z;
    valid[i] = has(inside[i]) ? 1 : 0;
  }
  // nodes binned by 2 km in the terrain's x, y, so a hover point finds its grid node without a raycast
  const BIN = 2, bins = new Map(), key = (bx, by) => bx * 100000 + by;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const k = key(Math.floor(xy[2 * i] / BIN), Math.floor(xy[2 * i + 1] / BIN));
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(i);
  }
  const nearestNode = (x, y) => {
    const bx = Math.floor(x / BIN), by = Math.floor(y / BIN);
    let best = -1, bd = 2.5 * 2.5;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of bins.get(key(bx + dx, by + dy)) ?? []) {
      const d = (xy[2 * i] - x) ** 2 + (xy[2 * i + 1] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    if (valid[a] + valid[b] + valid[d] + valid[e] < 3) continue;
    idx.push(a, d, b, b, d, e);
  }
  const position = new THREE.BufferAttribute(pos, 3), index = new THREE.Uint32BufferAttribute(idx, 1);
  const [x0, y0, x1, y1] = ctx.terrain.te.map((v) => v / 1000);
  const ramp = STOPS.map(([v, c]) => new THREE.Vector4(...new THREE.Color(c).toArray(), v));
  const overlay = () => new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { relief: { value: null }, ramp: { value: [] }, te: { value: new THREE.Vector4() } }]),
    fog: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: `#include <fog_pars_vertex>
      attribute vec2 val; varying vec2 vVal; varying vec2 vXY;
      void main(){ vVal = val; vXY = vec2(position.x, -position.z); vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      uniform sampler2D relief; uniform vec4 ramp[${STOPS.length}]; uniform vec4 te; varying vec2 vVal; varying vec2 vXY;
      void main(){
        if (vVal.y < 0.98) discard;
        float v = vVal.x;
        vec3 c = ramp[0].rgb;
        for (int i = 1; i < ${STOPS.length}; i++) c = mix(c, ramp[i].rgb, clamp((v - ramp[i - 1].w) / (ramp[i].w - ramp[i - 1].w), 0.0, 1.0));
        vec3 r = texture2D(relief, (vXY - te.xy) / (te.zw - te.xy)).rgb;
        float shade = 0.45 + 0.9 * dot(r, vec3(0.299, 0.587, 0.114));
        gl_FragColor = vec4(c * shade, 1.0);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const overlayFor = () => {
    const m = overlay();
    m.uniforms.relief.value = ctx.reliefTex; m.uniforms.ramp.value = ramp; m.uniforms.te.value.set(x0, y0, x1, y1);
    return m;
  };
  const meshFor = (k) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', position); g.setIndex(index); g.setAttribute('val', attr[k]);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, overlayFor()); m.frustumCulled = false;
    return m;
  };

  const own = sys.findIndex((s) => s.key === 'own');
  const world = makeWorld({ id: 22, sky: 'dusk', tint: [0.6, 0.6, 0.64], sat: 0.3, bloomStrength: 0.16 });
  const lensWorld = makeWorld({ id: '22-lens', sky: 'dusk', tint: [0.6, 0.6, 0.64], sat: 0.3, bloomStrength: 0.16 });
  const ground = meshFor(own);
  world.scene.add(ground);
  let lensK = sys.findIndex((s) => s.key === 'spc83');
  const lensMesh = meshFor(lensK);
  lensWorld.scene.add(lensMesh);
  const markerGeometry = new THREE.SphereGeometry(0.55, 12, 8);
  const markerMaterial = new THREE.MeshBasicMaterial({ color: "#ffc79a" });
  const markers = [world, lensWorld].map((sceneWorld) => {
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    marker.visible = false;
    sceneWorld.scene.add(marker);
    return marker;
  });
  let selectedPlace = -1;

  // the 79 zones, by projection type, on the ground; the 11 regional zones as thin lines in both
  for (const [t, [c]] of Object.entries(TYPE)) {
    const rings = meta.zones.filter((z) => z.type === t).flatMap((z) => z.rings);
    if (rings.length) draped(world, rings, { color: c, px: 2.2, lift: 1.0, maxStep: 1.0 });
  }
  for (const w of [world, lensWorld]) draped(w, meta.regional, { color: '#2b2622', px: 1.2, lift: 0.9, maxStep: 1.0, opacity: 0.7 });

  world.lens = { target: lensWorld, size: 0.85 };   // a big lens
  world.lensDefault = true;
  world.view = viewOf(look(20, -70), 640, 0.95);
  world.near = 0.3;
  const fmtFt = (v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : (v > 0 ? '+' : '') + v.toFixed(2));
  const pointValue = (v) => has(v) ? `${fmtFt(v)} ft/mi` : "No value";
  const within = (s) => `${Math.round(100 * s.share_within_1ft)}%`;
  world.panel = () => {
    const g = sys[own], l = sys[lensK];
    const place = PLACES[selectedPlace];
    const i = place ? nearestNode(place[1], place[2]) : -1;
    return `<h4>Map mile vs. ground mile (ft/mi)</h4>
      <div class="row" style="flex-wrap:wrap" role="group" aria-label="Compare at a place">
        ${PLACES.map(([name], k) => `<button id="d22-place-${k}" type="button" aria-pressed="${k === selectedPlace}">${name}</button>`).join("")}
      </div>
      <p id="d22-point" class="hint" aria-live="polite">${i < 0 ? "Choose a place to compare the two systems at the same point."
        : `<b>${place[0]}</b> · Nearest point on the 2 km grid<br>Ground: ${pointValue(g.v[i])} · Lens: ${pointValue(l.v[i])}<br>Lens minus ground: ${pointValue(l.v[i] - g.v[i])}`}</p>
      <div class="row"><span style="flex:1"><b>Ground:</b> ${g.label}</span><span class="big" style="font-size:22px">${within(g)}</span></div>
      <div class="hint" style="margin-top:0">of Utah within 1 ft/mi (range ${fmtFt(g.min)} to ${fmtFt(g.max)})</div>
      <div class="row" style="margin-top:8px"><span style="flex:1"><b>Lens:</b>
        <select id="d22-lens" aria-label="Projection shown in the lens">${sys.map((s, k) => k === own ? '' : `<option value="${k}"${k === lensK ? ' selected' : ''}>${s.label}</option>`).join('')}</select></span>
        <span class="big" style="font-size:22px">${within(l)}</span></div>
      <div class="hint" style="margin-top:0">${l.key === 'merc' ? 'Web Mercator is off this scale: +' + Math.round(l.min).toLocaleString('en-US') + ' to +' + Math.round(l.max).toLocaleString('en-US') + ' ft/mi.' : `Range: ${fmtFt(l.min)} to ${fmtFt(l.max)} ft/mi`}</div>
      <div class="row" style="margin-top:10px;gap:0">${STOPS.map(([, c]) => `<span style="flex:1;height:10px;background:${c}"></span>`).join('')}</div>
      <div class="row" style="justify-content:space-between;font-size:11px;opacity:.75;margin-top:2px"><span>shorter −4</span><span>±½</span><span>+4 longer</span></div>
      ${Object.values(TYPE).map(([c, t]) => `<div class="row"><span class="ln" style="border-top:3px solid ${c}"></span>${t} zones</div>`).join('')}
      <div class="hint">Values multiply projection scale by elevation factor on the posted 2 km grid. Press L or the Lens button to carry the lens. Use [ and ] to resize it. Hover for values at a point.</div>
      <div class="credit">Zones: NOAA NGS SPCS2022 (beta, NATRF2022) via UGRC SGID. Elevation: USGS 3DEP.</div>`;
  };
  world.bind = () => {
    const select = $("d22-lens");
    select.onchange = () => {
      lensK = Number(select.value);
      lensMesh.geometry.setAttribute("val", attr[lensK]);
      world.pickRev = (world.pickRev ?? 0) + 1;
      ctx.renderPanel();
    };
    for (const [k, [, x, y]] of PLACES.entries()) {
      $(`d22-place-${k}`).onclick = () => {
        const i = nearestNode(x, y);
        if (i < 0) return;
        selectedPlace = k;
        const target = look(xy[2 * i], xy[2 * i + 1]);
        for (const marker of markers) {
          marker.position.copy(target);
          marker.position.y += 0.8;
          marker.visible = true;
        }
        ctx.showLens();
        ctx.renderPanel();
        ctx.flyTo(viewOf(target, 130, 0.95));
      };
    }
  };
  world.pick = (ray) => {
    const hit = ctx.marchHeight(ray, (x, zz) => surf(ctx.HV, x, zz));
    if (!hit) return null;
    const i = nearestNode(hit.x, -hit.z);
    if (i < 0) return null;
    const zi = zoneOf[i], z = zi >= 0 ? meta.zones[zi] : null;
    const g = sys[own].v[i], l = sys[lensK].v[i];
    return `${z ? `<b>${z.name}</b> · ${TYPE[z.type]?.[1] ?? z.ptype}<br>` : '<b>Regional zone only</b><br>'}`
      + `Own zone: ${pointValue(g)} · ${sys[lensK].label}: ${pointValue(l)}`;
  };
  return world;
}
