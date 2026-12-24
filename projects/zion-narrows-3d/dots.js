// The laser returns themselves. Each dot is one return, where it was measured, as bright as it came back. Color is height above the river, and green for plants.
import * as THREE from "three";
import { Reader, bytes, json, part } from "./data.js";

const VERTEX = /* glsl */`
precision highp float;
in vec2 aD; out vec3 vC;
uniform sampler2D uLevel; uniform vec3 uLo, uEye; uniform vec4 uScan; uniform float uGrid, uSize, uHigh, uAll, uFar;
void main() {
  vec3 q = position / uGrid + uLo, p = vec3(q.x, q.z, -q.y);
  vec2 l = textureLod(uLevel, (q.xy - vec2(-200., -300.)) / vec2(2000., 3500.), 0.).rg * vec2(63.75, 255.); float h = p.y - l.x, d = distance(p, uEye), gap = uScan.w - distance(p, uScan.xyz);
  vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
  // The fine dots by the river stand in for the coarse ones there.
  if (gap < 0. || d < .7 || (uAll > .5 && uFar < .5 && l.y < 58. && h < 136.)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float raw = uSize * projectionMatrix[1][1] * uHigh * .5 / max(.1, -mv.z); gl_PointSize = clamp(raw, 1.3, 10.);
  vec3 low = vec3(.30, .085, .040), mid = vec3(.78, .30, .115), top = vec3(.95, .80, .60); float t = clamp(h / 330., 0., 1.);
  vec3 c = t < .35 ? mix(low, mid, t / .35) : mix(mid, top, (t - .35) / .65);
  if (h < .45 && l.y < 20.) c = vec3(.10, .24, .36);
  if (aD.y > .6) c = mix(vec3(.10, .26, .065), vec3(.24, .44, .11), clamp(h / 60., 0., 1.));
  c *= .28 + 1.25 * aD.x; c *= min(1., raw / 1.3) * .5 + .5;
  c *= exp(-d / mix(420., 9000., uFar));
  vC = c * 1.15 + vec3(1.5, .72, .24) * exp(-gap * mix(.35, .02, uFar)) * .9;
}`;
const FRAGMENT = "precision highp float; in vec3 vC; out vec4 outColor; void main() { vec2 p = gl_PointCoord - .5; if (dot(p, p) > .25) discard; outColor = vec4(vC, 1.); }";

export async function makeDots(world) {
  const info = await json("dots.json"), { shared, river } = world, group = new THREE.Group(), parts = new Map(), high = { value: 900 };
  function build(data, m, grid, size, all) {
    const r = new Reader(data), pos = r.u16(m.n, 3), more = r.u8(m.n, 2), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aD", new THREE.BufferAttribute(more, 2, true));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...shared, uHigh: high, uLo: { value: new THREE.Vector3(...m.lo) }, uGrid: { value: grid }, uSize: { value: size }, uAll: { value: all ? 1 : 0 } } }));
    p.frustumCulled = false;
    group.add(p);
    return p;
  }
  const out = { group, info, high, ready: false };
  out.loadAll = async (onBytes) => { if (!out.ready) { build(await bytes("dots.bin.gz", onBytes), info.all, info.all.grid, 3.1, true); out.ready = true; } };
  let busy = 0;
  out.near = (k, reach = 1.4) => Object.keys(info.near).map(Number).filter((p) => Math.abs(p + 0.5 - k * river.info.step / world.mesh.chunk) < reach).every((p) => parts.get(p));
  out.stream = (k) => {
    const here = k * river.info.step / world.mesh.chunk, gap = (p) => Math.abs(p + 0.5 - here);
    for (const p of Object.keys(info.near).map(Number).filter((p) => gap(p) < 3).sort((a, b) => gap(a) - gap(b))) {
      if (parts.has(p) || busy >= 3) continue;
      parts.set(p, null);
      busy++;
      part(`dots${String(p).padStart(2, "0")}.bin.gz`).then((d) => parts.set(p, build(d, info.near[p], info.grid, 0.34, false))).catch(() => parts.delete(p)).finally(() => { busy--; world.onPart?.(); out.stream(k); });
    }
    for (const [p, o] of parts) if (o && gap(p) > 6) { group.remove(o); o.geometry.dispose(); o.material.dispose(); parts.delete(p); }
  };
  return out;
}
