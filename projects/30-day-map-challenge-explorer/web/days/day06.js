// Day 6, Vintage: Holmes's Zion, redrawn from USGS 3DEP after W. H. Holmes's 1882 plate
// ("The Temples and Towers of the Virgen," Atlas Sheet IV in C. E. Dutton's Monograph).
// Stands at Dutton's crest station looking N6.6°E across the Virgin River toward West Temple,
// Zion Canyon, and East Temple. Renders real 3DEP terrain in a live pen-and-ink / lithograph
// wash shader that crossfades into sunlit Navajo sandstone, with a carried lens showing the
// sandstone terrain directly through the 1882 drawing.

const PAPER = '#efe8d8';
const INK = '#241e18';
const WASH = '#a8a288';
const WATER = '#55707e';

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day06.json", "assets/explore/day06-dem.bin"];

export default async function build(ctx) {
  const { THREE, json, $, renderer, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const meta = await json(XB + 'assets/explore/day06.json');
  const g = meta.grid, cols = g.cols, rows = g.rows, cell = g.cell;

  const loadTex = async (path) => {
    const t = await ctx.picture(path);
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = false;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const [demBuf, normTex, shadeTex] = await Promise.all([
    ctx.buffer('assets/explore/day06-dem.bin'),
    loadTex('assets/explore/day06-norm.jpg'),
    loadTex('assets/explore/day06-shade.jpg'),
  ]);
  const q16 = new Uint16Array(demBuf);
  const dem = new Float32Array(cols * rows);
  for (let i = 0; i < dem.length; i++) dem[i] = g.zmin + q16[i] * g.zq;

  function zAt(x, y) {
    const c = x / cell, r = rows - y / cell;
    const cx = Math.min(cols - 2, Math.max(0, Math.floor(c)));
    const cy = Math.min(rows - 2, Math.max(0, Math.floor(r)));
    const fx = Math.min(1, Math.max(0, c - cx)), fy = Math.min(1, Math.max(0, r - cy));
    const a = dem[cy * cols + cx], b = dem[cy * cols + cx + 1];
    const d = dem[(cy + 1) * cols + cx], e = dem[(cy + 1) * cols + cx + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }

  // Terrain mesh in local km (x east, z south, y up at 1x — mesh.scale.y applies Holmes's 1.25x or 1.0x live)
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    pos[i * 3] = (c + 0.5) * cell / 1000;
    pos[i * 3 + 1] = dem[i] / 1000;
    pos[i * 3 + 2] = -(rows - r - 0.5) * cell / 1000;
    uv[i * 2] = (c + 0.5) / cols;
    uv[i * 2 + 1] = (r + 0.5) / rows;
  }
  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + cols;
    idx[k++] = a; idx[k++] = b; idx[k++] = a + 1;
    idx[k++] = b; idx[k++] = b + 1; idx[k++] = a + 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();

  const SUN = new THREE.Vector3(-Math.cos(35 * Math.PI / 180), Math.sin(35 * Math.PI / 180), 0.08).normalize();
  const makeTerrainMat = (initialStyle) => new THREE.ShaderMaterial({
    uniforms: {
      normTex: { value: normTex },
      shadeTex: { value: shadeTex },
      sunDir: { value: SUN },
      paper: { value: new THREE.Color(PAPER) },
      ink: { value: new THREE.Color(INK) },
      wash: { value: new THREE.Color(WASH) },
      style: { value: initialStyle },
      vexag: { value: meta.station.vexag },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vW; varying float vElevM;
      void main() {
        vUv = uv;
        vElevM = position.y * 1000.0;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform sampler2D normTex, shadeTex;
      uniform vec3 sunDir, paper, ink, wash;
      uniform float style, vexag;
      varying vec2 vUv; varying vec3 vW; varying float vElevM;
      float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 nm = texture2D(normTex, vUv).rgb;
        vec2 nxz = nm.rg * 2.0 - 1.0;
        vec3 n = normalize(vec3(nxz.x, sqrt(max(0.0, 1.0 - dot(nxz, nxz))), nxz.y));
        vec3 sh = texture2D(shadeTex, vUv).rgb; // r = sunlit, g = sky view, b = slope * 2.5
        float slope = sh.b / 2.5;
        float curv = (nm.b - 0.5) * 2.0;
        float ndl = max(dot(n, sunDir), 0.0);
        float dist = length(vW - cameraPosition);

        // ---- 1882 Holmes pen-and-ink + olive lithograph wash ----
        float dark = clamp(1.0 - (ndl * 0.65 * sh.r + 0.35 * sh.g), 0.0, 1.0);
        float fade = 1.0 - smoothstep(4.0, 32.0, dist) * 0.62;
        // Flat olive wash on shaded cliff faces (> 18 deg slope turned from the west sun)
        float washMask = smoothstep(0.08, 0.24, slope) * smoothstep(0.42, 0.58, dark);
        vec3 litho = mix(paper, wash, washMask * 0.52 * fade);
        // Geological horizontal strata contours (denser on steep Navajo sandstone cliffs)
        float strataFreq = mix(0.032, 0.068, smoothstep(0.15, 0.55, slope));
        float stPhase = fract(vElevM * strataFreq + sin(vW.x * 1.4 + vW.z * 1.1) * 0.12);
        float fw = max(fwidth(vElevM * strataFreq), 0.06);
        float strataLine = (1.0 - smoothstep(0.0, fw * 1.6, abs(stPhase - 0.5))) * smoothstep(0.06, 0.28, slope);
        // Vertical cliff hachures in shadow, following Holmes's pen strokes down talus and cliff faces
        float hachCoord = (vW.x * 54.0 - vW.z * 31.0);
        float hachFW = max(fwidth(hachCoord), 0.08);
        float hach = (1.0 - smoothstep(0.0, hachFW * 1.4, abs(fract(hachCoord) - 0.5))) * smoothstep(0.46, 0.78, dark) * smoothstep(0.12, 0.35, slope);
        // Crisp ridge and canyon rim ink lines from terrain curvature
        float ridge = smoothstep(0.16, 0.52, abs(curv)) * smoothstep(0.06, 0.22, slope);
        // Subtle paper grain
        float grain = (hash21(floor(gl_FragCoord.xy * 0.5)) - 0.5) * 0.025;
        float inkAmt = clamp((strataLine * 0.52 + hach * 0.45 + ridge * 0.58) * fade, 0.0, 0.88);
        litho = mix(litho, ink, inkAmt) + grain;
        litho = mix(litho, paper, smoothstep(14.0, 36.0, dist) * 0.72);

        // ---- Sunlit Navajo sandstone 3DEP ----
        vec3 rock = mix(vec3(0.58, 0.30, 0.21), vec3(0.80, 0.48, 0.34), smoothstep(1200.0, 1550.0, vElevM));
        rock = mix(rock, vec3(0.92, 0.85, 0.72), smoothstep(1680.0, 2020.0, vElevM));
        vec3 alb = pow(mix(vec3(0.55, 0.52, 0.42), rock, smoothstep(0.04, 0.22, slope)), vec3(2.2));
        vec3 light = vec3(1.0, 0.80, 0.58) * 2.0 * ndl * sh.r
                   + vec3(0.45, 0.56, 0.78) * 0.92 * sh.g
                   + vec3(0.18, 0.10, 0.06) * (1.0 - sh.r) * sh.g;
        light *= 1.0 + clamp(curv * 0.45, -0.22, 0.22);
        vec3 sand = 1.0 - exp(-alb * light * 1.15);
        vec3 hazeCol = vec3(0.68, 0.74, 0.82);
        sand = mix(sand, hazeCol, 1.0 - exp(-dist * 0.022));

        gl_FragColor = vec4(mix(litho, sand, style), 1.0);
        #include <colorspace_fragment>
      }`,
  });

  const makeSky = (paperTone) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(260, 40, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        paper: { value: new THREE.Color(PAPER) },
        style: { value: paperTone },
        sun: { value: SUN },
      },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform vec3 paper, sun; uniform float style; varying vec3 vD;
        void main() {
          float e = clamp(vD.y, -0.05, 1.0);
          vec3 lithoSky = mix(paper, paper * vec3(0.95, 0.94, 0.90), smoothstep(0.0, 0.65, e));
          vec3 daySky = mix(vec3(0.68, 0.74, 0.82), vec3(0.24, 0.42, 0.72), smoothstep(0.0, 0.55, e));
          daySky += vec3(1.0, 0.86, 0.66) * pow(max(dot(vD, sun), 0.0), 18.0) * 0.35;
          gl_FragColor = vec4(mix(lithoSky, daySky, style), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    s.renderOrder = -1;
    return s;
  };

  function buildScene(initialStyle) {
    const sc = new THREE.Scene();
    const skyMesh = makeSky(initialStyle);
    sc.add(skyMesh);
    const tmat = makeTerrainMat(initialStyle);
    const mesh = new THREE.Mesh(geo, tmat);
    mesh.scale.y = meta.station.vexag;
    sc.add(mesh);
    // Virgin River ribbon in muted 1880s USGS blue
    const rSegs = [];
    for (const line of meta.river ?? []) {
      for (let i = 0; i < line.length - 2; i += 2) {
        const x0 = line[i], y0 = line[i + 1], x1 = line[i + 2], y1 = line[i + 3];
        rSegs.push(x0 / 1000, (zAt(x0, y0) + 6) / 1000, -y0 / 1000, x1 / 1000, (zAt(x1, y1) + 6) / 1000, -y1 / 1000);
      }
    }
    let riverObj = null, riverMat = null;
    if (rSegs.length) {
      const rg = new LineSegmentsGeometry(); rg.setPositions(rSegs);
      riverMat = new LineMaterial({ color: WATER, linewidth: 2.6, worldUnits: false });
      riverObj = new LineSegments2(rg, riverMat);
      riverObj.scale.y = meta.station.vexag;
      riverObj.frustumCulled = false;
      riverObj.renderOrder = 2;
      sc.add(riverObj);
    }
    return { scene: sc, sky: skyMesh, tmat, mesh, riverObj, riverMat };
  }

  let style = 0;          // 0 = Holmes 1882 lithograph, 1 = Sunlit 3DEP sandstone
  let vexag = meta.station.vexag;
  let showPlate = false;

  const main = buildScene(0);
  const alt = buildScene(1);

  const V3 = (x, y, z) => new THREE.Vector3(x / 1000, (z * vexag) / 1000, -y / 1000);
  const st = meta.station;
  const azRad = st.az * Math.PI / 180;
  const stationView = () => {
    // Dutton's crest station looking N6.6°E across the Virgin River toward West Temple & Zion Canyon
    const eyeY = (st.ground + st.eye + 14) * vexag / 1000;
    const pos = new THREE.Vector3(st.x / 1000, eyeY, -st.y / 1000);
    const look = new THREE.Vector3(
      (st.x + Math.sin(azRad) * 10500) / 1000,
      ((st.ground + 340) * vexag) / 1000,
      -(st.y + Math.cos(azRad) * 10500) / 1000,
    );
    return { pos, look };
  };
  const overviewView = () => ({
    pos: new THREE.Vector3((st.x - 4500) / 1000, (st.ground + 3200) * vexag / 1000, -(st.y - 6800) / 1000),
    look: new THREE.Vector3((st.x + 2800) / 1000, (st.ground + 200) * vexag / 1000, -(st.y + 9200) / 1000),
  });

  const lensWorld = {
    id: '6-lens', scene: alt.scene, sky: alt.sky, lineMats: alt.riverMat ? [alt.riverMat] : [],
    labels: [], near: 0.02, far: 400, bloomStrength: 0.08, update() {}, enter() {},
  };

  const world = {
    id: 6, scene: main.scene, sky: main.sky, lineMats: main.riverMat ? [main.riverMat] : [],
    labels: [], near: 0.02, far: 400, minDist: 0.15, maxDist: 65,
    labelRange: 45, labelTone: 'day', hudTone: 'paper', bloomStrength: 0.06,
    view: stationView(),
    lens: { target: lensWorld, size: 0.72 },
    enter() {},
    update() {},
  };

  function syncLabels() {
    world.labels = meta.peaks.map((pk) => ({
      text: pk.name,
      p: V3(pk.x, pk.y, zAt(pk.x, pk.y) + 85),
    }));
  }
  syncLabels();

  function applyStyle(v) {
    style = v;
    main.tmat.uniforms.style.value = style;
    main.sky.material.uniforms.style.value = style;
    alt.tmat.uniforms.style.value = 1 - style;
    alt.sky.material.uniforms.style.value = 1 - style;
    world.hudTone = style < 0.5 ? 'paper' : '';
    $('experience')?.classList.toggle('paper-hud', style < 0.5);
    const sv = $('d06-stylev');
    if (sv) sv.textContent = style < 0.15 ? '1882 Lithograph' : style > 0.85 ? '3DEP Sandstone' : `${Math.round(style * 100)}% Sandstone`;
  }

  function applyVexag(v) {
    vexag = v;
    for (const s of [main, alt]) {
      s.mesh.scale.y = vexag;
      s.tmat.uniforms.vexag.value = vexag;
      if (s.riverObj) s.riverObj.scale.y = vexag;
    }
    for (const pk of meta.peaks) {
      const lbl = world.labels.find((l) => l.text === pk.name);
      if (lbl) lbl.p.copy(V3(pk.x, pk.y, zAt(pk.x, pk.y) + 85));
    }
    world.view = stationView();
  }

  // Standing gates to Day 5 (Canyon Overlook) and Day 14 (The Narrows)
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
    return [E - g.x0, Y - g.y0];
  };
  const gatePos = (lat, lon, h) => {
    const [x, y] = utm12n(lat, lon);
    return new THREE.Vector3(x / 1000, ((zAt(x, y) + 120) * vexag + h * 0.5) / 1000, -y / 1000);
  };
  world.gates = [
    { pos: gatePos(37.2134, -112.9436, 750), to: 5, label: 'Canyon Overlook, Day 5', size: 750 / 1000 },
    { pos: gatePos(37.2853, -112.9479, 750), to: 14, label: 'The Narrows, Day 14', size: 750 / 1000 },
  ];

  world.panel = () => `<h4>The Temples and Towers of the Virgin</h4>
    <div class="hint" style="margin-top:0">Dutton's 1882 crest station (${st.lat.toFixed(4)}° N, ${(-st.lon).toFixed(4)}° W), facing N${st.az.toFixed(1)}°E across the Virgin River.</div>
    <h4 style="margin-top:10px">Rendering style</h4>
    <div class="row" style="justify-content:space-between"><span>1882 Ink</span><span id="d06-stylev">${style < 0.15 ? '1882 Lithograph' : style > 0.85 ? '3DEP Sandstone' : `${Math.round(style * 100)}% Sandstone`}</span><span>Sandstone</span></div>
    <input id="d06-style" type="range" min="0" max="1" step="0.01" value="${style}">
    <div class="row" style="margin-top:6px"><button id="d06-vex-h" class="${vexag > 1.1 ? 'on' : ''}">1.25× Holmes</button><button id="d06-vex-1" class="${vexag <= 1.1 ? 'on' : ''}">1.0× True scale</button></div>
    <h4 style="margin-top:10px">Vantage</h4>
    <div class="row"><button id="d06-station">Holmes's crest</button><button id="d06-over">High overview</button></div>
    <div class="row" style="margin-top:6px"><button id="d06-plate" class="${showPlate ? 'on' : ''}">${showPlate ? 'Hide 1882 plate' : 'Compare 1882 plate'}</button></div>
    ${showPlate ? `<div style="margin-top:8px"><img src="${XB}assets/explore/${meta.plate}" alt="W. H. Holmes, The Temples and Towers of the Virgen, 1882" style="width:100%;border-radius:6px;border:1px solid var(--rule);display:block"><div class="hint" style="margin-top:4px">W. H. Holmes, Atlas Sheet IV (Julius Bien &amp; Co., 1882).</div></div>` : ''}
    <div class="hint">Press L to carry a lens comparing the 1882 pen-and-ink lithograph against sunlit Navajo sandstone 3DEP terrain.</div>
    <div class="credit">After W. H. Holmes (1882), in C. E. Dutton's Atlas. Terrain: USGS 3DEP 10 m and 1 m lidar. Names: USGS GNIS.</div>`;

  world.bind = () => {
    $('d06-style').oninput = (e) => applyStyle(+e.target.value);
    $('d06-vex-h').onclick = () => { applyVexag(meta.station.vexag); ctx.renderPanel(); };
    $('d06-vex-1').onclick = () => { applyVexag(1.0); ctx.renderPanel(); };
    $('d06-station').onclick = () => ctx.flyTo(stationView(), 1.4);
    $('d06-over').onclick = () => ctx.flyTo(overviewView(), 1.4);
    $('d06-plate').onclick = () => { showPlate = !showPlate; ctx.renderPanel(); };
  };

  return world;
}
