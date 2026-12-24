// Day 19, Smell: the Grand Staircase from Kanab to Bryce Canyon as one cut block, with a 200-foot elevation band
// that finds the plants, and their scents, at one height. The block, plant groups and plates are those of
// /projects/scent-strata/ (in kilometres, 4x vertical as there; +x runs north-northeast). The rock is the card's layer
// cake: one dipping surface per contact, fitted to the geologic maps by scripts/map-challenge-explorer/day19_rock.py.

const SCENE = "/projects/scent-strata/";
const W = 797, H = 250, CW = 2390, CH = 750, CELL = 0.12;
const BASE = 2000, KY = 0.0003048 * 4;
const xOf = (i) => (i - 398) * CELL, zOf = (j) => (124.5 - j) * CELL, yOf = (ft) => (ft - BASE) * KY;

// The names, scent sentences, plates and colours of strata.mjs, in the order of the cover codes in block.bin.
const PLANTS = [
  ["Tamarisk", "Tamarisk", "Fragrant flowers.", "tamarisk", "#B76C98"],
  ["Blackbrush", "Blackbrush", "Aromatic leaves.", "blackbrush", "#C6844F"],
  ["Shadscale and sand sage", "Shadscale", "Crushed shadscale leaves can smell fishy. Sand sage has a pungent scent.", "shadscale-sandsage", "#F2E3BE"],
  ["Rabbitbrush", "Rabbitbrush", "Some people smell pineapple. Others smell rubber.", "rabbitbrush", "#E8D353"],
  ["Fremont cottonwood", "Cottonwood", "The buds have a fragrant resin.", "cottonwood", "#95C46D"],
  ["Bare rock", "Bare rock", "Rain on dry ground brings the smell of wet soil.", "desert-rain", "#D9AD9E"],
  ["Pinyon and juniper", "Pinyon", "Pinyon has an aromatic scent. The study found no reliable description for Utah juniper.", "pinyon-juniper", "#656F47"],
  ["Sagebrush", "Sagebrush", "Big sagebrush smells spicy and bitter.", "sagebrush", "#74B3B2"],
  ["Bigtooth maple and Gambel oak", "Maple-oak", "The study found no published scent description for either plant.", "maple-oak", "#E78674"],
  ["Ponderosa pine", "Ponderosa", "The bark smells of vanilla.", "ponderosa", "#4E8662"],
  ["Douglas-fir and white fir", "Firs", "The needles smell of citrus when you break them.", "fir", "#609BB2"],
  ["Bristlecone and limber pine", "Bristlecone", "Freshly cut limber pine smells of turpentine. This describes the cut wood only.", "bristlecone", "#B9A0D7"],
  ["Other cover", "Other", "Land outside the twelve classes on the poster.", null, "#424853"]
];
// Oldest first, with the card's colours.
const ROCKS = [
  ["Chocolate Cliffs", "Triassic", "#ff22ea"],
  ["Vermilion Cliffs", "Triassic to Jurassic", "#e59cfb"],
  ["White Cliffs", "Jurassic", "#3fd0ff"],
  ["Carmel slopes", "Jurassic", "#00b0c2"],
  ["Gray Cliffs", "Cretaceous", "#46b800"],
  ["Pink Cliffs", "Paleogene", "#ffa564"]
];

async function unzip(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + " " + response.status);
  const blob = await response.blob();
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return new Response(a === 0x1f && b === 0x8b ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob.stream()).arrayBuffer();
}

export default async function build(ctx) {
  const { THREE, json, $, fmt, controls, reducedMotion, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const [bytes, geo, rock] = await Promise.all([unzip(SCENE + "block.bin"), json(SCENE + "geography.json"), json(XB + "assets/explore/day19.json")]);
  const feet = new Uint16Array(bytes, 0, W * H);
  const cover = new Uint8Array(bytes, W * H * 2, CW * CH);

  const feetAt = (i, j) => {
    const a = Math.min(W - 2, Math.max(0, Math.floor(i))), b = Math.min(H - 2, Math.max(0, Math.floor(j)));
    const u = i - a, v = j - b, k = b * W + a;
    return (feet[k] * (1 - u) + feet[k + 1] * u) * (1 - v) + (feet[k + W] * (1 - u) + feet[k + W + 1] * u) * v;
  };
  const plantAt = (i, j) => cover[Math.min(CH - 1, Math.round(j * 3)) * CW + Math.min(CW - 1, Math.round(i * 3))];
  const rockAt = (i, j, ft) => {
    const x = i / (W - 1), y = j / (H - 1);
    let top = -Infinity, n = 0;
    for (const p of rock.planes) {
      top = Math.max(top, p[0] + p[1] * x + p[2] * y + p[3] * x * x + p[4] * x * y);
      if (ft / 1000 > top) n++;
    }
    return n;
  };

  // The same samples and shares as the full scene: every 120 m terrain sample of the block, in a band of 200 feet.
  const bins = new Map();
  for (let v = 4700; v <= 9500; v += 100) bins.set(v, new Array(PLANTS.length).fill(0));
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const ft = feet[j * W + i], k = plantAt(i, j);
    for (let v = Math.floor(ft / 100) * 100; v <= Math.floor(ft / 100) * 100 + 100; v += 100) if (bins.has(v)) bins.get(v)[k]++;
  }
  const whole = new Array(PLANTS.length).fill(0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) whole[plantAt(i, j)]++;

  const placeAt = (name) => { const [c, r] = geo.places[name]; return { i: c / 3, j: r / 3, ft: feetAt(c / 3, r / 3) }; };
  const kanab = placeAt("Kanab"), bryce = placeAt("Bryce Canyon City");
  const FROM = Math.round(kanab.ft / 100) * 100, TO = Math.round(bryce.ft / 100) * 100;

  // ---------------- the block ----------------
  const scene = new THREE.Scene();
  const plantTex = (() => {
    const rgb = PLANTS.map((p) => [1, 3, 5].map((k) => parseInt(p[4].slice(k, k + 2), 16)));
    const data = new Uint8Array(CW * CH * 4);
    for (let k = 0; k < cover.length; k++) data.set(rgb[cover[k]], k * 4), data[k * 4 + 3] = 255;
    const t = new THREE.DataTexture(data, CW, CH);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 8; t.needsUpdate = true;
    return t;
  })();
  const uniforms = {
    plantMap: { value: plantTex },
    rockColor: { value: ROCKS.map((r) => new THREE.Color(r[2])) },
    planes: { value: rock.planes.flat() },
    plants: { value: 0 },
    band: { value: FROM },
    lit: { value: 0 }
  };
  const material = (wall) => new THREE.ShaderMaterial({
    uniforms,
    defines: wall ? { WALL: 1 } : {},
    side: wall ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: `
      attribute float open;
      varying vec3 at, face;
      varying float sky;
      void main() {
        at = position;
        face = normal;
        sky = open;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D plantMap;
      uniform vec3 rockColor[6];
      uniform float planes[25];
      uniform float plants, band, lit;
      varying vec3 at, face;
      varying float sky;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float line(float v) {   // 1 on each whole number of v, faded out where the lines would crowd
        float w = max(fwidth(v), 1e-4);
        return (1.0 - smoothstep(0.4, 1.4, abs(fract(v + 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.2, 0.55, w));
      }
      void main() {
        float ft = at.y / ${KY} + ${BASE}.0;
        float i = at.x / ${CELL} + 398.0, j = 124.5 - at.z / ${CELL};
        float x = i / ${W - 1}.0, y = j / ${H - 1}.0, k = ft / 1000.0;
        float top = -1e6, under = -1e6, contact = 1e6;
        int group = 0;
        for (int n = 0; n < 5; n++) {
          int o = n * 5;
          top = max(top, planes[o] + planes[o + 1] * x + planes[o + 2] * y + planes[o + 3] * x * x + planes[o + 4] * x * y);
          if (k > top) { group = n + 1; under = top; }
          contact = min(contact, abs(k - top));
        }
        vec3 stone = rockColor[0];
        for (int n = 1; n < 6; n++) if (group == n) stone = rockColor[n];
        float grain = hash(floor(vec2(i * 9.0 + j * 9.0, ft / 12.0)));
        vec3 n = normalize(face);
        vec3 color;
      #ifdef WALL
        // bedding parallel to the contact below, a dark seam on each contact, and grain
        float bed = (k - (group == 0 ? 0.0 : under)) / 0.16;
        float beds = hash(vec2(floor(bed), float(group)));
        vec3 base = plants > 0.5 ? mix(vec3(0.19, 0.13, 0.10), vec3(0.33, 0.22, 0.15), beds) : stone * (0.72 + 0.34 * beds);
        base *= 1.0 - 0.32 * line(bed);
        if (plants < 0.5) base *= mix(0.3, 1.0, smoothstep(0.0, 1.5, contact / max(fwidth(k), 1e-4)));
        base *= 0.9 + 0.2 * grain;
        float sun = max(dot(n, normalize(vec3(-0.45, 0.35, 0.82))), 0.0);
        color = base * (0.22 + 0.68 * sun) * mix(0.55, 1.0, smoothstep(0.0, 3.2, at.y));
      #else
        vec3 base = plants > 0.5 ? texture2D(plantMap, vec2((3.0 * i + 0.5) / ${CW}.0, (3.0 * j + 0.5) / ${CH}.0)).rgb : stone;
        base *= 1.0 - (plants > 0.5 ? 0.14 : 0.34) * line(ft / 200.0);
        vec3 steep = normalize(n * vec3(1.8, 1.0, 1.8));   // a little more relief than the mesh has
        float sun = max(dot(steep, normalize(vec3(-0.7, 0.52, 0.48))), 0.0);
        color = base * (mix(vec3(0.1, 0.13, 0.28), vec3(0.3, 0.34, 0.45), n.y) * sky + vec3(1.38, 1.27, 1.12) * sun * mix(0.6, 1.0, sky));
      #endif
        float w = max(fwidth(ft), 1.0);
        float off = abs(ft - band) - 100.0;
        float inside = 1.0 - smoothstep(-w, w, off);
        float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
        vec3 rest = mix(vec3(grey) * vec3(0.72, 0.82, 1.2), color, 0.35) * 0.4 + vec3(0.003, 0.005, 0.016);
        vec3 glow = color * (plants > 0.5 ? 1.45 : 1.12) + base * (plants > 0.5 ? 0.5 : 0.2) + 0.015;
        float rim = (1.0 - smoothstep(0.5, 1.4, abs(off) / w)) * (1.0 - smoothstep(20.0, 75.0, w));
        vec3 banded = mix(mix(rest, glow, inside), vec3(0.93, 0.9, 0.8), rim * 0.7);
        gl_FragColor = vec4(mix(color, banded, lit), 1.0);
        #include <colorspace_fragment>
      }`
  });

  // top: the 120 m grid, with the share of sky each point sees from the slopes around it
  {
    const position = new Float32Array(W * H * 3), open = new Float32Array(W * H), index = new Uint32Array((W - 1) * (H - 1) * 6);
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (let j = 0, k = 0; j < H; j++) for (let i = 0; i < W; i++, k++) {
      position.set([xOf(i), yOf(feet[k]), zOf(j)], k * 3);
      let hidden = 0;
      for (const [a, b] of around) {
        let slope = 0;
        for (let r = 1; r <= 16; r *= 2) {
          const u = i + a * r, v = j + b * r;
          if (u < 0 || v < 0 || u >= W || v >= H) break;
          slope = Math.max(slope, (feet[v * W + u] - feet[k]) * KY / (r * CELL * Math.hypot(a, b)));
        }
        hidden += Math.atan(slope);
      }
      open[k] = Math.exp(-hidden * 0.3);
    }
    for (let j = 0, n = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++, n += 6) {
      const a = j * W + i;
      index.set([a, a + 1, a + W, a + 1, a + W + 1, a + W], n);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("open", new THREE.BufferAttribute(open, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, material(false)));
  }
  // the four cut faces
  {
    const position = [], normal = [];
    const cut = (count, cell, out) => {
      for (let n = 0; n < count - 1; n++) {
        const [a, b] = [cell(n), cell(n + 1)].map(([i, j]) => ({ x: xOf(i), y: yOf(feet[j * W + i]), z: zOf(j) }));
        for (const [p, y] of [[a, 0], [b, 0], [b, b.y], [a, 0], [b, b.y], [a, a.y]]) position.push(p.x, y, p.z), normal.push(...out);
      }
    };
    cut(W, (n) => [n, 0], [0, 0, 1]);
    cut(W, (n) => [n, H - 1], [0, 0, -1]);
    cut(H, (n) => [0, n], [-1, 0, 0]);
    cut(H, (n) => [W - 1, n], [1, 0, 0]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute("open", new THREE.Float32BufferAttribute(new Float32Array(position.length / 3).fill(1), 1));
    scene.add(new THREE.Mesh(g, material(true)));
  }
  const X0 = xOf(0), X1 = xOf(W - 1), Z0 = zOf(H - 1), Z1 = zOf(0);
  // the lit lip of the cut, and a soft shadow well below, so the block floats
  const lineMats = [];
  const fat = (points, color, linewidth, opacity) => {
    const g = new LineSegmentsGeometry(); g.setPositions(points);
    const m = new LineMaterial({ color, linewidth, worldUnits: false, transparent: true, opacity, depthWrite: false });
    const line = new LineSegments2(g, m);
    line.renderOrder = 2; line.frustumCulled = false;
    scene.add(line); lineMats.push(m);
  };
  {
    const edge = [];
    const run = (count, cell) => {
      for (let n = 0; n < count - 1; n++) for (const [i, j] of [cell(n), cell(n + 1)]) edge.push(xOf(i), yOf(feet[j * W + i]) + 0.02, zOf(j));
    };
    run(W, (n) => [n, 0]); run(H, (n) => [0, n]); run(H, (n) => [W - 1, n]);
    fat(edge, "#f4ecda", 1.1, 0.6);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0 + 24, Z1 - Z0 + 24).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { size: { value: new THREE.Vector2((X1 - X0) / 2, (Z1 - Z0) / 2) } },
      vertexShader: `varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec2 size; varying vec2 at;
        void main() {
          float d = length(max(abs(at) - size + 3.0, 0.0)) - 3.0;
          gl_FragColor = vec4(0.0, 0.0, 0.004, 0.8 * (1.0 - smoothstep(-4.0, 10.0, d)));
          #include <colorspace_fragment>
        }`
    }));
    shadow.position.y = -5;
    scene.add(shadow);
  }
  // Bryce Canyon National Park, as outlined on the poster
  {
    const points = [];
    for (const ring of geo.rings) for (let n = 1; n < ring.length; n++) {
      const [a, b] = [ring[n - 1], ring[n]], count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let q = 0; q < count; q++) for (const t of [q / count, (q + 1) / count]) {
        const i = (a[0] + (b[0] - a[0]) * t) / 3, j = (a[1] + (b[1] - a[1]) * t) / 3;
        points.push(xOf(Math.min(W - 1, i)), yOf(feetAt(Math.min(W - 1, i), j)) + 0.12, zOf(j));
      }
    }
    fat(points, "#ffffff", 1.8, 0.95);
  }
  const labels = [["Kanab", kanab, 2.2], ["Bryce Canyon City", bryce, 3.6], ["Rainbow Point", placeAt("Rainbow Point"), 1.8]].map(([name, p, rise], n) => {
    const foot = new THREE.Vector3(xOf(p.i), yOf(p.ft), zOf(p.j)), head = foot.clone().setY(foot.y + rise);
    fat([...foot.toArray(), ...head.toArray()], "#f4ecda", 1.2, 0.9);
    return { text: `${name} · ${fmt(Math.round(p.ft / 10) * 10)} ft`, p: head, prio: n };
  });

  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { deep: { value: new THREE.Color("#04071a") }, mid: { value: new THREE.Color("#0b1236") } },
    vertexShader: `varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 deep, mid; varying vec3 d;
      void main() {
        vec3 c = mix(mid, deep, smoothstep(0.0, 0.75, abs(normalize(d).y + 0.42)));
        float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(c * (1.0 + noise * 0.05), 1.0);
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // ---------------- the view: fit the block into the part of the window the title and panel leave free ----------------
  const fitPoints = [];
  for (const i of [0, 100, 200, 300, 400, 500, 600, 700, W - 1]) for (const j of [0, 125, H - 1]) {
    fitPoints.push(new THREE.Vector3(xOf(i), yOf(feet[j * W + i]), zOf(j)), new THREE.Vector3(xOf(i), 0, zOf(j)));
  }
  function view() {
    const width = innerWidth, height = innerHeight, phone = width <= 720;
    const toph = 183;   // the button rows on a phone once the day is open, which the way in has not measured yet
    const [left, right, top, bottom] = phone
      ? [8, width - 52, toph + 84, height * 0.64 - 24]
      : [30, width - 350, 100, height - (height > 700 ? 170 : 110)];
    const az = (phone ? 64 : 34) * Math.PI / 180, pitch = (phone ? 36 : 28) * Math.PI / 180;
    const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(pitch), Math.sin(pitch), Math.cos(az) * Math.cos(pitch));
    const eye = new THREE.PerspectiveCamera(controls.object.fov, width / height, 1, 2000);
    const look = new THREE.Vector3(0, 4, 0), p = new THREE.Vector3();
    let dist = 150;
    for (let pass = 0; pass < 10; pass++) {
      eye.position.copy(look).addScaledVector(dir, dist); eye.lookAt(look); eye.updateMatrixWorld();
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      for (const q of fitPoints) {
        p.copy(q).project(eye);
        const x = (p.x + 1) / 2 * width, y = (1 - p.y) / 2 * height;
        a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y);
      }
      const px = 2 * dist * Math.tan(eye.fov * Math.PI / 360) / height;
      look.addScaledVector(p.setFromMatrixColumn(eye.matrixWorld, 0), ((a + b) - (left + right)) / 2 * px);
      look.addScaledVector(p.setFromMatrixColumn(eye.matrixWorld, 1), -((c + d) - (top + bottom)) / 2 * px);
      dist *= Math.max((b - a) / (right - left), (d - c) / Math.max(120, bottom - top));
    }
    return { look, pos: look.clone().addScaledVector(dir, dist) };
  }

  // ---------------- state and panel ----------------
  let on = false, sweep = -1, opened = false, shown = TO, listed = "";
  const world = { id: 19, scene, sky, lineMats, labels, portals: [], pickRev: 0, near: 0.5, far: 2000, minDist: 8, maxDist: 450,
    labelRange: 900, dof: false, bloomStrength: 0.06 };
  Object.defineProperty(world, "view", { get: view, enumerable: true });

  const share = (n, total) => total < 30 ? String(n) : n === 0 ? "0%" : n * 100 < total ? "<1%" : Math.round(100 * n / total) + "%";
  function refresh() {
    world.pickRev++;
    if (!$("d19-range")) return;
    $("d19-range").textContent = on ? `${fmt(shown - 100)}–${fmt(shown + 100)} ft` : "All elevations";
    $("d19-all").classList.toggle("on", !on);
    $("d19-all").setAttribute("aria-pressed", String(!on));
    $("d19-band").value = shown;
    $("d19-band").setAttribute("aria-valuetext", $("d19-range").textContent);
    const plantsOn = uniforms.plants.value > 0;
    for (const [id, yes] of [["d19-rock", !plantsOn], ["d19-plants", plantsOn]]) {
      $(id).classList.toggle("on", yes);
      $(id).setAttribute("aria-pressed", String(yes));
    }
    const key = `${on}|${shown}|${plantsOn}`;
    if ($("d19-list").dataset.key === key && listed === key) return;
    listed = $("d19-list").dataset.key = key;
    const counts = on ? bins.get(shown) : whole;
    const total = counts.reduce((a, b) => a + b, 0);
    const top = counts.map((n, k) => [n, k]).filter(([n, k]) => n && PLANTS[k][3]).sort((a, b) => b[0] - a[0]).slice(0, 3);
    $("d19-head").textContent = on ? (total < 30 ? "In this band (samples)" : "Most common in this band") : "Most common on the block";
    $("d19-list").innerHTML = top.map(([n, k]) => {
      const [name, , scent, plate, color] = PLANTS[k];
      return `<div class="row" style="align-items:flex-start;margin:4px 0">
        <img src="${SCENE}plates/${plate}.webp" alt="" width="28" height="28" style="flex:none;border-radius:50%;background:#efe8da;border:2px solid ${color};object-fit:cover">
        <span style="font-size:11px;line-height:1.22"><b style="font-size:12px">${name}</b> ${share(n, total)}<br><span style="opacity:.78">${scent}</span></span></div>`;
    }).join("") || `<div class="hint">No plant groups here.</div>`;
    $("d19-legend").style.gridTemplateColumns = `repeat(${plantsOn ? 4 : 3}, auto)`;
    $("d19-legend").innerHTML = (plantsOn ? PLANTS.slice(0, 12).map((p) => [p[1], p[4]]) : [...ROCKS].reverse().map((r) => [r[0], r[2]]))
      .map(([name, color]) => `<span style="display:flex;align-items:center;gap:4px;white-space:nowrap"><i class="sw" style="width:8px;height:8px;background:${color}"></i>${name}</span>`).join("");
    }
  const setBand = (ft) => { uniforms.band.value = ft; shown = Math.round(ft / 100) * 100; on = true; refresh(); };
  const showAll = () => { sweep = -1; on = false; uniforms.lit.value = 0; refresh(); };
  const finish = () => { if (sweep >= 0) showAll(); };

  world.enter = () => {
    if (opened) return;
    opened = true;
    if (reducedMotion.matches) showAll(); else { sweep = 0; setBand(FROM); }
  };
  world.tour = () => {
    if (sweep >= 0) return;
    if (reducedMotion.matches) { uniforms.lit.value = 1; setBand(7000); } else { sweep = 0; setBand(FROM); }
  };
  world.stop = finish;
  world.leave = () => {
    finish();
    for (const l of labels) l._x = undefined;   // the next visit makes new label elements, which need placing again
  };
  world.update = (dt) => {
    if (sweep < 0) return;
    if (reducedMotion.matches) return finish();
    sweep += dt;
    uniforms.lit.value = Math.min(1, sweep / 0.6, Math.max(0, (9.6 - sweep) / 0.8));
    const t = Math.min(1, Math.max(0, (sweep - 0.8) / 7));
    setBand(FROM + (TO - FROM) * t * t * (3 - 2 * t));
    if (sweep >= 9.6) finish();
  };
  world.panel = () => `<h4 style="margin-bottom:2px">200-foot elevation band</h4>
    <div class="row" style="justify-content:space-between;margin:0"><b id="d19-range" style="font-size:18px;font-stretch:75%"></b><button type="button" id="d19-all" style="padding:3px 9px">All</button></div>
    <input id="d19-band" style="margin:3px 0" type="range" min="4700" max="9500" step="100" value="${shown}" aria-label="Center of the 200-foot elevation band">
    <div class="row" role="group" aria-label="Ground color"><span style="opacity:.7">Ground</span><button type="button" id="d19-rock" style="padding:3px 9px">Rock</button><button type="button" id="d19-plants" style="padding:3px 9px">Plants</button></div>
    <h4 id="d19-head" style="margin:7px 0 0"></h4>
    <div id="d19-list"></div>
    <div id="d19-legend" style="display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;gap:1px 6px;font-size:10px;margin-top:5px"></div>
    <div class="credit" style="margin-top:6px;padding-top:5px;font-size:9.5px;line-height:1.35">USGS 3DEP, 4x vertical · LANDFIRE 2025 · Rock as dipping layers: UGS and NPS maps via Macrostrat · Scents: NPS, USDA, Utah State, Virginia Tech, Flora of North America · Plates: Codex</div>`;
  world.bind = () => {
    $("d19-band").oninput = (e) => { sweep = -1; uniforms.lit.value = 1; setBand(+e.target.value); };
    $("d19-all").onclick = showAll;
    $("d19-rock").onclick = () => { uniforms.plants.value = 0; refresh(); };
    $("d19-plants").onclick = () => { uniforms.plants.value = 1; refresh(); };
    refresh();
  };

  // ---------------- hover: walk the ray through the block's box until it is under the ground ----------------
  const box = new THREE.Box3(new THREE.Vector3(X0, 0, Z0), new THREE.Vector3(X1, yOf(10000), Z1)), hit = new THREE.Vector3();
  world.pick = (raycaster) => {
    const ray = raycaster.ray;
    if (!ray.intersectBox(box, hit)) return null;
    let t = hit.distanceTo(ray.origin) + 0.001;
    if (box.containsPoint(ray.origin)) t = 0;
    for (let n = 0; n < 2000; n++, t += 0.08) {
      ray.at(t, hit);
      if (hit.x < X0 - 0.01 || hit.x > X1 + 0.01 || hit.z < Z0 - 0.01 || hit.z > Z1 + 0.01 || hit.y < 0) { if (n) return null; continue; }
      const i = Math.min(W - 1, Math.max(0, hit.x / CELL + 398)), j = Math.min(H - 1, Math.max(0, 124.5 - hit.z / CELL));
      const ground = feetAt(i, j), y = hit.y / KY + BASE;
      if (y > ground) continue;
      if (ground - y > 250) {
        const [name, age] = ROCKS[rockAt(i, j, y)];
        return `<b>Cut face, ${fmt(Math.round(y / 100) * 100)} ft</b><br>${name}, ${age}<br><span style="opacity:.7">Layers below ground are simplified</span>`;
      }
      const [plant, , scent] = PLANTS[plantAt(i, j)];
      const [name, age] = ROCKS[rockAt(i, j, ground)];
      return `<b>${fmt(Math.round(ground / 10) * 10)} ft · ${plant}</b><br>${scent}<br><span style="opacity:.7">Rock: ${name}, ${age}</span>`;
    }
    return null;
  };
  return world;
}
