import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as glsl from "./shaders.js";

const RAD = Math.PI / 180, WIDE = 512, M = 100; // one unit is 100 meters
// The ground through the evening: paper, warm light, violet, night.
const SKY = [[0, [.988, .972, .925]], [.3, [.975, .885, .80]], [.46, [.93, .785, .725]], [.56, [.29, .235, .365]], [.72, [.19, .175, .30]], [1, [.075, .088, .165]]];
const sky = v => { const i = Math.max(1, SKY.findIndex(s => s[0] >= v)), [a, p] = SKY[i - 1], [b, q] = SKY[i]; return p.map((c, k) => c + (q[k] - c) * (v - a) / (b - a)); };
const LOW = 4; // meters, for a building without a height on the map
export const ease = t => t * t * (3 - 2 * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export function stage(root, { picked, hovered }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write screen colors
  const camera = new THREE.PerspectiveCamera(28, 1, .5, 700), scene = new THREE.Scene(), controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { maxPolarAngle: 78 * RAD, minDistance: 4, maxDistance: 260, screenSpacePanning: false, zoomToCursor: true, enableDamping: false });
  const shared = { uSize: { value: new THREE.Vector2() }, uNight: { value: 0 }, uPaper: { value: new THREE.Vector3(...sky(0)) }, uPixel: { value: .001 }, uSharp: { value: 1 },
    uWalk: { value: 0 }, uFocus: { value: 0 }, uMix: { value: 1 }, uNow: { value: null }, uWas: { value: null }, uDoor: { value: new THREE.Vector4(-1, -1, 0, 0) } };
  let W = 1, H = 1, width = 1, height = 1, queued = 0, labels = [], city, flight = null, free = { left: 0, top: 0, bottom: 0 };
  const material = (vertexShader, fragmentShader, more = {}, uniforms = {}) => new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader, fragmentShader, transparent: true, depthWrite: false, ...more });
  const add = (geometry, mat, order) => { const mesh = new THREE.Mesh(geometry, mat); mesh.renderOrder = order; mesh.frustumCulled = false; scene.add(mesh); return mesh; };

  // ---------- Ground ----------
  function ground(data) {
    const unit = data.unit / M, pos = [], day = [], dark = [];
    const put = (x, y, up, a, b) => { pos.push(x, up, H - y); day.push(...a); dark.push(...b); };
    const pairs = flat => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i] * unit, flat[i + 1] * unit)); return out; };
    const area = (flat, up, a, b) => { const p = pairs(flat); for (const t of THREE.ShapeUtils.triangulateShape(p, [])) for (const i of t) put(p[i].x, p[i].y, up, a, b); };
    const ribbon = (flat, half, up, a, b) => {
      const p = pairs(flat), side = p.map((q, i) => {
        const n = p[Math.min(i + 1, p.length - 1)].clone().sub(p[Math.max(i - 1, 0)]).normalize();
        return new THREE.Vector2(-n.y * half, n.x * half);
      });
      for (let i = 1; i < p.length; i++) {
        const c = [[p[i - 1], side[i - 1], 1], [p[i - 1], side[i - 1], -1], [p[i], side[i], 1], [p[i], side[i], -1]].map(([q, s, k]) => [q.x + s.x * k, q.y + s.y * k]);
        for (const j of [0, 1, 2, 2, 1, 3]) put(...c[j], up, a, b);
      }
    };
    for (const p of data.park) area(p, 0, [.885, .905, .80], [.095, .145, .19]);
    for (const p of data.water) area(p, 0, [.72, .82, .86], [.10, .20, .32]);
    for (const [, l] of data.river) ribbon(l, .14, 0, [.66, .79, .85], [.12, .25, .38]);
    for (const [, l] of data.rail) ribbon(l, .03, .001, [.70, .67, .63], [.28, .29, .38]);
    for (const [lanes, l] of data.freeway) ribbon(l, lanes * .02 + .03, .002, [.80, .775, .735], [.155, .165, .25]);
    const g = new THREE.BufferGeometry();
    for (const [name, a] of [["position", pos], ["aColor", day], ["aDark", dark]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
    add(g, material(glsl.flatVertex, glsl.flatFragment, { side: THREE.DoubleSide, depthTest: false }), 0);
  }

  function blocks({ x, y, size, height: tall }, unit) {
    const pos = [], side = [], index = [], scale = unit / M, sun = new THREE.Vector2(.8, .6).normalize();
    for (let b = 0, at = 0; b < size.length; at += size[b++]) {
      let p = [];
      for (let i = at; i < at + size[b]; i++) p.push(new THREE.Vector2(x[i] * scale, H - y[i] * scale));
      if (THREE.ShapeUtils.area(p) < 0) p = p.reverse();
      const top = (tall[b] || LOW) / M, base = pos.length / 3;
      for (const q of p) { pos.push(q.x, top, q.y); side.push(1); }
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(p, [])) index.push(base + i, base + j, base + k);
      for (let i = 0; i < p.length; i++) {
        const q = p[i], r = p[(i + 1) % p.length], v = pos.length / 3, len = Math.hypot(r.x - q.x, r.y - q.y) || 1;
        const lit = clamp(.42 + .42 * ((r.y - q.y) / len * -sun.x + (r.x - q.x) / len * sun.y));
        pos.push(q.x, top, q.y, r.x, top, r.y, q.x, 0, q.y, r.x, 0, r.y); side.push(lit, lit, lit, lit);
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1)); g.setIndex(index);
    const uSun = { value: sun.clone().multiplyScalar(1.5) };
    add(g, material(glsl.blockVertex, glsl.blockFragment, { depthWrite: true, side: THREE.DoubleSide }, { uShadow: { value: 1 }, uSun }), 1);
    add(g, material(glsl.blockVertex, glsl.blockFragment, { depthWrite: true, transparent: false, side: THREE.DoubleSide }, { uShadow: { value: 0 }, uSun }), 2);
  }

  // ---------- Streets ----------
  const texture = nodes => {
    const t = new THREE.DataTexture(new Float32Array(WIDE * Math.ceil(nodes / WIDE) * 4).fill(9999), WIDE, Math.ceil(nodes / WIDE), THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  };
  function streets(data, net) {
    const ends = [], nodes = [], run = [], kind = [];
    for (let e = 0; e < net.edges; e++) {
      const p = net.line(e);
      let total = 0, at = 0;
      for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      const fit = total ? data.length[e] / total : 0; // the drawn line is slightly simplified
      for (let i = 1; i < p.length; i++) {
        const step = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * fit;
        ends.push(p[i - 1][0] / M, H - p[i - 1][1] / M, p[i][0] / M, H - p[i][1] / M);
        nodes.push(data.a[e], data.b[e]); run.push(at, at += step, data.length[e]); kind.push(data.kind[e]);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, a, n] of [["aEnds", ends, 4], ["aNodes", nodes, 2], ["aRun", run, 3], ["aKind", kind, 1]]) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(a), n));
    g.instanceCount = kind.length;
    shared.uNow.value = texture(net.nodes); shared.uWas.value = texture(net.nodes);
    add(g, material(glsl.streetVertex, glsl.streetFragment, { side: THREE.DoubleSide }), 3);
  }

  // ---------- Stops, the circle and the door ----------
  let dots, ring, stems;
  function stops({ x, y }, unit) {
    const g = new THREE.BufferGeometry(), n = x.length, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = x[i] * unit / M; pos[i * 3 + 2] = H - y[i] * unit / M; }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aTier", new THREE.BufferAttribute(new Float32Array(n), 1)); g.setAttribute("aWalk", new THREE.BufferAttribute(new Float32Array(n).fill(9999), 1));
    dots = new THREE.Points(g, material(glsl.stopVertex, glsl.stopFragment, { depthTest: false }));
    dots.renderOrder = 6; dots.frustumCulled = false; scene.add(dots);
    stems = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1b1b33, transparent: true, opacity: .75 }));
    stems.renderOrder = 5; stems.frustumCulled = false; scene.add(stems);
    const plane = new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2);
    ring = add(plane, material(glsl.ringVertex, glsl.ringFragment, { depthTest: false }, { uOpen: { value: 0 }, uFill: { value: .1 } }), 4);
    ring.position.y = .01; ring.visible = false;
  }

  const api = {
    build(data, net) {
      const { ground: base, streets: s, buildings, stops: p } = data;
      [W, H] = base.size.map(v => v / M); shared.uSize.value.set(W, H); city = net;
      ground(base); blocks(buildings, base.unit); streets(s, net); stops(p, base.unit);
    },
    // The three walks to a stop, for the hour. The old hour stays in the second texture for the blend.
    tiers(any, fifteen, ten, tierOf) {
      const was = shared.uNow.value, now = shared.uWas.value, a = now.image.data, b = was.image.data;
      for (let n = 0; n < city.nodes; n++) { a[n * 4] = any[n]; a[n * 4 + 1] = fifteen[n]; a[n * 4 + 2] = ten[n]; a[n * 4 + 3] = b[n * 4 + 3]; }
      now.needsUpdate = true; shared.uNow.value = now; shared.uWas.value = was; shared.uMix.value = 0;
      const t = dots.geometry.attributes.aTier;
      t.array.set(tierOf); t.needsUpdate = true;
    },
    door(spot, walk, stopWalk, { a, b, length }) {
      const now = shared.uNow.value, d = now.image.data;
      for (let n = 0; n < city.nodes; n++) d[n * 4 + 3] = walk[n];
      now.needsUpdate = true;
      shared.uDoor.value.set(a[spot.edge], b[spot.edge], spot.along, length[spot.edge]);
      ring.position.x = spot.x / M; ring.position.z = H - spot.y / M;
      const t = dots.geometry.attributes.aWalk, p = dots.geometry.attributes.position.array;
      t.array.set(stopWalk); t.needsUpdate = true;
      api.stopWalk = stopWalk; api.position = p;
    },
    // open: the circle, 0 to 1. walk: meters walked so far. focus: how far the rest of the city steps back.
    progress({ open, fill, walk, focus }) {
      ring.visible = open > 0; ring.material.uniforms.uOpen.value = open; ring.material.uniforms.uFill.value = fill;
      shared.uWalk.value = walk; shared.uFocus.value = focus;
      const lines = [];
      if (api.stopWalk) for (let i = 0; i < api.stopWalk.length; i++) if (api.stopWalk[i] <= Math.min(walk, 800)) { const [x, , z] = api.position.subarray(i * 3, i * 3 + 3); lines.push(x, 0, z, x, .55, z); }
      stems.geometry.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3)); stems.geometry.setDrawRange(0, lines.length / 3); stems.visible = lines.length > 0;
      api.draw();
    },
    mix(v) { shared.uMix.value = v; api.draw(); },
    night(v) {
      shared.uPaper.value.set(...sky(v));
      v = shared.uNight.value = ease(clamp((v - .47) / .08));
      renderer.setClearColor(new THREE.Color().setRGB(...shared.uPaper.value, THREE.LinearSRGBColorSpace), 1);
      stems?.material.color.setRGB(...[.1, .1, .2].map((c, i) => c + ([1, .95, .82][i] - c) * v), THREE.LinearSRGBColorSpace);
      root.classList.toggle("dark", v > .5);
      api.draw();
    },
    labels(list) {
      labels = list.map(l => { const el = document.createElement("span"); el.textContent = l.text; el.className = l.kind ?? ""; layer.append(el); return { ...l, el }; });
    },
    label(name, x, y, show = true) { const l = labels.find(q => q.name === name); Object.assign(l, { x, y, show }); api.draw(); },
    // Look at a spot in meters from the corner, from so many units away.
    look(x, y, distance, { turn = -18, tilt = 47, time = 0 } = {}) {
      const target = new THREE.Vector3(x / M, 0, H - y / M), a = turn * RAD, t = tilt * RAD;
      const from = target.clone().add(new THREE.Vector3(Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)).multiplyScalar(distance));
      if (!time) { flight = null; controls.target.copy(target); camera.position.copy(from); controls.update(); return api.draw(); }
      flight = { start: performance.now(), time, a: [camera.position.clone(), controls.target.clone()], b: [from, target] };
      api.draw();
    },
    // The panel covers part of the window, so the middle of the picture moves to the open part.
    free(next) { free = next; resize(); },
    // How far away a circle of so many units across fits the open part of the window.
    fit(across, tilt = 47) {
      const k = 2 * Math.tan(camera.fov * RAD / 2), wide = across / k * height / (width - free.left - 24), tall = across * Math.sin(tilt * RAD) * 1.12 / k * height / (height - free.top - free.bottom - 24);
      return Math.max(wide, tall);
    },
    // Whether a circle, in meters, is all in the open part of the window, now or where the camera is headed.
    holds(x, y, radius) {
      const eye = camera.clone(), p = new THREE.Vector3();
      if (flight) { eye.position.copy(flight.b[0]); eye.lookAt(flight.b[1]); }
      eye.updateMatrixWorld();
      for (let i = 0; i < 48; i++) {
        const a = i / 24 * Math.PI;
        p.set((x + Math.cos(a) * radius) / M, 0, H - (y + Math.sin(a) * radius) / M).project(eye);
        const px = (p.x + 1) / 2 * width, py = (1 - p.y) / 2 * height;
        if (px < free.left || px > width || py < free.top || py > height - free.bottom) return false;
      }
      return true;
    },
    draw() { queued ||= requestAnimationFrame(frame); },
  };

  function frame(now) {
    queued = 0;
    if (flight) {
      const t = clamp((now - flight.start) / flight.time), k = ease(t);
      camera.position.lerpVectors(flight.a[0], flight.b[0], k); controls.target.lerpVectors(flight.a[1], flight.b[1], k); camera.lookAt(controls.target);
      if (t >= 1) { flight = null; controls.update(); } else api.draw();
    }
    renderer.render(scene, camera);
    const p = new THREE.Vector3(), taken = [];
    for (const l of labels) {
      p.set(l.x / M, l.up ?? 0, H - l.y / M).project(camera);
      const x = (p.x + 1) / 2 * width, y = (1 - p.y) / 2 * height, w = l.el.offsetWidth / 2 + 6;
      const on = l.show !== false && p.z < 1 && x > free.left + w && x < width - w && y > Math.max(60, free.top + 10) && y < height - free.bottom - 14 && !taken.some(q => Math.abs(q[0] - x) < q[2] + w && Math.abs(q[1] - y) < 20);
      if (on) taken.push([x, y, w]);
      l.el.style.visibility = on ? "visible" : "hidden";
      if (on) l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }
  function resize() {
    width = root.clientWidth; height = root.clientHeight;
    const sharp = Math.min(devicePixelRatio, 2);
    renderer.setPixelRatio(sharp); renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.setViewOffset(width, height, -free.left / 2, (free.bottom - free.top) / 2, width, height); camera.updateProjectionMatrix();
    shared.uPixel.value = 2 * Math.tan(camera.fov * RAD / 2) / height; shared.uSharp.value = sharp;
    api.draw();
  }
  new ResizeObserver(resize).observe(root);
  controls.addEventListener("change", () => api.draw());
  controls.keyPanSpeed = 45; controls.listenToKeyEvents(canvas);
  let down = null;
  canvas.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; flight = null; });
  canvas.addEventListener("pointerup", e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 5) pick(e.clientX, e.clientY);
    down = null;
  });
  canvas.addEventListener("keydown", e => { // the middle of the open part of the window
    if (e.key === "Enter") { e.preventDefault(); picked(controls.target.x * M, (H - controls.target.z) * M); }
    else if ("+=-_".includes(e.key)) { const out = "-_".includes(e.key); camera.position.sub(controls.target).multiplyScalar(out ? 1.2 : 1 / 1.2).clampLength(controls.minDistance, controls.maxDistance).add(controls.target); controls.update(); api.draw(); }
  });
  function pick(px, py) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / width * 2 - 1, 1 - py / height * 2), camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (hit) picked(hit.x * M, (H - hit.z) * M);
  }
  // The stop under the pointer. A reached stop stands on a stem, so its raised spot is the one to test.
  canvas.addEventListener("pointermove", e => {
    if (e.pointerType === "touch" || down || !dots) return;
    const p = dots.geometry.attributes.position.array, v = new THREE.Vector3(), reach = shared.uFocus.value > .5 ? Math.min(shared.uWalk.value, 800) : -1;
    let best = -1, near = 11;
    for (let i = 0; i < p.length / 3; i++) {
      const up = api.stopWalk?.[i] <= reach;
      if (reach >= 0 && !up) continue;
      v.set(p[i * 3], up ? .55 : .03, p[i * 3 + 2]).project(camera);
      const d = Math.hypot((v.x + 1) / 2 * width - e.clientX, (1 - v.y) / 2 * height - e.clientY);
      if (d < near) { near = d; best = i; }
    }
    hovered(best, e.clientX, e.clientY);
  });
  canvas.addEventListener("pointerleave", () => hovered(-1));
  return api;
}
