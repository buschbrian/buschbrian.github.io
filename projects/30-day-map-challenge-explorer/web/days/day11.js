// Day 11, Sound: Utah's five national parks as five blocks at one scale, colored by the sound people add in the National
// Park Service (NPS) model. Grids, outlines and roads are the full scene's files (/projects/park-sound/); the relief is
// its shading at 90 m (scripts/map-challenge-explorer/day11_shade.py). The ripple is drawn: its height follows the
// decibels people add, and it is not part of the model.
// Units: kilometers, x east, z south, y up, 3x vertical, one datum for every block.

const SOURCE = "/projects/park-sound/";
const CELL = 0.27, DATUM = 900;   // km, and the elevation in meters that sits on the floor
// Centers in km. The order west to east, and Arches north of Canyonlands, follow the map; the gaps do not.
const PARKS = [
  { code: "ZION", name: "Zion", x: -76, z: 22 },
  { code: "BRCA", name: "Bryce Canyon", x: -40, z: 22 },
  { code: "CARE", name: "Capitol Reef", x: -2, z: 0 },
  { code: "CANY", name: "Canyonlands", x: 49, z: 22 },
  { code: "ARCH", name: "Arches", x: 49, z: -40 },
];
// The full scene's two ramps.
const RISE = { min: 0, max: 12, colors: ["#21424f", "#354a70", "#6c4d8d", "#ac4e87", "#e06065", "#f58b4b", "#f8c05a", "#faf0b6"] };
const LEVEL = { min: 20, max: 42, colors: ["#162e3c", "#16556a", "#1c8292", "#43b2ac", "#7eddc0", "#d0fae6"] };
const MODES = [
  { name: "Natural quiet", people: 0, level: 1 },
  { name: "Today", people: 1, level: 1 },
  { name: "Added", people: 1, level: 0 },
];

const SWELL = "0.065";   // km of drawn ripple for each decibel added above 1.5
// The ripple, shared by the ground, the block sides and the lines on top, so they move together.
const WAVE = `
  uniform float clock, people, waves;
  float wave(vec2 p) {
    return 0.5 + 0.25 * sin(dot(p, vec2(1.6, 1.2)) - 2.6 * clock) + 0.25 * sin(dot(p, vec2(-0.76, 1.35)) - 1.9 * clock);
  }
  float swell(float rise, vec2 p) { return waves * max(rise * people - 1.5, 0.0) * ${SWELL} * wave(p); }`;

const percent = (share) => (100 * share).toFixed(2) + "%";

export default async function build(ctx) {
  const { THREE, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial, reducedMotion, marchHeight } = ctx;
  const get = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + " " + r.status);
    return r;
  };
  const gunzip = async (url) => new Response((await get(url)).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const loader = new THREE.TextureLoader();

  const figures = await (await get("/assets/data/day-11-figures.json")).json();
  const parks = await Promise.all(PARKS.map(async (p) => {
    const [sound, around, edge, context, shade] = await Promise.all([
      get(SOURCE + p.code + "-f32.bin").then((r) => r.arrayBuffer()),
      gunzip(SOURCE + p.code + "-around.bin").then((b) => new Float32Array(b)),
      gunzip(SOURCE + p.code + "-edge.bin").then((b) => new Uint16Array(b)),
      get(SOURCE + p.code + "-context.json").then((r) => r.json()),
      loader.loadAsync(XB + `assets/explore/day11-${p.code}.webp`),
    ]);
    return block({ ...p, sound, around, edge, context, shade });
  }));

  // One park's grid, unpacked as the full scene does it (sound.mjs): park cells first, the land around them apart.
  function block(p) {
    const [w, h] = new Uint16Array(p.sound, 0, 2), n = w * h, fig = figures.parks[p.code], count = fig.cells;
    const dem = new Uint16Array(p.sound, 4, n);
    const values = new DataView(p.sound, 4 + 2 * n, 8 * count), mask = new Uint8Array(p.sound, 4 + 2 * n + 8 * count);
    const natural = new Float32Array(n), rise = new Float32Array(n), inside = new Uint8Array(n);
    let k = 0, out = 0;
    for (let i = 0; i < n; i++) {
      const within = mask[i >> 3] & (128 >> (i % 8));
      let a, b;
      if (within) { a = values.getFloat32(4 * k, true); b = values.getFloat32(4 * (k++ + count), true); }
      else { a = p.around[out]; b = p.around[out++ + n - count]; }
      natural[i] = a; rise[i] = b - a; inside[i] = within ? 1 : 0;
    }
    if (k !== count || p.around.length !== 2 * (n - count)) throw new Error("Day 11 grid mismatch: " + p.code);

    // vertices at the cell corners: each takes the mean of the cells that meet there
    const nx = w + 1, ny = h + 1, height = new Float32Array(nx * ny), loud = new Float32Array(nx * ny);
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      let z = 0, s = 0, m = 0;
      for (let j = Math.max(0, r - 1); j <= Math.min(h - 1, r); j++) for (let i = Math.max(0, c - 1); i <= Math.min(w - 1, c); i++) {
        z += dem[j * w + i]; s += rise[j * w + i]; m++;
      }
      height[r * nx + c] = (z / m - DATUM) / 1000 * ctx.EX;
      loud[r * nx + c] = s / m;
    }
    const x0 = p.x - w * CELL / 2, z0 = p.z - h * CELL / 2;
    // bilinear over the corner grid, from fractional cell coordinates
    const sample = (grid, col, row) => {
      const c = Math.min(w - 1, Math.max(0, Math.floor(col))), r = Math.min(h - 1, Math.max(0, Math.floor(row)));
      const fx = Math.min(1, Math.max(0, col - c)), fy = Math.min(1, Math.max(0, row - r)), i = r * nx + c;
      return (grid[i] * (1 - fx) + grid[i + 1] * fx) * (1 - fy) + (grid[i + nx] * (1 - fx) + grid[i + nx + 1] * fx) * fy;
    };
    let top = 0;
    for (const v of height) top = Math.max(top, v);
    return { ...p, w, h, nx, ny, natural, rise, inside, height, loud, x0, z0, sample, top, width: w * CELL, depth: h * CELL,
      share: fig.share_at_or_above["6"] };
  }

  const uniforms = { clock: { value: 0 }, people: { value: 1 }, level: { value: 0 }, waves: { value: reducedMotion.matches ? 0 : 1 } };
  const rampTex = new THREE.DataTexture(new Uint8Array([RISE, LEVEL].flatMap(({ colors }) => {
    const c = colors.map((hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)));
    return Array.from({ length: 256 }, (_, i) => {
      const x = i / 255 * (c.length - 1), j = Math.min(Math.floor(x), c.length - 2);
      return [...c[j].map((v, k) => Math.round(v + (c[j + 1][k] - v) * (x - j))), 255];
    }).flat();
  })), 256, 2);
  rampTex.colorSpace = THREE.SRGBColorSpace;
  rampTex.magFilter = rampTex.minFilter = THREE.LinearFilter;
  rampTex.needsUpdate = true;

  const scene = new THREE.Scene();
  const ground = (b) => {
    const { w, h, nx, ny, x0, z0 } = b;
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = new Uint32Array(w * h * 6);
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      const i = r * nx + c;
      pos.set([x0 + c * CELL, b.height[i], z0 + r * CELL], 3 * i);
      uv.set([c / w, r / h], 2 * i);
    }
    let k = 0;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const a = r * nx + c;
      idx.set([a, a + nx, a + 1, a + nx, a + nx + 1, a + 1], k); k += 6;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("rise", new THREE.BufferAttribute(b.loud, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const cells = new Float32Array(4 * w * h);
    for (let i = 0; i < w * h; i++) cells.set([b.natural[i], b.rise[i], b.inside[i], 1], 4 * i);
    const data = new THREE.DataTexture(cells, w, h, THREE.RGBAFormat, THREE.FloatType);
    data.needsUpdate = true;
    b.shade.flipY = false;
    b.shade.anisotropy = 8;
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, relief: { value: b.shade }, cells: { value: data }, ramp: { value: rampTex },
        grid: { value: new THREE.Vector2(w, h) }, picked: { value: new THREE.Vector2(-1, -1) } },
      vertexShader: `${WAVE}
        attribute float rise;
        varying vec2 coord; varying float vSwell;
        void main() {
          coord = uv;
          vec3 p = position;
          vSwell = swell(rise, p.xz);
          p.y += vSwell;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      // the full scene's mix of relief and ramp, so the colors read the same in both
      fragmentShader: `
        uniform sampler2D relief, cells, ramp; uniform vec2 grid, picked; uniform float people, level, waves;
        varying vec2 coord; varying float vSwell;
        float gray(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        void main() {
          float h = texture2D(relief, coord).r;
          vec4 cell = texture2D(cells, coord);
          float added = cell.g * people;
          vec3 byRise = texture2D(ramp, vec2(clamp(added / ${RISE.max.toFixed(1)}, 0.0, 1.0) * 0.996 + 0.002, 0.25)).rgb;
          vec3 byLevel = texture2D(ramp, vec2(clamp((cell.r + added - ${LEVEL.min.toFixed(1)}) / ${(LEVEL.max - LEVEL.min).toFixed(1)}, 0.0, 1.0) * 0.996 + 0.002, 0.75)).rgb;
          vec3 color = mix(vec3(0.014, 0.027, 0.037), vec3(0.88, 0.72, 0.52), pow(h, 2.55));
          color = mix(color, mix(byRise, byLevel, level) * (0.24 + 2.2 * h * h), 0.9);
          // crests catch light and troughs fall off, so the motion reads from above; cells 6 dB or more up also glow
          float crest = waves * clamp((added - 1.5) / 6.0, 0.0, 1.0) * (vSwell / max(${SWELL} * (added - 1.5), 0.05) - 0.5);
          color *= 1.0 + 0.7 * crest;
          color *= 1.0 + 0.55 * smoothstep(5.0, 11.0, added) * (1.0 - level);
          if (cell.b < 0.5) color = mix(vec3(gray(color)), color, 0.6) * 0.36;
          if (floor(coord * grid) == picked) color = mix(color, vec3(1.0), 0.7);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, material);
    b.material = material;
    scene.add(mesh);
    walls(b);
  };

  // Block sides down to the shared floor, their top edge riding the ripple.
  function walls(b) {
    const { nx, ny } = b, ring = [];
    for (let c = 0; c < nx - 1; c++) ring.push([c, 0]);
    for (let r = 0; r < ny - 1; r++) ring.push([nx - 1, r]);
    for (let c = nx - 1; c > 0; c--) ring.push([c, ny - 1]);
    for (let r = ny - 1; r >= 0; r--) ring.push([0, r]);
    const pos = [], rise = [], depth = [];
    const at = ([c, r], top) => {
      const i = r * nx + c;
      pos.push(b.x0 + c * CELL, top ? b.height[i] : 0, b.z0 + r * CELL);
      rise.push(top ? b.loud[i] : 0);
      depth.push(top ? 0 : b.height[i]);
    };
    for (let i = 0; i + 1 < ring.length; i++) {
      const p = ring[i], q = ring[i + 1];
      at(p, true); at(q, true); at(q, false); at(p, true); at(q, false); at(p, false);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("rise", new THREE.Float32BufferAttribute(rise, 1));
    g.setAttribute("drop", new THREE.Float32BufferAttribute(depth, 1));
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, side: THREE.DoubleSide,
      vertexShader: `${WAVE}
        attribute float rise, drop;
        varying float vY, vDrop;
        void main() {
          vec3 p = position;
          p.y += swell(rise, p.xz);
          vY = p.y; vDrop = drop;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying float vY, vDrop;
        void main() {
          gl_FragColor = vec4(mix(vec3(0.004, 0.006, 0.011), vec3(0.030, 0.030, 0.034), smoothstep(0.0, 5.0, vY)), 1.0);
          #include <colorspace_fragment>
        }`,
    })));
  }

  // Lines over a block: the park boundary and the highways and main roads. Each end carries its cell's rise, so the line
  // lifts with the ground under it.
  function lines(b, paths, color, linewidth, opacity, order) {
    const pos = [], rise = [];
    for (const path of paths) {
      for (let i = 0; i + 3 < path.length; i += 4) {
        const [c, r, d, s] = path.slice(i, i + 4);
        const parts = Math.ceil(Math.hypot(d - c, s - r)) || 1;
        for (let k = 0; k < parts; k++) {
          for (const t of [k / parts, (k + 1) / parts]) {
            const col = c + (d - c) * t, row = r + (s - r) * t;
            pos.push(b.x0 + col * CELL, b.sample(b.height, col, row) + 0.07, b.z0 + row * CELL);
            rise.push(b.sample(b.loud, col, row));
          }
        }
      }
    }
    if (!pos.length) return;
    const g = new LineSegmentsGeometry().setPositions(pos);
    g.setAttribute("ends", new THREE.InstancedBufferAttribute(new Float32Array(rise), 2));
    const material = new LineMaterial({ color, linewidth, opacity, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { clock: uniforms.clock, people: uniforms.people, waves: uniforms.waves });
      shader.vertexShader = "attribute vec2 ends;\n" + WAVE + shader.vertexShader
        .replace("vec4( instanceStart, 1.0 )", "vec4( instanceStart + vec3( 0.0, swell( ends.x, instanceStart.xz ), 0.0 ), 1.0 )")
        .replace("vec4( instanceEnd, 1.0 )", "vec4( instanceEnd + vec3( 0.0, swell( ends.y, instanceEnd.xz ), 0.0 ), 1.0 )");
    };
    material.customProgramCacheKey = () => "d11-line";
    const obj = new LineSegments2(g, material);
    obj.renderOrder = order;
    obj.frustumCulled = false;
    scene.add(obj);
  }

  for (const b of parks) {
    ground(b);
    // outline and road coordinates are in 90 m steps (roads and outline ×32), a third of a cell
    const cells = (v) => v / 96;
    const outline = [];
    for (let i = 0; i < b.edge.length; i += 4) outline.push([...b.edge.subarray(i, i + 4)].map(cells));
    const roads = b.context.roads.map(({ path }) => {
      const out = [];
      for (let i = 0; i + 3 < path.length; i += 2) out.push(...path.slice(i, i + 4).map(cells));
      return out;
    });
    lines(b, roads, 0xf3e6cd, 1, 0.5, 1);
    lines(b, outline, 0xfffae1, 1.3, 0.85, 2);
  }

  // ---- dark around them: a low glow under the blocks, fading to black overhead ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }",
    fragmentShader: `varying vec3 vD;
      void main() {
        vec3 c = mix(vec3(0.0022, 0.0030, 0.0058), vec3(0.0085, 0.0125, 0.022), smoothstep(-1.0, -0.1, vD.y) * (1.0 - smoothstep(-0.1, 0.5, vD.y)));
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (grain - 0.5) / 255.0;
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);
  // a soft shadow on the floor under each block, over a faint wash, so they stand on one surface
  for (const b of parks) {
    const pad = 9, floor = new THREE.Mesh(new THREE.PlaneGeometry(b.width + 2 * pad, b.depth + 2 * pad).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { ext: { value: new THREE.Vector2(b.width / 2, b.depth / 2) }, pad: { value: pad } },
        vertexShader: "varying vec2 at; void main(){ at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: `uniform vec2 ext; uniform float pad; varying vec2 at;
          void main() {
            float d = length(max(abs(at) - ext, 0.0)) / pad;
            float a = pow(max(1.0 - d, 0.0), 2.0);
            gl_FragColor = vec4(0.045, 0.085, 0.12, 0.5 * a);
            #include <colorspace_fragment>
          }`,
      }));
    floor.position.set(b.x, -0.05, b.z);
    scene.add(floor);
  }

  // ---- camera views: fit a box into the part of the window the title and panel leave free ----
  const probe = new THREE.PerspectiveCamera(34, 1, 0.5, 4000);
  function fit(box, pitch) {
    const W = innerWidth, H = innerHeight, phone = W <= 720, tall = W < H;
    // free rectangle in pixels: left, top, right, bottom
    const [l, t, r, b] = phone ? [8, Math.min(250, H * 0.3), W - 8, H * 0.64 - 20] : tall ? [24, 110, W - 24, H - 400] : [30, 80, W - 372, H - 140];
    probe.aspect = W / H;
    probe.updateProjectionMatrix();
    const center = box.getCenter(new THREE.Vector3()), dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    const look = center.clone();
    let dist = 200;
    for (let pass = 0; pass < 6; pass++) {
      probe.position.copy(look).addScaledVector(dir, dist);
      probe.lookAt(look);
      probe.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of corners) {
        const q = c.clone().project(probe);
        const x = (q.x + 1) / 2 * W, y = (1 - q.y) / 2 * H;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const perPx = 2 * dist * Math.tan(17 * Math.PI / 180) / H;
      const right = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 1);
      look.addScaledVector(right, ((x0 + x1) / 2 - (l + r) / 2) * perPx).addScaledVector(up, -((y0 + y1) / 2 - (t + b) / 2) * perPx);
      dist *= Math.max((x1 - x0) / (r - l), (y1 - y0) / (b - t));
    }
    return { look, pos: look.clone().addScaledVector(dir, dist) };
  }
  const boxOf = (b) => new THREE.Box3(new THREE.Vector3(b.x0, 0, b.z0), new THREE.Vector3(b.x0 + b.width, b.top, b.z0 + b.depth));
  const overview = () => {
    const box = new THREE.Box3();
    for (const b of parks) box.union(boxOf(b));
    return fit(box, 0.74);
  };

  // ---- labels: the parks and their shares from far off, the full scene's places up close ----
  const labels = [];
  for (const b of parks) {
    labels.push({ text: innerWidth <= 720 ? b.name : `${b.name} · ${percent(b.share)}`, prio: 0, maxDist: 2000,
      p: new THREE.Vector3(b.x, b.sample(b.height, b.w / 2, 0) + 1.2, b.z0 - 0.5) });
    const stops = b.context.stops.map(({ name, at: [x, z] }) => ({ name, col: x / 96, row: z / 96 }));
    b.stops = stops;
    for (const s of stops) {
      labels.push({ text: s.name, prio: 1, maxDist: 75,
        p: new THREE.Vector3(b.x0 + s.col * CELL, b.sample(b.height, s.col, s.row) + 0.5, b.z0 + s.row * CELL) });
    }
  }

  // ---- hover: march the ray down onto the blocks ----
  const under = (x, z) => parks.find((b) => x >= b.x0 && x <= b.x0 + b.width && z >= b.z0 && z <= b.z0 + b.depth);
  const surfaceAt = (x, z) => { const b = under(x, z); return b ? b.sample(b.height, (x - b.x0) / CELL, (z - b.z0) / CELL) : 0; };
  let picked = null;
  function mark(b, col, row) {
    picked?.material.uniforms.picked.value.set(-1, -1);
    picked = b;
    b?.material.uniforms.picked.value.set(col, row);
  }
  function pick(raycaster) {
    const hit = marchHeight(raycaster, surfaceAt, 2000, 0.08);
    const b = hit && under(hit.x, hit.z);
    if (!b) { mark(null); return null; }
    const col = Math.min(b.w - 1, Math.floor((hit.x - b.x0) / CELL)), row = Math.min(b.h - 1, Math.floor((hit.z - b.z0) / CELL));
    const i = row * b.w + col, rise = b.rise[i], natural = b.natural[i];
    mark(b, col, row);
    const near = b.stops.find((s) => Math.hypot(s.col - col - 0.5, s.row - row - 0.5) * CELL < 1.2);
    const head = `<b>${b.inside[i] ? b.name : "Outside " + b.name}</b>${near ? "<br>Near " + near.name : ""}`;
    const added = `+${rise.toFixed(1)} dB`, today = (natural + rise).toFixed(1);
    const [main, rest] = [
      [`${natural.toFixed(1)} dBA natural`, `Today ${today} dBA · people add ${added}`],
      [`${today} dBA today`, `Natural ${natural.toFixed(1)} dBA · people add ${added}`],
      [`${added} added by people`, `Natural ${natural.toFixed(1)} · today ${today} dBA`],
    ][mode];
    return `${head}<br><b>${main}</b><br>${rest}<br>${fmt(Math.round(100 * 10 ** (-rise / 10)))}% of the listening area is left`;
  }

  // ---- panel ----
  let mode = 2;
  const legend = () => {
    const m = MODES[mode], ramp = m.level ? LEVEL : RISE;
    const ticks = m.level ? ["20 dBA", "31", "42+"] : ["0 dB added", "6", "12+"];
    return `<div style="height:10px;border-radius:5px;background:linear-gradient(90deg, ${ramp.colors.join()})"></div>
      <div class="row" style="justify-content:space-between;margin-top:2px">${ticks.map((s) => `<span>${s}</span>`).join("")}</div>`;
  };
  const hint = () => [
    "Human noise taken out of a modeled summer day. Nothing ripples.",
    "The modeled sound now.",
    "What people add over natural sound.",
  ][mode] + (mode && !reducedMotion.matches ? " The ripple is drawn; its height follows the added dB." : "");
  const small = "padding:4px 7px;font-size:11px;letter-spacing:.03em;text-transform:none";
  const panel = () => `<h4>Sound</h4>
    <div class="row" style="gap:5px" role="group" aria-label="Sound shown">${MODES.map((m, i) =>
      `<button type="button" id="d11-m${i}" class="${i === mode ? "on" : ""}" aria-pressed="${i === mode}" style="${small}">${m.name}</button>`).join("")}</div>
    <div id="d11-legend">${legend()}</div>
    <div class="hint" id="d11-hint" style="margin-top:2px">${hint()}</div>
    <h4>Cells with 6 dB or more added</h4>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">${parks.slice().sort((a, b) => b.share - a.share).map((b) =>
      `<button type="button" id="d11-${b.code}" style="${small};display:flex;justify-content:space-between;gap:4px" aria-label="Fly to ${b.name}, ${percent(b.share)}"><span>${b.name}</span><span>${percent(b.share)}</span></button>`).join("")}
      <span style="align-self:center;font-size:11px;opacity:.75;padding:0 7px">All Utah ${percent(figures.utah.share_at_or_above["6"])}</span></div>
    <div class="credit" style="margin-top:8px;padding-top:6px">NPS sound model (270 m, L50 dBA) · USGS 3DEP, 3x vertical · UGRC roads · GNIS, NPS and UGRC places</div>`;

  const goal = { people: 1, level: 0 };
  function setMode(i) {
    mode = i;
    goal.people = MODES[i].people;
    goal.level = MODES[i].level;
    if (reducedMotion.matches) Object.assign(uniforms.people, { value: goal.people }), Object.assign(uniforms.level, { value: goal.level });
    MODES.forEach((m, k) => {
      const button = $("d11-m" + k);
      button.classList.toggle("on", k === i);
      button.setAttribute("aria-pressed", String(k === i));
    });
    $("d11-legend").innerHTML = legend();
    $("d11-hint").textContent = hint();
    world.pickRev++;
  }

  const world = {
    id: 11, scene, sky, lineMats: [], labels, pick, panel, pickRev: 0,
    near: 0.5, far: 4000, minDist: 8, maxDist: 700, labelRange: 75, dof: false, bloomStrength: 0.22,
    get view() { return overview(); },
    bind() {
      MODES.forEach((m, i) => { $("d11-m" + i).onclick = () => setMode(i); });
      for (const b of parks) $("d11-" + b.code).onclick = () => ctx.flyTo(fit(boxOf(b), 0.7));
    },
    enter() {},
    tour() { setMode(2); },
    leave() { mark(null); },
    stop() {},
    update(dt) {
      const still = reducedMotion.matches, k = still ? 1 : 1 - Math.exp(-dt * 3.5);
      uniforms.waves.value = still ? 0 : 1;
      if (!still) uniforms.clock.value = (uniforms.clock.value + dt) % 1000;
      uniforms.people.value += (goal.people - uniforms.people.value) * k;
      uniforms.level.value += (goal.level - uniforms.level.value) * k;
    },
  };
  return world;
}
