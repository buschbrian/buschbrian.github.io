import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { data2d, halves, heights } from "/projects/lake-bonneville/grids.js";
import { terrain } from "/projects/lake-bonneville/terrain.js";
import { LIFT, landFragment, landVertex, press } from "./shaders.js";

const RAD = Math.PI / 180;
export const ease = t => t * t * (3 - 2 * t);

export function stage(root, { touched, hovered }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const camera = new THREE.PerspectiveCamera(36, 1, .02, 180);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { minDistance: .35, maxDistance: 70, maxPolarAngle: 84 * RAD, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8 });
  const uniforms = {
    uAbove: { value: null }, uRiver: { value: null }, uJoin: { value: null }, uRamp: { value: null },
    uFrame: { value: new THREE.Vector4() }, uCoarse: { value: new THREE.Vector4() }, uCells: { value: new THREE.Vector2() },
    uBack: { value: new THREE.Vector3() }, uFall: { value: 1 }, uWater: { value: .1 }, uTilt: { value: 0 }, uTone: { value: 1 }, uTime: { value: 0 }, uHaze: { value: 14 }
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let land, river, look, labels = [], width = 1, height = 1, queued = 0, motion = 0, awake = 0, last = 0, free = { left: 0, top: 0, right: 1, bottom: 1 };
  const point = new THREE.Vector3(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();

  // Where a spot on the map is in the scene. Map x and y are meters from the northwest corner.
  const sceneX = x => x / 1000 + uniforms.uFrame.value.x, sceneZ = y => y / 1000 + uniforms.uFrame.value.y;
  const mapX = x => (x - uniforms.uFrame.value.x) * 1000, mapY = z => (z - uniforms.uFrame.value.y) * 1000;
  function topAt(x, y) {
    const spot = river.probe(x, y);
    if (!spot) return 0;
    const wet = spot.join <= Math.max(1, Math.ceil(uniforms.uWater.value / .3048 - .001));
    const h = wet ? Math.max(spot.above, uniforms.uWater.value) : spot.above;
    return (press(h) + uniforms.uTilt.value * (spot.river - river.info.base)) * LIFT;
  }

  function open(data, style) {
    river = data;
    look = style;
    const { info } = data, w = info.cols * info.cell / 1000, h = info.rows * info.cell / 1000;
    for (const key of ["uAbove", "uRiver", "uJoin", "uRamp"]) uniforms[key].value?.dispose();
    uniforms.uFrame.value.set(-w / 2, -h / 2, w, h);
    uniforms.uCoarse.value.set(info.gridCols, info.gridRows, info.grid / 1000, 0);
    uniforms.uCells.value.set(info.cols, info.rows);
    uniforms.uFall.value = info.enters - info.leaves;
    uniforms.uAbove.value = heights(data.above, info.cols, info.rows, m => m);
    uniforms.uAbove.value.anisotropy = 4;
    uniforms.uRiver.value = data2d(halves(data.river), info.gridCols, info.gridRows, THREE.RedFormat, THREE.HalfFloatType);
    // A shoreline runs between a wet cell and a dry one, so let water reach one cell further.
    const { join } = data, reach = join.slice(), across = info.cols;
    for (let i = across + 1; i < join.length - across - 1; i++) {
      const a = Math.min(join[i - 1], join[i + 1]), b = Math.min(join[i - across], join[i + across]), m = a < b ? a : b;
      if (m < reach[i]) reach[i] = m;
    }
    const joined = data2d(reach, info.cols, info.rows, THREE.RedFormat, THREE.UnsignedByteType);
    joined.minFilter = joined.magFilter = THREE.NearestFilter;
    uniforms.uJoin.value = joined;
    // The shader squares these screen colors to get light, and takes the root again at the end.
    const stops = style.ramp.split(" ").map(hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))), key = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const t = i / 255 * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t));
      key.set([...stops[k].map((v, j) => Math.round(v + (stops[k + 1][j] - v) * (t - k))), 255], i * 4);
    }
    uniforms.uRamp.value = data2d(key, 256, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    uniforms.uBack.value.set(...stops.at(-1).map(v => (v / 255) ** 2));
    if (land) {
      scene.remove(land);
      land.geometry.dispose();
    }
    land = terrain(material, uniforms.uFrame.value.toArray(), { small: .32, levels: 7, low: -.4, high: 2.2 });
    scene.add(land);

    layer.replaceChildren();
    labels = [];
    const tag = (text, x, y, kind, rank) => {
      const element = document.createElement("span");
      element.textContent = text;
      element.className = kind;
      layer.append(element);
      labels.push({ element, x, y, rank, w: element.offsetWidth, h: element.offsetHeight });
    };
    for (const [text, x, y] of style.towns) tag(text, x, y, "town", 0);
    // The posters count river miles from where the river enters the map.
    const miles = Math.floor(info.miles);
    for (let mile = 5; mile <= miles; mile += 5) {
      const [x, y] = info.path[Math.min(info.path.length - 1, Math.round(mile * 1609.344 / 50))];
      tag((mile === 5 ? "Mile " : "") + mile, x, y, "mile", 1);
    }
    place(home());
  }

  // A view is a target, a compass direction, a pitch and a distance.
  // The opening view turns the river until it fills the part of the window that no panel covers.
  function home() {
    const wide = free.right - free.left, tall = free.bottom - free.top, before = pose();
    const spots = river.info.path.filter((_, i) => i % 6 === 0).map(([x, y]) => [sceneX(x), sceneZ(y)]);
    function fit(turn) {
      let v = { x: 0, y: 0, z: 0, turn, pitch: look.pitch, dist: 16 };
      for (let round = 0; round < 7; round++) {
        aim(v);
        let left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
        for (const [x, z] of spots) {
          point.set(x, 0, z).project(camera);
          const px = (point.x + 1) * width / 2, py = (1 - point.y) * height / 2;
          left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
        }
        // Slide the target so that the middle of the river moves to the middle of the free space.
        const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / height, a = turn * RAD;
        const across = ((left + right) / 2 - (free.left + free.right) / 2) * scale;
        const ahead = -((top + bottom) / 2 - (free.top + free.bottom) / 2) * scale / Math.sin(v.pitch * RAD);
        v.x += Math.cos(a) * across + Math.sin(a) * ahead;
        v.z += Math.sin(a) * across - Math.cos(a) * ahead;
        v.dist = Math.min(68, Math.max(3, v.dist * Math.max((right - left) / wide, (bottom - top) / tall)));
      }
      return v;
    }
    const turns = wide > tall ? [look.turn] : [0, 30, 60, 90, 270, 300, 330];
    const best = turns.map(fit).reduce((a, b) => b.dist < a.dist ? b : a);
    aim(before);
    return best;
  }
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist,
      pitch: Math.asin(o.y / dist) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function aim(v) {
    controls.target.set(v.x, v.y, v.z);
    const flat = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * flat, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * flat);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }
  function place(v) {
    aim(v);
    controls.update();
    draw();
  }
  function between(a, b, t) {
    const v = {};
    for (const key of Object.keys(b)) {
      let delta = b[key] - a[key];
      if (key === "turn") delta -= 360 * Math.round(delta / 360);
      v[key] = a[key] + delta * t;
    }
    v.dist = a.dist * (b.dist / a.dist) ** t;
    return v;
  }

  // One animation runs at a time. step gets 0 to 1 and returns nothing.
  function animate(seconds, step, done = () => {}) {
    stop();
    if (reduced.matches) {
      step(1);
      done();
      return draw();
    }
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, Math.max(0, (now - start) / 1000 / seconds));
      motion = t < 1 ? requestAnimationFrame(tick) : 0;
      step(t);
      draw();
      if (t === 1) done();
    }
    motion = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(motion);
    motion = 0;
  }
  const go = (to, seconds = 1.4) => {
    const from = pose();
    animate(seconds, t => place(between(from, to, ease(t))));
  };

  // The river's own line has a bend every few hundred feet. The camera follows a calmer one.
  function flight() {
    const { path } = river.info, calm = [], reach = 22;
    for (let i = 0; i < path.length; i++) {
      let x = 0, y = 0, sum = 0;
      for (let j = Math.max(0, i - reach); j <= Math.min(path.length - 1, i + reach); j++) {
        const w = 1 - Math.abs(j - i) / (reach + 1);
        x += path[j][0] * w; y += path[j][1] * w; sum += w;
      }
      calm.push([x / sum, y / sum]);
    }
    const at = (list, i) => {
      const k = Math.min(list.length - 2, Math.max(0, Math.floor(i))), f = Math.min(1, Math.max(0, i - k));
      return [list[k][0] + (list[k + 1][0] - list[k][0]) * f, list[k][1] + (list[k + 1][1] - list[k][1]) * f];
    };
    let turn;
    return t => {
      const i = t * (path.length - 1), [x, y] = at(calm, i);
      const [ax, ay] = at(calm, i + 38), [bx, by] = at(calm, i - 26);
      const aim = Math.atan2(ax - bx, -(ay - by)) / RAD;
      if (turn === undefined) turn = aim;
      let delta = aim - turn;
      delta -= 360 * Math.round(delta / 360);
      turn += delta * .035;
      const spot = path[Math.round(i)];
      return { mile: i * 50 / 1609.344, level: spot[2],
        view: { x: sceneX(x), y: uniforms.uTilt.value * (spot[2] - river.info.base) * LIFT, z: sceneZ(y), turn, pitch: 27, dist: 2.5 } };
    };
  }

  // March along the sight line until it goes below the ground.
  function pick(px, py) {
    mouse.set(px / width * 2 - 1, 1 - py / height * 2);
    ray.setFromCamera(mouse, camera);
    const { origin, direction } = ray.ray;
    if (direction.y > -.01) return null;
    let before = Math.max(0, (origin.y - 2.2) / -direction.y);
    const end = (origin.y + .4) / -direction.y, step = Math.max(.01, (end - before) / 260);
    const under = d => {
      const x = mapX(origin.x + direction.x * d), y = mapY(origin.z + direction.z * d);
      return origin.y + direction.y * d < topAt(x, y);
    };
    for (let d = before; d <= end + step; d += step) {
      if (!under(d)) { before = d; continue; }
      let a = before, b = d;
      for (let i = 0; i < 9; i++) under((a + b) / 2) ? b = (a + b) / 2 : a = (a + b) / 2;
      const x = mapX(origin.x + direction.x * b), y = mapY(origin.z + direction.z * b), spot = river.probe(x, y);
      return spot && { x, y, ...spot };
    }
    return null;
  }

  function tags() {
    const taken = [];
    for (const label of labels) {
      point.set(sceneX(label.x), topAt(label.x, label.y), sceneZ(label.y)).project(camera);
      const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2, half = label.w / 2 + 8;
      const show = point.z < 1 && x > 8 && x + label.w < free.right + 12 && x > free.left && y > free.top - 14 && y < free.bottom + 20 && !taken.some(b => Math.abs(b.x - x) < b.half + half && Math.abs(b.y - y) < 26);
      label.element.style.visibility = show ? "visible" : "hidden";
      if (!show) continue;
      taken.push({ x, y, half });
      label.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  function draw() {
    if (!queued) queued = requestAnimationFrame(render);
  }
  function render(now) {
    queued = 0;
    if (!river) return;
    // Water moves for a while after each input and then rests, to save power.
    const flowing = !reduced.matches && now < awake && !document.hidden;
    uniforms.uTime.value += Math.min(.05, Math.max(0, now - last) / 1000);
    last = now;
    uniforms.uHaze.value = Math.max(8, controls.getDistance() * 1.15);
    camera.near = Math.max(.01, controls.getDistance() * .02);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    land.choose(camera, 0, height / 430);
    tags();
    renderer.render(scene, camera);
    if (flowing) draw();
  }
  function wake() {
    awake = performance.now() + 20000;
    draw();
  }
  function resize() {
    width = root.clientWidth;
    height = root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, width * height > 2.5e6 ? 1.25 : 1.75));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.setViewOffset(width, height, (width - free.left - free.right) / 2, (height - free.top - free.bottom) / 2, width, height);
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(root);
  controls.addEventListener("start", () => { stop(); touched(); });
  controls.addEventListener("change", wake);
  let hover = 0;
  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || event.buttons || hover) return;
    hover = requestAnimationFrame(() => {
      hover = 0;
      if (river && !motion) hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
    });
  });
  canvas.addEventListener("pointerleave", () => hovered(null));
  let pressed;
  canvas.addEventListener("pointerdown", event => { pressed = [event.offsetX, event.offsetY]; });
  canvas.addEventListener("click", event => {
    if (river && pressed && Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) < 5) hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY, true);
  });
  canvas.addEventListener("keydown", event => {
    const turn = { ArrowLeft: -6, ArrowRight: 6 }[event.key], tip = { ArrowUp: 4, ArrowDown: -4 }[event.key];
    const near = { "+": .8, "=": .8, "-": 1.25 }[event.key];
    if (!turn && !tip && !near && event.key !== "Home") return;
    event.preventDefault();
    stop();
    touched();
    if (event.key === "Home") return go(home());
    const v = pose();
    if (event.shiftKey && (turn || tip)) {
      const a = v.turn * RAD, across = (turn || 0) / 60 * v.dist, ahead = (tip || 0) / 40 * v.dist;
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
    } else {
      v.turn += turn || 0;
      v.pitch = Math.min(88, Math.max(8, v.pitch + (tip || 0)));
      v.dist = Math.min(70, Math.max(.35, v.dist * (near || 1)));
    }
    place(v);
    wake();
  });
  resize();
  return { open, home, pose, place, between, go, animate, stop, flight, pick, draw, wake, uniforms, renderer,
    zoom(factor) { const v = pose(); go({ ...v, dist: Math.min(70, Math.max(.35, v.dist * factor)) }, .35); },
    room(space) { free = space; resize(); },
    moving: () => Boolean(motion) };
}
