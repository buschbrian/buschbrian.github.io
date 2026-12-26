// The West as a paper map on a table, with the thirty posted maps standing on it, folded.
// Units: kilometers. x = east, z = south, y = up (3x vertical).
import * as THREE from "three";
import { PAPER_TONE, READ, LAID, Sheet, readPaper } from "./paper.js";

export const PAPER = new THREE.Color("#ece7da");
const PACKET = 74;            // the height of the open sheet that a folded map here would make
export const OPEN = 108;      // and of that sheet once it is open
const STANDS = 0.56;          // the height of a folded map, as a share of its open sheet
const PEEK = 0.15;            // how far a map opens under the pointer
const SINK = 1.5;             // the flattened West lies a little below the sheet that opened on it
const PAPERTIME = 0.8;        // the paper has finished moving at this t; the rest is the next world
export const HALF = READ * PAPERTIME;   // open and upright: a sheet waits here for its world, or stays here to be read
export const MEET = 0.64;     // from here on the next world is drawn behind the paper

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, u) => a + (b - a) * u;
export const ease = (v, a = 0, b = 1) => { const u = clamp01((v - a) / (b - a)); return u * u * u * (u * (u * 6 - 15) + 10); };
export const from = (look, yaw, pitch, dist) => ({ look: look.clone(), pos: look.clone().add(V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist)) });
export const fit = (cam, w, h, margin) => { const v = Math.tan(cam.fov * Math.PI / 360); return Math.max(h / (2 * v), w / (2 * v * cam.aspect)) * margin; };
const phone = () => innerWidth <= 720;

// Two views blended the way a hand moves a camera: around the point it looks at, with an even zoom.
const _a = V(), _b = V();
export function blend(a, b, u) {
  if (u <= 0) return a;
  if (u >= 1) return b;
  _a.subVectors(a.pos, a.look); _b.subVectors(b.pos, b.look);
  const ra = _a.length(), rb = _b.length(), ya = Math.atan2(_a.x, _a.z), yb = Math.atan2(_b.x, _b.z), turn = Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya));
  return from(a.look.clone().lerp(b.look, u), ya + turn * u, mix(Math.asin(_a.y / ra), Math.asin(_b.y / rb), u), ra * (rb / ra) ** u);
}

// A table to open maps on: sun, sky and the shadows on it. Sun and sky add up to 1 on level paper, so a sheet that lies
// flat has the colors of its print.
// Three.js turns its shadow samples at random from pixel to pixel, which shows as grain on pale paper. Here they keep still.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll("interleavedGradientNoise( gl_FragCoord.xy ) * PI2", "0.6");
const SUN = V(-0.52, 0.72, 0.46).normalize();
function makeTable() {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight("#fff4e2", 0.66 * Math.PI / SUN.y);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 1.7;
  const fill = new THREE.DirectionalLight("#ffffff", 0.36 * Math.PI);   // from the viewer's side: it lights sheets that stand and leaves level ground alone
  fill.position.set(0, 0, 1);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: "#4a3a28", opacity: 0.3, depthWrite: false }));
  top.receiveShadow = true;
  top.renderOrder = -2;
  scene.add(sun, sun.target, fill, new THREE.HemisphereLight("#eef3ff", "#9a8a74", 0.36 * Math.PI), top);
  scene.background = PAPER;
  scene.fog = new THREE.Fog(PAPER, 900, 2600);
  return {
    scene, top,
    // the shadows stay as sharp as the view needs them, and the far ground fades into the paper
    light(center, reach) {
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(SUN, reach * 3);
      const c = sun.shadow.camera;
      c.left = c.bottom = -reach; c.right = c.top = reach; c.near = reach; c.far = reach * 5;
      c.updateProjectionMatrix();
      sun.shadow.normalBias = reach * 0.009;
      sun.shadow.bias = -0.0012;
    },
    haze(dist) { scene.fog.near = dist * 1.2; scene.fog.far = dist * 1.6 + 900; },
  };
}

export function buildHub({ cam, days, tiles, surf, heights, relief, grid: { cols, rows, step, west, north }, paper }) {
  readPaper(paper);
  const table = makeTable(), desk = makeTable(), { scene } = table, amp = { value: 1 }, gone = { value: 0 };
  table.top.position.y = -SINK - 0.2;

  // ---- the ground ----
  const land = new THREE.MeshLambertMaterial({ map: relief });
  land.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { amp, gone });
    shader.vertexShader = "uniform float amp;\n" + shader.vertexShader
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(0., 1., 0.);")   // the shading is already in the picture
      .replace("#include <begin_vertex>", `vec3 transformed = vec3(position.x, position.y * amp - ${SINK.toFixed(1)} * (1. - amp), position.z);`);
    shader.fragmentShader = "uniform float gone;\n" + PAPER_TONE + shader.fragmentShader
      .replace("#include <map_fragment>", "diffuseColor.rgb = paperTone(texture2D(map, vMapUv).rgb);")
      .replace("#include <opaque_fragment>", "#include <opaque_fragment>\n gl_FragColor.a = 1. - gone;");
  };
  land.blending = THREE.NoBlending;
  const ground = new THREE.Group();
  for (const g of tiles) { const m = new THREE.Mesh(g, land); m.receiveShadow = true; ground.add(m); }
  scene.add(ground);

  // ---- the maps ----
  arrange(days);
  for (const d of days) {
    d.anchor = V(d.at.x, surf(d.at.x, d.at.z), d.at.z);
    d.size = PACKET / Math.max(1, d.cardAspect);
    d.turn = ((d.day * 37) % 17 - 8) * 0.022;
    d.sheet = new Sheet({ aspect: d.cardAspect });
    d.sheet.mesh.visible = false;
    d.peek = 0; d.up = 1;
    scene.add(d.sheet.mesh);
    d.hit = new THREE.Mesh(new THREE.BoxGeometry(d.size * d.cardAspect * 0.9, d.size * STANDS, 12).translate(0, d.size * STANDS / 2, 0));
    d.hit.position.copy(d.anchor); d.hit.updateMatrixWorld(); d.hit.userData.day = d;
  }
  // a thin line from a map that had to step aside back to its place
  const points = days.filter((d) => d.home && Math.hypot(d.home.x - d.at.x, d.home.z - d.at.z) > 12).flatMap((d) => Array.from({ length: 25 }, (_, i) => {
    const x = mix(d.at.x, d.home.x, i / 24), z = mix(d.at.z, d.home.z, i / 24);
    return V(x, surf(x, z) + 1.5, z);
  }).flatMap((p, i, all) => i ? [all[i - 1], p] : []));
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: "#7a4b1f", transparent: true }));
  scene.add(lines);

  // ---- views ----
  const center = V(-20, 0, -70);
  const view = () => {
    const tall = innerHeight >= innerWidth, wide = innerWidth > 1100;   // the list of maps lies below them, or beside them
    return from(V(tall ? 0 : wide ? 50 : 135, 0, tall ? 95 : wide ? 15 : 50), -0.1, tall ? 0.8 : 0.7, fit(cam, tall ? 680 : wide ? 1000 : 1150, tall ? 900 : 740, 1));
  };
  const shot = (d) => from(d.anchor.clone().add(V(0, d.size * 0.25, 0)), -0.1, 0.5, fit(cam, d.size * d.cardAspect, d.size, phone() ? 2.4 : 3.2));
  for (const d of days) Object.defineProperty(d, "shot", { get: () => shot(d) });

  // ---- the opening scene: the West itself unfolds on the table, then the maps stand up on it ----
  const wide = (cols - 1) * step, tall = (rows - 1) * step, middle = V(west + wide / 2, 0, north + tall / 2);
  let whole = null, clock = 1;
  function startIntro() {
    clock = 0;
    whole = new Sheet({ aspect: wide / tall, print: relief, tone: 1 });
    whole.detail(3);
    whole.mesh.scale.setScalar(tall);
    whole.mesh.position.copy(middle);
    const every = 2, c = Math.floor((cols - 1) / every) + 1, r = Math.floor((rows - 1) / every) + 1, half = new Uint16Array(c * r);
    for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) half[j * c + i] = THREE.DataUtils.toHalfFloat(Math.max(0, heights[j * every * cols + i * every]));
    const map = new THREE.DataTexture(half, c, r, THREE.RedFormat, THREE.HalfFloatType);
    Object.assign(map, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
    whole.uniforms.uHeights.value = map; whole.uniforms.uSize.value.z = 1 / tall;
    scene.add(whole.mesh);
    ground.visible = false;
    for (const d of days) d.up = 0;
  }
  function endIntro() {
    if (whole) { scene.remove(whole.mesh); whole.mesh.material.dispose(); whole.texture.dispose(); whole.uniforms.uHeights.value.dispose(); whole = null; }
    ground.visible = true;
  }
  // Moves the opening scene on, and gives the view for it; nothing once it is over.
  function introStep(dt) {
    clock = Math.min(1, clock + dt / 4);
    if (whole) {
      const flat = ease(clock, 0.6, 0.8), u = whole.uniforms;
      whole.pose(mix(0.02, LAID, clamp01(clock / 0.8)));
      u.uGrow.value = ease(clock, 0.3, 0.8); u.uPinch.value = 1 - flat; u.uFlatten.value = flat;
      if (clock >= 0.8) endIntro();
    }
    if (clock >= 1) return null;
    return blend(from(middle.clone().setY(tall * 0.42), 0.12, 0.2, fit(cam, wide, tall * 1.05, phone() ? 1.1 : 1.25)), view(), ease(clock, 0.3, 0.98));
  }
  function skipIntro() { clock = 1; endIntro(); for (const d of days) d.up = 1; }

  // ---- one frame of the West: `p` is the map that is opening or open, `focus` the one under the pointer ----
  function dress(p, focus, dt, still) {
    const t = p?.t ?? 0, out = p ? ease(t, 0.02, 0.26) : 0, here = p?.stage === hub;
    amp.value = here ? 1 - ease(t, 0.12, p.d.live ? 0.42 : HALF) : 1;
    gone.value = here ? ease(t, 0.72, 0.88) : 0;
    lines.material.opacity = 0.55 * (1 - out) * ease(clock, 0.84, 1);
    for (const d of days) {
      if (clock > 0.78 && d.up < 1) d.up = still ? 1 : Math.min(1, d.up + (1.002 - d.up) * (1 - Math.exp(-dt * 7 * clamp01((clock - 0.78) * 9 - d.day * 0.03))));
      if (p?.d === d) continue;
      const want = d === focus ? PEEK : 0, s = d.size * d.up * (1 - out), { mesh, uniforms } = d.sheet;
      d.peek = still ? want : d.peek + (want - d.peek) * (1 - Math.exp(-dt * 6));
      if (Math.abs(d.peek - want) < 0.0005) d.peek = want;
      d.sheet.pose(d.peek);
      mesh.visible = s > 0.5 && !!uniforms.uPrint.value;
      mesh.position.copy(d.anchor).multiply(_a.set(1, amp.value, 1));
      mesh.rotation.y = d.turn;
      mesh.scale.setScalar(s);
    }
  }
  // The map that is opening. It is a function of t alone, so it runs both ways and can be dragged.
  function dressSheet(p) {
    const { t, d } = p, { sheet } = d, { mesh, uniforms: u } = sheet, exact = p.exact, flat = ease(t, 0.62, 0.8);
    sheet.pose(Math.max(p.peek * (1 - ease(t, 0, 0.3)), t / PAPERTIME));
    mesh.visible = !!u.uPrint.value;
    mesh.position.copy(p.spot);
    if (p.stage === hub) mesh.position.y = d.anchor.y * amp.value;
    mesh.rotation.y = p.turn * (1 - ease(t, 0, 0.3));
    mesh.scale.setScalar(Math.max(0.01, mix(p.size, p.open, ease(t, p.size ? 0.04 : 0, 0.4))));
    u.uFlatten.value = flat;
    u.uGrow.value = exact ? ease(t, 0.16, 0.5) : 0;
    u.uPinch.value = 1 - flat;
    u.uEven.value = exact ? 1 : 0;
    u.uReveal.value = exact ? ease(t, 0.8, 0.92) : clamp01((t - 0.66) / 0.24);
    if (exact) { u.uHeights.value = exact.heights; u.uBase.value = exact.base; u.uSize.value.y = exact.share; u.uSize.value.z = exact.rise / exact.high; }
    p.stage.top.material.opacity = 0.3 * (1 - ease(t, 0.64, 0.79));
    // paper around the sheet: the West fades out behind it, and a table fades in over a day and out again
    p.around = p.stage === hub ? 1 - gone.value : ease(t, 0, 0.2) * (1 - ease(t, 0.72, 0.88));
  }
  function putBack(d) {
    const u = d.sheet.uniforms;
    u.uFlatten.value = u.uGrow.value = u.uReveal.value = 0;
    d.sheet.detail(1); d.peek = 0;
    table.top.material.opacity = desk.top.material.opacity = 0.3;
    scene.add(d.sheet.mesh);
  }
  const reading = (p) => from(p.spot.clone().setY((p.stage === hub ? d0(p) : 0) + p.open * (phone() ? 0.62 : 0.52)), 0, 0.1, fit(cam, p.open * p.d.cardAspect, p.open, phone() ? 1.25 : 1.34));
  const d0 = (p) => p.d.anchor.y * amp.value;
  const above = (p) => from(p.spot.clone().setY(0), -0.12, 0.92, fit(cam, p.open * p.d.cardAspect, p.open * 0.86, phone() ? 1.42 : 1.2));
  // The camera over the table at p.t: from where it was, to where the open map can be read, over it as it lies down, and
  // on to the first view of the next world.
  function pose(p) {
    let v = blend(p.start, reading(p), ease(p.t, 0, p.d.live ? 0.34 : HALF));
    if (p.d.live) v = blend(v, above(p), ease(p.t, 0.36, 0.7));
    if (p.end) v = blend(v, p.end, ease(p.t, 0.7, 1));
    return v;
  }
  function shade(stage, p, look, dist) {
    const u = p ? ease(p.t, 0, 0.3) : 0, reach = whole || clock < 1 ? mix(tall * 1.15, 560, ease(clock, 0.8, 1)) : 560;
    stage.light(p ? center.clone().lerp(p.spot, stage === hub ? u : 1) : center, stage === hub ? mix(reach, 130, u) : 130);
    stage.haze(dist);
  }

  const hub = {
    id: "hub", scene, sky: new THREE.Object3D(), lineMats: [], labels: [], near: 2, far: 9000, bloomStrength: 0, dof: false, labelTone: "day", hudTone: "paper",
    top: table.top, light: table.light, haze: table.haze, desk, days, cards: days.map((d) => d.hit),
    get view() { return view(); },
    update() {}, enter() {},
    startIntro, introStep, skipIntro, dress, dressSheet, putBack, pose, above, shade,
  };
  return hub;
}

// A folded map of another day, standing in a day's own scene.
export function gateSheet(gate) {
  const sheet = new Sheet({ aspect: 0.8, lit: false });
  sheet.mesh.renderOrder = 10;
  sheet.mesh.castShadow = sheet.mesh.receiveShadow = false;
  const size = gate.size / STANDS, hit = new THREE.Mesh(new THREE.BoxGeometry(size * 0.72, gate.size, size * 0.2).translate(0, gate.size / 2, 0));
  sheet.mesh.scale.setScalar(size);
  sheet.mesh.position.copy(gate.pos).y -= gate.size / 2;
  hit.position.copy(sheet.mesh.position);
  hit.updateMatrixWorld();
  return { sheet, hit, size, gate, to: gate.to, peek: 0 };
}
export { PEEK };

// Maps of one place stand on it, and step aside for each other. Maps of the whole state or the whole West stand in two rows behind.
function arrange(days) {
  const placed = days.filter((d) => (d.scale === "site" || d.scale === "region") && !d.offmap), rest = days.filter((d) => !placed.includes(d));
  for (const d of placed) { d.home = { x: d.x, z: -d.y }; d.at = { ...d.home }; }
  for (let n = 0; n < 400; n++) {
    for (const a of placed) for (const b of placed) {
      if (a.day >= b.day) continue;
      const dx = (b.at.x - a.at.x) / 74 || 0.01 * (b.day - a.day), dz = (b.at.z - a.at.z) / 74 || 0.01, d = Math.hypot(dx, dz);
      if (d >= 1) continue;
      const push = (1 - d) / d / 2 * 74;
      a.at.x -= dx * push; a.at.z -= dz * push; b.at.x += dx * push; b.at.z += dz * push;
    }
    if (n < 340) for (const d of placed) { d.at.x += (d.home.x - d.at.x) * 0.02; d.at.z += (d.home.z - d.at.z) * 0.02; }
  }
  rest.forEach((d, i) => { const row = i < 8 ? 0 : 1; d.at = { x: (i % 8 - 3.5) * 84 + (row ? 0 : 20), z: row ? -190 : -285 }; });
}
