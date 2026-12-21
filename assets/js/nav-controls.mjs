import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const UP = new THREE.Vector3(0, 1, 0);
const MOVE_KEYS = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1], KeyS: [0, 0, -1], ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyQ: [0, -1, 0], KeyE: [0, 1, 0],
};
const smooth = (t) => t * t * (3 - 2 * t);

// Shared camera navigation for the 3D pages, built on three.js OrbitControls.
// Drag orbits the point under the pointer, the wheel and pinch zoom toward the pointer,
// a double-click or double-tap flies to a point, and keys move the camera.
export function createNavControls(camera, dom, options = {}) {
  const opts = {
    bounds: null,
    pick: null,
    pickObjects: null,
    fallbackDepth: null,
    minAhead: null,
    floor: null,
    clearance: 0,
    constrain: null,
    minPolar: 0.01,
    maxPolar: Math.PI - 0.01,
    home: null,
    flyFilter: null,
    keyTarget: dom,
    keyFilter: null,
    label: "",
    ...options,
  };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const controls = new OrbitControls(camera, dom);
  controls.enableRotate = false;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = true;
  controls.zoomSpeed = 2;
  controls.enableDamping = !reduce.matches;

  const bounds = opts.bounds || new THREE.Box3().setFromCenterAndSize(controls.target, new THREE.Vector3(1, 1, 1).multiplyScalar(camera.position.distanceTo(controls.target) * 4 || 10));
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3()).length();
  const minAhead = opts.minAhead ?? size * 0.01;
  controls.minDistance = minAhead * 0.1;
  controls.maxDistance = size * 4;

  if (!dom.hasAttribute("tabindex")) dom.tabIndex = 0;
  if (!dom.hasAttribute("role")) dom.setAttribute("role", "application");
  if (opts.label) dom.setAttribute("aria-label", opts.label);

  let enabled = true;
  let drag = null;
  let spin = null;
  let fly = null;
  let lastTime = performance.now();
  let lastTap = null;
  let lastPointerType = "mouse";
  let press = null;
  let multiTouch = false;
  const touches = new Map();
  const held = new Map();
  const releasing = new Map();
  const home = { position: camera.position.clone(), target: controls.target.clone() };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();

  const forward = (out) => camera.getWorldDirection(out);
  const changed = () => controls.dispatchEvent({ type: "change" });

  function pickAt(clientX, clientY) {
    const r = dom.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    let point = null;
    if (opts.pick) point = opts.pick(raycaster);
    else if (opts.pickObjects) {
      const hit = raycaster.intersectObjects(opts.pickObjects, true)[0];
      if (hit) point = hit.point.clone();
    }
    if (point) return { point, hit: true };
    const depth = typeof opts.fallbackDepth === "function" ? opts.fallbackDepth()
      : opts.fallbackDepth ?? Math.max(camera.position.distanceTo(controls.target), minAhead);
    return { point: raycaster.ray.at(depth, new THREE.Vector3()), hit: false };
  }

  // Put the target on the view axis at the depth of the point under the pointer, so zoom
  // and pan follow that point. The view does not change, because the target stays on the axis.
  function setDepthAt(clientX, clientY) {
    const { point } = pickAt(clientX, clientY);
    const f = forward(v1);
    const depth = THREE.MathUtils.clamp(v2.subVectors(point, camera.position).dot(f), minAhead, controls.maxDistance * 0.95);
    controls.target.copy(camera.position).addScaledVector(f, depth);
  }

  function orbit(pivot, yaw, pitch) {
    const f = forward(v1);
    const polar = Math.acos(THREE.MathUtils.clamp(f.y, -1, 1));
    const tilt = THREE.MathUtils.clamp(pitch, polar - opts.maxPolar, polar - opts.minPolar);
    const right = v2.set(1, 0, 0).applyQuaternion(camera.quaternion);
    qa.setFromAxisAngle(UP, yaw).multiply(qb.setFromAxisAngle(right, tilt));
    camera.position.sub(pivot).applyQuaternion(qa).add(pivot);
    controls.target.sub(pivot).applyQuaternion(qa).add(pivot);
    camera.quaternion.premultiply(qa);
    camera.updateMatrixWorld();
  }

  function translate(delta) {
    camera.position.add(delta);
    controls.target.add(delta);
  }

  function stopMotion() {
    spin = null;
    fly = null;
  }

  function flyTo(target, position, duration = 900) {
    spin = null;
    fly = {
      t0: performance.now(),
      duration: reduce.matches ? 0 : duration,
      fromTarget: controls.target.clone(),
      fromPosition: camera.position.clone(),
      target: target.clone(),
      position: position.clone(),
    };
  }

  function flyToPoint(clientX, clientY) {
    if (opts.flyFilter && !opts.flyFilter(clientX, clientY)) return;
    const { point } = pickAt(clientX, clientY);
    const dir = v3.subVectors(point, camera.position);
    const distance = dir.length();
    if (distance < 1e-6) return;
    const end = Math.max(distance * 0.35, minAhead);
    flyTo(point, point.clone().addScaledVector(dir.normalize(), -end));
  }

  function reset() {
    const h = opts.home ? opts.home() : home;
    flyTo(h.target, h.position);
  }

  function setHome(position, target) {
    home.position.copy(position);
    home.target.copy(target);
  }

  function startRotate(e) {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pivot: pickAt(e.clientX, e.clientY).point, t: performance.now(), vy: 0, vp: 0 };
    controls.dispatchEvent({ type: "start" });
  }

  const midpoint = () => {
    const [a, b] = [...touches.values()];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };

  function onPointerDown(e) {
    if (!enabled) return;
    lastPointerType = e.pointerType;
    if (e.isPrimary) press = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
    stopMotion();
    controls.zoomSpeed = e.pointerType === "touch" ? 1 : 2;
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 1) {
        multiTouch = false;
        startRotate(e);
      } else {
        drag = null;
        multiTouch = true;
        // OrbitControls aims a pinch with page coordinates, which are wrong once the page scrolls.
        controls.zoomToCursor = !(window.scrollX || window.scrollY);
        setDepthAt(...midpoint());
      }
    } else if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) startRotate(e);
    else setDepthAt(e.clientX, e.clientY);
  }

  function onPointerMove(e) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (press && e.isPrimary) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y));
    if (!enabled || !drag || e.pointerId !== drag.id) return;
    const perPixel = (2 * Math.PI) / (dom.clientHeight || 1);
    const yaw = -(e.clientX - drag.x) * perPixel;
    const pitch = -(e.clientY - drag.y) * perPixel;
    const now = performance.now();
    const dt = Math.max((now - drag.t) / 1000, 1 / 240);
    drag.vy = yaw / dt;
    drag.vp = pitch / dt;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.t = now;
    orbit(drag.pivot, yaw, pitch);
    applyLimits();
    changed();
  }

  function onPointerUp(e) {
    const wasTouch = touches.delete(e.pointerId);
    if (drag && e.pointerId === drag.id) {
      const idle = performance.now() - drag.t;
      if (!reduce.matches && idle < 80) spin = { pivot: drag.pivot, vy: drag.vy, vp: drag.vp };
      drag = null;
      controls.dispatchEvent({ type: "end" });
    }
    const tap = Boolean(press) && e.isPrimary && press.moved < 10 && performance.now() - press.t < 300;
    if (wasTouch && touches.size === 0) controls.zoomToCursor = true;
    if (wasTouch && e.type === "pointerup" && touches.size === 0) {
      const now = performance.now();
      if (!tap || multiTouch) lastTap = null;
      else if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        lastTap = null;
        flyToPoint(e.clientX, e.clientY);
      } else lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
  }

  function onWheel(e) {
    if (!enabled) return;
    stopMotion();
    controls.zoomSpeed = 2;
    controls.zoomToCursor = true;
    setDepthAt(e.clientX, e.clientY);
  }

  function onDoubleClick(e) {
    if (!enabled || lastPointerType === "touch" || (press && press.moved >= 6)) return;
    flyToPoint(e.clientX, e.clientY);
  }

  function isFormField(target) {
    return Boolean(target && target.closest && target.closest("input, textarea, select, [contenteditable]"));
  }

  function onKeyDown(e) {
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey || isFormField(e.target)) return;
    if (opts.keyFilter && !opts.keyFilter(e)) return;
    if (e.key === "Home" || e.key === "r" || e.key === "R") {
      e.preventDefault();
      reset();
      return;
    }
    if (!MOVE_KEYS[e.code]) return;
    e.preventDefault();
    if (!held.size) controls.dispatchEvent({ type: "start" });
    stopMotion();
    if (!held.has(e.code)) held.set(e.code, performance.now());
    releasing.delete(e.code);
  }

  function release(code) {
    releasing.delete(code);
    if (held.delete(code) && !held.size) controls.dispatchEvent({ type: "end" });
  }

  // A short tap still moves the camera for a moment.
  function onKeyUp(e) {
    const pressed = held.get(e.code);
    if (pressed === undefined) return;
    const until = pressed + 120;
    if (performance.now() < until) releasing.set(e.code, until);
    else release(e.code);
  }

  const clearKeys = () => {
    held.clear();
    releasing.clear();
  };

  dom.addEventListener("pointerdown", onPointerDown, { capture: true });
  dom.addEventListener("pointermove", onPointerMove);
  dom.addEventListener("pointerup", onPointerUp);
  dom.addEventListener("pointercancel", onPointerUp);
  dom.addEventListener("wheel", onWheel, { capture: true, passive: true });
  dom.addEventListener("dblclick", onDoubleClick);
  opts.keyTarget.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearKeys);
  if (opts.keyTarget !== window) opts.keyTarget.addEventListener("focusout", clearKeys);

  function moveWithKeys(dt) {
    const f = forward(v1);
    const heading = v2.set(f.x, 0, f.z);
    if (heading.lengthSq() < 1e-6) heading.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);
    heading.normalize();
    const right = v3.set(-heading.z, 0, heading.x);
    let x = 0, y = 0, z = 0;
    for (const code of held.keys()) {
      const m = MOVE_KEYS[code];
      x += m[0];
      y += m[1];
      z += m[2];
    }
    const reach = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target), minAhead, size * 0.5);
    const step = reach * 0.8 * dt;
    const delta = new THREE.Vector3().addScaledVector(heading, z * step).addScaledVector(right, x * step).addScaledVector(UP, y * step);
    translate(delta);
  }

  // Shift the camera and target together, so a limit never turns the view.
  function applyLimits() {
    const p = camera.position;
    const fix = v3.set(0, 0, 0);
    const off = v1.subVectors(p, center);
    const r = off.length();
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const fov = Math.min(vfov, 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect));
    const maxRadius = (1.2 * size) / 2 / Math.sin(fov / 2);
    if (r > maxRadius) fix.addScaledVector(off, maxRadius / r - 1);
    if (opts.floor) {
      const ground = opts.floor(p.x + fix.x, p.z + fix.z) + opts.clearance;
      if (p.y + fix.y < ground) fix.y += ground - (p.y + fix.y);
    }
    if (opts.constrain) {
      const want = v2.copy(p).add(fix);
      const kept = opts.constrain(want.clone());
      if (kept) fix.add(kept.sub(want));
    }
    if (fix.lengthSq() > 0) translate(fix);
  }

  function update(dt) {
    const now = performance.now();
    if (dt === undefined) dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    if (!enabled) return;
    let moved = false;
    if (fly) {
      const u = fly.duration ? Math.min((now - fly.t0) / fly.duration, 1) : 1;
      const k = smooth(u);
      controls.target.lerpVectors(fly.fromTarget, fly.target, k);
      camera.position.lerpVectors(fly.fromPosition, fly.position, k);
      if (u >= 1) fly = null;
      moved = true;
    } else if (held.size) {
      moveWithKeys(dt);
      moved = true;
    }
    for (const [code, until] of releasing) if (now >= until) release(code);
    if (spin && !drag) {
      orbit(spin.pivot, spin.vy * dt, spin.vp * dt);
      const decay = Math.exp(-dt * 8);
      spin.vy *= decay;
      spin.vp *= decay;
      if (Math.abs(spin.vy) + Math.abs(spin.vp) < 0.01) spin = null;
      moved = true;
    }
    controls.update();
    const ahead = camera.position.distanceTo(controls.target);
    if (ahead < minAhead) controls.target.copy(camera.position).addScaledVector(forward(v1), minAhead);
    applyLimits();
    if (moved) changed();
  }

  function setEnabled(on) {
    enabled = on;
    controls.enabled = on;
    if (!on) {
      drag = null;
      clearKeys();
      touches.clear();
      stopMotion();
    }
    lastTime = performance.now();
  }

  function dispose() {
    dom.removeEventListener("pointerdown", onPointerDown, { capture: true });
    dom.removeEventListener("pointermove", onPointerMove);
    dom.removeEventListener("pointerup", onPointerUp);
    dom.removeEventListener("pointercancel", onPointerUp);
    dom.removeEventListener("wheel", onWheel, { capture: true });
    dom.removeEventListener("dblclick", onDoubleClick);
    opts.keyTarget.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", clearKeys);
    opts.keyTarget.removeEventListener("focusout", clearKeys);
    controls.dispose();
  }

  return {
    controls,
    update,
    flyTo,
    flyToPoint,
    pickAt,
    reset,
    setHome,
    setEnabled,
    dispose,
    get enabled() { return enabled; },
    get busy() { return Boolean(drag || fly || spin || held.size); },
  };
}
