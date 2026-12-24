// Day 28, Feeling: exposure around Moab at true scale, in kilometers (x east, y up, z south from the scene's origin).
// The ground, the drop grids and the pictures are the ones the full scene at /projects/moab-exposure/ publishes. The
// 30 m overview loads with the day; one edge's 4 m and 1 m grids load when it is chosen.

const DIR = "/projects/moab-exposure/";
// scene.js has the same address. The version comes from the pipeline manifest, which bucket.py updates.
const R2 = "https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/moab-exposure/";
const FOOT = 0.3048;

// The same ember colors as the full scene: dark red at 164 ft, then orange, then cream from 492 ft.
const SHADER = {
  vertex: `
    varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragment: `
    uniform sampler2D photo, slopes, drops;
    uniform vec4 rect, hole, border;
    uniform vec2 cells;
    uniform float minDrop, mapness, detail;
    uniform vec3 sunDir, haze;
    varying vec3 vW;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    vec3 ember(float m) {
      float t = clamp((m - 50.0) / 100.0, 0.0, 1.0);
      vec3 c = mix(vec3(0.17, 0.018, 0.003), vec3(0.86, 0.20, 0.030), smoothstep(0.0, 0.5, t));
      return mix(c, vec3(1.12, 0.74, 0.40), smoothstep(0.42, 1.0, t));
    }
    void main() {
      if (vW.x > hole.x && vW.x < hole.z && vW.z > hole.y && vW.z < hole.w) discard;
      vec2 uv = (vW.xz - rect.xy) / rect.zw;
      vec2 sn = texture2D(slopes, uv).rg * 2.0 - 1.0;
      vec3 n = normalize(vec3(sn.x, sqrt(max(1.0 - dot(sn, sn), 0.0004)), sn.y));
      float steep = smoothstep(0.78, 0.5, n.y), stand = 1.0;
      // At a rim, wall or top is read from the face under this pixel. Colors and glow kept by map position would hang
      // over the lip in teeth, since a whole cliff is only a meter or two wide on the map.
      if (detail > 0.5) {
        float fy = abs(normalize(cross(dFdx(vW), dFdy(vW))).y);
        steep = smoothstep(0.68, 0.44, fy);
        stand = smoothstep(0.55, 0.66, fy);
        vec2 sw = textureLod(slopes, uv, 2.0).rg * 2.0 - 1.0;
        vec3 flatN = normalize(vec3(sn.x * 0.5, max(n.y, 0.85), sn.y * 0.5));
        vec3 wallN = normalize(vec3(sw.x, 0.25, sw.y));
        n = normalize(mix(mix(n, flatN, smoothstep(0.78, 0.55, n.y)), wallN, steep));
      }
      vec3 ground = texture2D(photo, uv).rgb;
      float lum = dot(ground, vec3(0.3, 0.6, 0.1));
      ground = mix(vec3(lum), ground, 1.2) * vec3(1.08, 0.96, 0.87);

      // Aerial photographs see almost nothing of a cliff, so the rock on the walls is drawn: level beds and joints.
      float m = vW.y * 1000.0;
      vec2 along = vW.xz * 1000.0;
      float bed = noise(vec2(m / 14.0, dot(along, vec2(0.0011, 0.0009))));
      float thin = noise(vec2(m / 3.1, dot(along, vec2(0.003, -0.002))));
      float joint = noise(vec2(dot(along, vec2(0.11, 0.07)), m / 55.0));
      vec3 rock = mix(vec3(0.26, 0.082, 0.040), vec3(0.50, 0.24, 0.13), bed) * (0.78 + 0.44 * thin) * (0.62 + 0.55 * smoothstep(0.2, 0.75, joint));
      rock = mix(rock, ground, 1.0 - detail * 0.75);
      vec3 base = mix(ground, rock, steep);

      // Close to the eye the photograph is soft, so a little grain stands in for slickrock and sand.
      float near = smoothstep(0.5, 0.05, distance(cameraPosition, vW));
      base *= 1.0 + near * ((noise(along / 3.7) - 0.5) * 0.5 + (noise(along / 0.8) - 0.5) * 0.32) * (1.0 - steep);

      float direct = max(dot(n, sunDir), 0.0);
      vec3 light = vec3(1.55, 0.86, 0.50) * direct + vec3(0.27, 0.31, 0.50) * (0.55 + 0.45 * n.y) + vec3(0.12, 0.06, 0.05);
      vec3 c = base * light * mix(0.62, 0.34, mapness);

      // The glow. Each sample reads one cell's own drop and counts it only at or over the line, so a thin rim seen from
      // far off dims with the share of the pixel it fills, and no ground under the line is lit.
      vec2 dx = dFdx(uv), dy = dFdy(uv);
      float span = max(length(dx * cells), length(dy * cells));
      int k = int(clamp(ceil(span), 1.0, 4.0));
      vec3 fire = vec3(0.0);
      float cover = 0.0;
      for (int i = 0; i < k; i++) for (int j = 0; j < k; j++) {
        vec2 o = (vec2(float(i), float(j)) + 0.5) / float(k) - 0.5;
        float d = textureLod(drops, uv + dx * o.x + dy * o.y, 0.0).r * 255.0;
        if (d >= minDrop) { fire += ember(d); cover += 1.0; }
      }
      fire *= stand / float(k * k);
      cover *= stand / float(k * k);
      float dist = distance(cameraPosition, vW);
      float close = mix(0.22, 1.0, smoothstep(0.03, 1.2, dist));
      c = mix(c, c * 0.3, cover * close) + fire * close * mix(0.95, 2.1, mapness) * (0.75 + 0.6 * smoothstep(0.0, 0.3, lum));

      float air = (1.0 - exp(-pow(dist / 55.0, 1.15))) * (1.0 - mapness * 0.92);
      c = mix(c, haze, air);
      float rim = min(min(vW.x - border.x, border.z - vW.x), min(vW.z - border.y, border.w - vW.z));
      c = mix(haze * mix(1.0, 0.22, mapness), c, smoothstep(0.0, 2.5, rim));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
};

export default async function build(ctx) {
  const { THREE, $, makeWorld, renderPanel, reducedMotion, SKIES, LineSegments2, LineSegmentsGeometry, LineMaterial } = ctx;
  const [{ Grid, Ground, ORIGIN, feet }, { EDGES }] = await Promise.all([import(DIR + "model.js"), import(DIR + "viewer.js")]);
  const [info, manifest] = await Promise.all([ctx.json(DIR + "data/scene.json"), ctx.json(DIR + "pipeline/manifest.json")]);
  const bucket = R2 + manifest.version + "/";

  const world = makeWorld({ id: 28, sky: "dusk", dof: false, bloomStrength: 0.3 });
  for (const child of [...world.scene.children]) if (child !== world.sky) world.scene.remove(child);

  // ---- files ----
  async function file(name) {
    const r = await fetch(bucket + name, { signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(name + " " + r.status);
    return r.blob();
  }
  const bytes = async (name) => new Uint8Array(await new Response((await file(name)).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const picture = async (name) => createImageBitmap(await file(name), { colorSpaceConversion: "none" });
  async function gray(name) {
    const img = await picture(name);
    const g = new OffscreenCanvas(img.width, img.height).getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const rgba = g.getImageData(0, 0, img.width, img.height).data, out = new Uint8Array(img.width * img.height);
    for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
    return { data: out, width: img.width, height: img.height };
  }
  const level = async (spec, id, margin) => {
    const [z, drop, photo] = await Promise.all([bytes(id + ".gz"), gray(id + "-drop.webp"), picture(id + "-ground.webp")]);
    return { grid: new Grid(spec, z, margin), drop, photo };
  };

  // ---- drawing ----
  const shared = {
    minDrop: { value: 164 * FOOT }, mapness: { value: 1 },
    sunDir: { value: new THREE.Vector3(-0.90, 0.30, 0.31).normalize() },
    haze: { value: new THREE.Color(SKIES.dusk.belt).lerp(new THREE.Color(SKIES.dusk.low), 0.55) },
    border: { value: new THREE.Vector4() },
  };
  const NO_HOLE = () => new THREE.Vector4(1, 1, 0, 0);
  const holeOf = (g) => new THREE.Vector4(g.left / 1000, g.top / 1000, (g.left + g.width) / 1000, (g.top + g.height) / 1000);

  function textures(l) {
    const { grid: g, drop, photo } = l, { cols, rows, step, z } = g;
    const n = new Uint8Array(cols * rows * 2);
    for (let r = 0, k = 0; r < rows; r++) {
      const up = Math.max(0, r - 1) * cols, down = Math.min(rows - 1, r + 1) * cols;
      for (let c = 0; c < cols; c++, k += 2) {
        const gx = (z[r * cols + Math.min(cols - 1, c + 1)] - z[r * cols + Math.max(0, c - 1)]) / (2 * step);
        const gz = (z[down + c] - z[up + c]) / (2 * step), len = Math.sqrt(gx * gx + gz * gz + 1);
        n[k] = (0.5 - gx / len / 2) * 255 + 0.5;
        n[k + 1] = (0.5 - gz / len / 2) * 255 + 0.5;
      }
    }
    const slopes = new THREE.DataTexture(n, cols, rows, THREE.RGFormat);
    slopes.minFilter = THREE.LinearMipmapLinearFilter;
    slopes.magFilter = THREE.LinearFilter;
    slopes.generateMipmaps = true;
    const drops = new THREE.DataTexture(drop.data, drop.width, drop.height, THREE.RedFormat);
    drops.unpackAlignment = 1;
    // Cells a few meters wide get a smooth outline. The 20 m cells of the overview stay as they are.
    if (step < 30) drops.magFilter = drops.minFilter = THREE.LinearFilter;
    const color = new THREE.Texture(photo);
    color.flipY = false;
    color.colorSpace = THREE.SRGBColorSpace;
    color.anisotropy = 8;
    slopes.needsUpdate = drops.needsUpdate = color.needsUpdate = true;
    return { slopes, drops, color };
  }

  // For drawing only: the middle height of the nine around a point, which takes single cells off a rim and leaves the
  // cliff where it is. Drops are still measured on the grid as published.
  const nine = new Float64Array(9);
  function evened(g, x, z) {
    for (let i = 0; i < 9; i++) nine[i] = g.at(x + (i % 3 - 1) * g.step, z + (Math.floor(i / 3) - 1) * g.step);
    nine.sort();
    return nine[4] - g.at(x, z);
  }

  // One level as tiles with a point every `spacing` meters. Finer levels hang a short skirt over the seam.
  function mesh(l, ground, spacing, tiles, skirt, rectOfDrop) {
    const g = l.grid, t = textures(l);
    const material = new THREE.ShaderMaterial({
      vertexShader: SHADER.vertex, fragmentShader: SHADER.fragment,
      uniforms: {
        ...shared, photo: { value: t.color }, slopes: { value: t.slopes }, drops: { value: t.drops },
        rect: { value: new THREE.Vector4(g.left / 1000, g.top / 1000, g.width / 1000, g.height / 1000) },
        cells: { value: new THREE.Vector2(rectOfDrop.width, rectOfDrop.height) },
        hole: { value: NO_HOLE() }, detail: { value: skirt ? 1 : 0 },
      },
    });
    const group = new THREE.Group(), across = Math.round(g.width / spacing), down = Math.round(g.height / spacing);
    const dx = g.width / across, dz = g.height / down, tw = Math.ceil(across / tiles), th = Math.ceil(down / tiles);
    for (let r0 = 0; r0 < down; r0 += th) for (let c0 = 0; c0 < across; c0 += tw) {
      const nc = Math.min(tw, across - c0) + 1, nr = Math.min(th, down - r0) + 1;
      const pos = new Float32Array((nc * nr + 2 * (nc + nr)) * 3), index = [];
      const put = (k, c, r, sink) => {
        const x = g.left + c * dx, z = g.top + r * dz;
        const even = g.step === 1 ? evened(g, x, z) * g.weight(x, z) : 0;
        pos.set([x / 1000, (ground.at(x, z) + even - sink) / 1000, z / 1000], k * 3);
      };
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) put(r * nc + c, c0 + c, r0 + r, 0);
      for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c, b = a + nc;
        // Split each square between the two corners closest in height, so a cliff that crosses the grid stays straight.
        if (Math.abs(pos[a * 3 + 1] - pos[b * 3 + 4]) < Math.abs(pos[b * 3 + 1] - pos[a * 3 + 4])) index.push(a, b, b + 1, a, b + 1, a + 1);
        else index.push(a, b, a + 1, a + 1, b, b + 1);
      }
      if (skirt) {
        let k = nc * nr;
        const hang = (count, at, edge) => {
          if (!edge) return;
          for (let i = 0; i < count; i++, k++) {
            const [c, r] = at(i);
            put(k, c0 + c, r0 + r, skirt);
            if (i) { const a = at(i - 1)[1] * nc + at(i - 1)[0], b = r * nc + c; index.push(a, k - 1, b, b, k - 1, k); }
          }
        };
        hang(nc, (i) => [i, 0], r0 === 0);
        hang(nc, (i) => [i, nr - 1], r0 + nr - 1 === down);
        hang(nr, (i) => [0, i], c0 === 0);
        hang(nr, (i) => [nc - 1, i], c0 + nc - 1 === across);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setIndex(index);
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, material);
      if (skirt) material.side = THREE.DoubleSide;
      group.add(m);
    }
    world.scene.add(group);
    return {
      material,
      dispose() {
        world.scene.remove(group);
        for (const m of group.children) m.geometry.dispose();
        for (const u of Object.values(t)) u.dispose();
        material.dispose();
      },
    };
  }

  // ---- state ----
  const edges = EDGES.map((e) => {
    const p = info.places[e.id];
    return { ...e, x: p.edge[0] - ORIGIN[0], z: ORIGIN[1] - p.edge[1], drop: p.drop, ft: feet(p.drop) };
  });
  const loaded = new Map();
  let region = null, ground = null, base = null, detail = null, chosen = null, wanted = null;
  let failed = false, message = "", retrying = false, isActive = false, flight = null;

  const load = (e) => {
    if (!loaded.has(e.id)) {
      const p = info.places[e.id];
      const all = Promise.all([level(p.mid, e.id + "-mid", 500), level(p.near, e.id + "-near", 70)]);
      all.catch(() => loaded.delete(e.id));
      loaded.set(e.id, all);
    }
    return loaded.get(e.id);
  };

  // ---- the measuring line, a person for scale and the markers over the five edges ----
  const ink = new LineMaterial({ color: 0xbfe2ff, linewidth: 2.4, worldUnits: false, transparent: true, depthWrite: false });
  const ghost = new LineMaterial({ color: 0xbfe2ff, linewidth: 1.4, worldUnits: false, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false });
  const posts = new LineMaterial({ color: 0xffd9b0, linewidth: 1.4, worldUnits: false, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false });
  world.lineMats.push(ink, ghost, posts);
  const lines = (mat) => {
    const o = new LineSegments2(new LineSegmentsGeometry(), mat);
    o.frustumCulled = false;
    o.renderOrder = 3;
    o.visible = false;
    world.scene.add(o);
    return o;
  };
  const set = (o, points) => {
    o.geometry.dispose();
    o.geometry = new LineSegmentsGeometry();
    o.geometry.setPositions(points);
    o.visible = true;
  };
  const plumb = lines(ink), hidden = lines(ghost), markers = lines(posts);
  const person = new THREE.Group();
  {
    const cloth = new THREE.MeshBasicMaterial({ color: 0x07070a });
    const part = (r, len, x, y, tilt = 0) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r / 1000, len / 1000, 4, 8), cloth);
      m.position.set(x / 1000, y / 1000, 0);
      m.rotation.z = tilt;
      person.add(m);
    };
    part(0.085, 0.68, -0.11, 0.43, -0.05); part(0.085, 0.68, 0.11, 0.43, 0.05);
    part(0.17, 0.32, 0, 1.12); part(0.06, 0.5, -0.27, 1.06, -0.16); part(0.06, 0.5, 0.27, 1.06, 0.16); part(0.11, 0.05, 0, 1.62);
  }
  person.visible = false;
  world.scene.add(person);

  const names = edges.map((e) => ({ text: e.name, p: new THREE.Vector3(), maxDist: 0, prio: 0, edge: e }));
  const towns = info.names.map(([text, east, north]) => ({ text, x: east - ORIGIN[0], z: ORIGIN[1] - north, p: new THREE.Vector3(), maxDist: 0, prio: 1 }));
  const depth = { text: "", p: new THREE.Vector3(), maxDist: 0, prio: -1 };
  world.labels = [...names, ...towns, depth];
  world.labelRange = 400;

  function setRegion() {
    ground = new Ground([region.grid]);
    base = mesh(region, ground, 90, 8, 0, region.drop);
    const g = region.grid;
    shared.border.value.copy(holeOf(g));
    const marks = [];
    for (const [i, e] of edges.entries()) {
      const y = ground.at(e.x, e.z), top = y + 2400 + (e.id === "parriott" ? 3600 : 0);
      marks.push(e.x / 1000, y / 1000, e.z / 1000, e.x / 1000, top / 1000, e.z / 1000);
      names[i].p.set(e.x / 1000, (top + 60) / 1000, e.z / 1000);
    }
    set(markers, marks);
    for (const t of towns) t.p.set(t.x / 1000, (ground.at(t.x, t.z) + 250) / 1000, t.z / 1000);
    overviewLabels(true);
  }
  function overviewLabels(on) {
    for (const l of names) l.maxDist = on ? 400 : 0;
    for (const l of towns) l.maxDist = on ? 400 : 0;
    markers.visible = on && !!region;
  }

  function clearDetail() {
    detail?.meshes.forEach((m) => m.dispose());
    detail = null;
    if (base) base.material.uniforms.hole.value.copy(NO_HOLE());
    if (region) ground = new Ground([region.grid]);
    plumb.visible = hidden.visible = person.visible = false;
    depth.maxDist = 0;
  }

  // The open air beyond an edge: the direction in which the ground stays low for the longest way.
  function outward(e) {
    if (e.out !== undefined) return e.out;
    let best = 0, score = -Infinity;
    const top = ground.at(e.x, e.z);
    for (let a = 0; a < 360; a += 5) {
      let s = 0;
      for (let d = 40; d <= 620; d += 20) for (const b of [-14, 0, 14]) {
        const t = (a + b) * Math.PI / 180;
        s += Math.min(260, Math.max(-60, top - ground.at(e.x + Math.sin(t) * d, e.z - Math.cos(t) * d)));
      }
      if (s > score) { score = s; best = a; }
    }
    return (e.out = best * Math.PI / 180);
  }

  function showDetail(e, [mid, near]) {
    clearDetail();
    const two = new Ground([region.grid, mid.grid]), three = new Ground([region.grid, mid.grid, near.grid]);
    const a = mesh(mid, two, 16, 4, 120, mid.drop), b = mesh(near, three, 2, 4, 25, near.drop);
    base.material.uniforms.hole.value.copy(holeOf(mid.grid));
    a.material.uniforms.hole.value.copy(holeOf(near.grid));
    detail = { id: e.id, meshes: [a, b], near: near.grid };
    ground = three;

    const y = ground.at(e.x, e.z), low = ground.lowest(e.x, e.z, info.reach), top = y + 0.5, km = (...v) => v.map((n) => n / 1000);
    const path = [...km(e.x, top, e.z, low.x, top, low.z), ...km(low.x, top, low.z, low.x, low.y, low.z)];
    const side = { x: -(low.z - e.z), z: low.x - e.x }, len = Math.hypot(side.x, side.z) || 1;
    for (let f = 100; f < e.ft; f += 100) {
      const at = y - f * FOOT, w = f % 500 ? 4 : 8;
      path.push(...km(low.x - side.x / len * w, at, low.z - side.z / len * w, low.x + side.x / len * w, at, low.z + side.z / len * w));
    }
    set(plumb, path);
    set(hidden, path);
    depth.text = e.ft + " ft";
    if (depth.el) depth.el.textContent = depth.text;
    depth.p.set(...km(low.x, y - e.drop * 0.45, low.z));
    depth.maxDist = 6;
    const out = outward(e), px = e.x - Math.sin(out) * 1.5 + Math.cos(out) * 2.4, pz = e.z + Math.cos(out) * 1.5 + Math.sin(out) * 2.4;
    person.position.set(...km(px, ground.at(px, pz) - 0.05, pz));
    person.rotation.y = Math.PI - out;
    person.visible = true;
    overviewLabels(false);
  }

  // ---- the camera ----
  const phone = () => innerWidth <= 720;
  const tan = () => Math.tan(17 * Math.PI / 180);
  // Aim a little beside the subject, so it sits in the part of the screen the title and panel leave open.
  function compose(look, pos) {
    const fwd = look.clone().sub(pos), d = fwd.length();
    const right = fwd.normalize().cross(new THREE.Vector3(0, 1, 0)).normalize(), up = right.clone().cross(fwd);
    const aspect = innerWidth / innerHeight;
    const shift = phone() ? up.multiplyScalar(-d * tan() * 0.32) : right.multiplyScalar(d * tan() * aspect * 300 / innerWidth);
    return { look: look.clone().add(shift), pos: pos.clone().add(shift) };
  }
  function overview() {
    const look = new THREE.Vector3(614200 - ORIGIN[0], 1500, ORIGIN[1] - 4264500).divideScalar(1000);
    const aspect = innerWidth / innerHeight, wide = phone() ? 66 : 70;
    const dist = Math.max((phone() ? 50 : 62) / (2 * tan()), wide / (2 * tan() * aspect));
    const tilt = 26 * Math.PI / 180;
    return compose(look, new THREE.Vector3(look.x, look.y + dist * Math.cos(tilt), look.z + dist * Math.sin(tilt)));
  }
  function airView(e) {
    const a = outward(e) - 43 * Math.PI / 180, y = ground.at(e.x, e.z);
    const narrow = Math.min(2.5, Math.max(1, 1.3 / (innerWidth / innerHeight))), away = 520 * narrow;
    const x = e.x + Math.sin(a) * away, z = e.z - Math.cos(a) * away;
    const h = Math.max(y + 70 * narrow, ground.at(x, z) + 40);
    return compose(new THREE.Vector3(e.x, y - e.drop * 0.52, e.z).divideScalar(1000), new THREE.Vector3(x, h, z).divideScalar(1000));
  }

  const camera = () => ctx.controls.object;
  function endFlight() {
    if (!flight) return;
    flight = null;
    ctx.controls.enabled = true;
  }
  function fly(view, seconds) {
    const cam = camera(), controls = ctx.controls;
    if (reducedMotion.matches) {
      flight = null;
      controls.enabled = true;
      cam.position.copy(view.pos);
      controls.target.copy(view.look);
      cam.lookAt(view.look);
      controls.update();
      return;
    }
    const from = { pos: cam.position.clone(), look: controls.target.clone() };
    const across = Math.hypot(view.pos.x - from.pos.x, view.pos.z - from.pos.z);
    const lift = Math.max(0, Math.min(9, across * 0.4) - Math.abs(from.pos.y - view.pos.y) * 0.5);
    flight = { t: 0, seconds, from, view, lift };
    controls.enabled = false;
  }
  function advance(dt) {
    const f = flight, cam = camera(), controls = ctx.controls;
    f.t = Math.min(1, f.t + dt / f.seconds);
    const u = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
    // Height shrinks or grows by an even share each moment, and the path over the ground follows it.
    const a = Math.max(0.05, f.from.pos.y - 1.4), b = Math.max(0.05, f.view.pos.y - 1.4);
    const along = a / b > 1.6 || b / a > 1.6 ? (a * Math.pow(b / a, u) - a) / (b - a) : u;
    cam.position.lerpVectors(f.from.pos, f.view.pos, along);
    cam.position.y += Math.sin(Math.PI * u) * f.lift;
    controls.target.lerpVectors(f.from.look, f.view.look, along);
    cam.lookAt(controls.target);
    if (f.t >= 1) { endFlight(); controls.update(); }
  }
  addEventListener("pointerdown", (e) => { if (isActive && e.target === ctx.renderer.domElement) endFlight(); }, { capture: true });
  addEventListener("wheel", (e) => { if (isActive && e.target === ctx.renderer.domElement) endFlight(); }, { capture: true });

  async function choose(e) {
    if (!region) return;
    wanted = e;
    message = detail?.id === e.id ? "" : `Loading ${e.name}…`;
    renderPanel();
    try {
      const data = await load(e);
      if (wanted !== e) return;
      if (detail?.id !== e.id) showDetail(e, data);
      else overviewLabels(false);
      depth.maxDist = 6;
      chosen = e;
      message = "";
      world.pickRev++;
      renderPanel();
      if (isActive) fly(airView(e), 3.6);
    } catch (error) {
      console.info("day 28:", error.message);
      if (wanted !== e) return;
      wanted = chosen;
      message = `The close-up files for ${e.name} did not load. Check the connection and press it again.`;
      renderPanel();
    }
  }
  function wholeMap() {
    wanted = chosen = null;
    message = "";
    depth.maxDist = 0;
    overviewLabels(true);
    renderPanel();
    if (isActive) fly(overview(), 3.2);
  }

  // ---- loading, and a plain stand-in when the files cannot be reached ----
  let card = null;
  async function start() {
    try {
      region = await level(info.region, "region", 2500);
      setRegion();
      failed = false;
      if (card) { world.scene.remove(card); card.material.map.dispose(); card.material.dispose(); card.geometry.dispose(); card = null; }
    } catch (error) {
      console.info("day 28:", error.message);
      failed = true;
      if (card) return;
      // The posted map stands in, so the world is never empty.
      const map = await new THREE.TextureLoader().loadAsync("/projects/30-day-map-challenge-explorer/assets/previews/day28.webp").catch(() => null);
      if (!map) return;
      map.colorSpace = THREE.SRGBColorSpace;
      card = new THREE.Mesh(new THREE.PlaneGeometry(40, 50), new THREE.MeshBasicMaterial({ map }));
      card.position.set(0, 26, 0);
      world.scene.add(card);
    }
  }
  const standIn = () => compose(new THREE.Vector3(0, 26, 0), new THREE.Vector3(0, 26, 100 * Math.max(1, 0.8 / (innerWidth / innerHeight))));

  // ---- hooks ----
  Object.assign(world, { near: 0.1, far: 600, minDist: 0.04, maxDist: 160, pickRev: 0 });
  Object.defineProperty(world, "view", { get: () => (region ? overview() : standIn()) });
  world.enter = () => {
    isActive = true;
    wanted = chosen = null;
    message = "";
    endFlight();
    depth.maxDist = 0;
    overviewLabels(!!region);
    renderPanel();
  };
  world.tour = () => {
    line = 164;
    shared.minDrop.value = line * FOOT;
    renderPanel();
  };
  world.leave = () => { isActive = false; endFlight(); };
  world.stop = () => { endFlight(); };
  world.update = (dt) => { if (isActive && flight) advance(dt); };
  world.beforeRender = (cam) => {
    const main = cam === ctx.controls?.object;
    let gap = cam.position.y - 1.4;
    if (ground) {
      const floor = ground.at(cam.position.x * 1000, cam.position.z * 1000) / 1000;
      if (main && isActive && !flight && cam.position.y < floor + 0.012) cam.position.y = floor + 0.012;
      gap = cam.position.y - floor;
    }
    shared.mapness.value = Math.min(1, Math.max(0, (gap - 6) / 24));
    // The explorer's near plane suits much larger worlds. Here it follows the height over the ground.
    if (!main || !isActive) return;
    const near = Math.min(6, Math.max(0.002, Math.min(gap * 0.2, detail && gap < 1 ? person.position.distanceTo(cam.position) * 0.5 : Infinity)));
    cam.near = near;
    cam.updateProjectionMatrix();
  };

  world.pick = (raycaster) => {
    if (!ground || flight) return null;
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    const h = ground.hit({ x: o.x * 1000, y: o.y * 1000, z: o.z * 1000 }, d, 500000);
    if (!h) return null;
    const g = region.grid;
    if (h.x < g.left || h.z < g.top || h.x > g.left + g.width || h.z > g.top + g.height) return null;
    const n = detail?.near;
    if (n && h.x > n.left + 60 && h.z > n.top + 60 && h.x < n.left + n.width - 60 && h.z < n.top + n.height - 60) {
      const low = ground.lowest(h.x, h.z, info.reach), flat = ground.slope(h.x, h.z) < info.stand;
      return `<b>${feet(low.drop).toLocaleString("en-US")} ft</b> down within 164 ft of this spot<br>1 m lidar${flat ? "" : " · too steep to stand on, so no glow"}`;
    }
    const col = Math.min(region.drop.width - 1, Math.floor((h.x - g.left) / g.width * region.drop.width));
    const row = Math.min(region.drop.height - 1, Math.floor((h.z - g.top) / g.height * region.drop.height));
    const m = region.drop.data[row * region.drop.width + col];
    return `<b>${feet(m).toLocaleString("en-US")} ft${m === 255 ? " or more" : ""}</b> down within 164 ft of this spot<br>10 m elevation model`;
  };

  const ramp = "linear-gradient(90deg, rgb(114 37 9), rgb(238 124 48) 50%, rgb(255 224 170))";
  const rows = () => edges.map((e) => `<button type="button" id="d28-${e.id}" aria-pressed="${chosen === e}" ${region ? "" : "disabled"}
    style="display:flex;justify-content:space-between;gap:8px;width:100%;margin:0;padding:0 7px;text-align:left;text-transform:none;letter-spacing:normal;font-stretch:100%;font-weight:400;font-size:12.5px;line-height:1.35;background:${chosen === e ? "rgba(255,199,154,.14)" : "transparent"};border:1px solid ${chosen === e ? "var(--warm)" : "transparent"};border-radius:6px;backdrop-filter:none">
    <span>${e.name}</span><b data-ft="${e.ft}">${e.ft} ft</b></button>`).join("");
  let line = 164;
  const dim = () => { for (const b of $("panel").querySelectorAll("b[data-ft]")) b.style.opacity = Number(b.dataset.ft) >= line ? 1 : 0.35; };

  world.panel = () => `<h4 style="margin-bottom:4px">Five edges, measured drop</h4>${rows()}
    ${chosen ? "<button type=\"button\" id=\"d28-all\" style=\"margin-top:5px;padding:3px 9px\">Whole map</button>" : ""}
    ${message ? `<div class="hint" role="status">${message}</div>` : ""}
    ${failed ? `<div class="hint" role="status">The elevation files did not load, so the posted map is shown instead. Check the connection.</div><button type="button" id="d28-retry" style="margin-top:6px">${retrying ? "Trying…" : "Try again"}</button>` : `
    <h4 style="margin:8px 0 2px"><label for="d28-line">Glow from <output id="d28-ft">${line}</output> ft of drop</label></h4>
    <input id="d28-line" type="range" min="164" max="700" step="1" value="${line}" aria-valuetext="${line} feet">
    <div style="height:7px;border-radius:4px;background:${ramp}" aria-hidden="true"></div>
    <div class="row" style="justify-content:space-between;margin:2px 0;font-size:11px;opacity:.75"><span>164 ft</span><span>328 ft</span><span>492 ft or more</span></div>
    <div class="hint" style="margin-top:2px">Drop within 164 ft (50 m). Whole map: 10 m elevation. Chosen rim: 1 m lidar.</div>`}
    <div class="credit" style="margin-top:7px;padding-top:6px">Elevation: USGS 3DEP. Imagery: USDA NAIP, Microsoft Planetary Computer. Points: OpenStreetMap contributors, USGS GNIS. Wall rock is drawn.</div>`;

  world.bind = () => {
    for (const e of edges) $("d28-" + e.id).onclick = () => (chosen === e && wanted === e ? wholeMap() : choose(e));
    const all = $("d28-all"), slider = $("d28-line"), retry = $("d28-retry");
    if (all) all.onclick = wholeMap;
    if (slider) slider.oninput = () => {
      line = Number(slider.value);
      shared.minDrop.value = line * FOOT;
      $("d28-ft").textContent = line;
      slider.setAttribute("aria-valuetext", line + " feet");
      dim();
    };
    if (retry) retry.onclick = async () => {
      if (retrying) return;
      retrying = true;
      renderPanel();
      await start();
      retrying = false;
      renderPanel();
      if (region && isActive) fly(overview(), 0.01);
    };
    dim();
  };

  await start();
  return world;
}
