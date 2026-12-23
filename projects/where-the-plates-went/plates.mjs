// The globe: it loads the packed plate model, draws it, and connects the story and the controls.
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildStory, both, SLAB2, FLOOR } from "./story.mjs";

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const slabStops = [[0, "#dcf4ff"], [12, "#a9e2ff"], [50, "#4fb0f5"], [100, "#4273e0"], [150, "#5b50b8"], [200, "#6a3f80"]];
const floorStops = [[0, "#d9f0dd"], [15, "#93d0c4"], [45, "#4a9fb0"], [90, "#2f7195"], [135, "#274f7b"], [180, "#223560"]];
const kinds = [["#ff8a5c", 3.2, "Ridge, plates part"], ["#ffc06e", 2.4, "Continental rift"], ["#cfc3bb", 1.3, "Transform, plates slide past"], ["#ffffff", 2.6, "Trench, teeth on upper plate"], ["#a08f88", 1.2, "Other or uncertain"], ["#f08cc8", 3.2, "Collision of continents"]];
const css = stops => "linear-gradient(90deg," + stops.map(([v, c]) => c + " " + 100 * v / stops.at(-1)[0] + "%").join() + ")";
$("slabRamp").style.background = css(slabStops);
$("floorRamp").style.background = css(floorStops);
$("key").innerHTML = [0, 1, 2, 3, 5, 4].map(k => [...kinds[k], k]).map(([c, w, n, k]) => '<svg width="34" height="12" aria-hidden="true"><path d="M0 9H34" stroke="' + c + '" stroke-width="' + w + '"/>' + (k === 3 ? '<path d="M7 9l4-7 4 7zM20 9l4-7 4 7z" fill="' + c + '"/>' : "") + "</svg><span>" + n + "</span>").join("") + [
  ['<path d="M0 6H34" stroke="#4fb0f5" stroke-width="12"/><path d="M10 0v12M24 0v12" stroke="#26364a" stroke-width="1.6"/>', "Every 20 million years of sinking"],
  ['<path d="M0 6H34" stroke="#6b6668" stroke-width="12"/>', "Slab older than 130 million years, a guess"],
  ['<path d="M0 6H34" stroke="#7d7c6e" stroke-width="12"/>', "Continent under shallow sea"],
  ['<path d="M0 6H34" stroke="#4b5260" stroke-width="12"/>', "No ocean floor in the model"]
].map(([d, n]) => '<svg width="34" height="12" aria-hidden="true">' + d + "</svg><span>" + n + "</span>").join("");

// ---------------------------------------------------------------- data
async function load() {
  const packed = await fetch(new URL("plates.bin", import.meta.url));
  if (!packed.ok) throw new Error("plates.bin did not load");
  const raw = new Uint8Array(await new Response(packed.body.pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const n = new DataView(raw.buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n))), col = {};
  let at = 4 + n;
  for (const [name, [kind, size]] of Object.entries(head.columns)) {
    const wide = kind === "i4", out = wide ? new Int32Array(size) : new Int16Array(size);
    for (let i = 0, v = 0; i < size; i++) {
      let d = raw[at + i] | raw[at + size + i] << 8;
      if (wide) d |= raw[at + 2 * size + i] << 16 | raw[at + 3 * size + i] << 24;
      out[i] = v = wide ? v + d | 0 : v + d << 16 >> 16;
    }
    at += size * (wide ? 4 : 2);
    col[name] = out;
  }
  return { head, col };
}
const { head, col } = await load();
const { times: TIMES, step: STEP, show: OLDEST } = head, PLATES = head.plates.length;
const pack = (...names) => {
  const parts = names.map(n => typeof n === "string" ? col[n] : n), w = parts.length, out = new Int16Array(parts[0].length * w);
  parts.forEach((p, k) => { for (let i = 0; i < p.length; i++) out[i * w + k] = p[i]; });
  return new T.InstancedBufferAttribute(out, w);
};
const quats = new Float32Array(PLATES * TIMES * 4);
for (let k = 0; k < 4; k++) for (let i = 0; i < PLATES * TIMES; i++) quats[i * 4 + k] = col["rot." + k][i] / 32767;

// ---------------------------------------------------------------- shaders
T.ColorManagement.enabled = false;
const rotations = new T.DataTexture(quats, TIMES, PLATES, T.RGBAFormat, T.FloatType);
rotations.needsUpdate = true;
const u = { uRot: { value: rotations }, uT: { value: OLDEST }, uSize: { value: new T.Vector2() }, uLower: { value: 13 }, uEye: { value: new T.Vector3() }, uOnly: { value: 0 }, uClear: { value: 0.68 } };
const vec = c => { const k = new T.Color(c); return "vec3(" + [k.r, k.g, k.b].map(v => v.toFixed(4)).join() + ")"; };
const ramp = (name, stops) => "vec3 " + name + "(float v){vec3 c=" + vec(stops[0][1]) + ";" + stops.slice(1).map(([v, c], i) => "c=mix(c," + vec(c) + ",clamp((v-" + stops[i][0].toFixed(1) + ")/" + (v - stops[i][0]).toFixed(1) + ",0.,1.));").join("") + "return c;}";
const vertexLib = `
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uRot; uniform float uT, uLower, uOnly; uniform vec2 uSize; uniform vec3 uEye;
const float KM = 6371.;
vec4 Q(float plate, float t) {
  float x = clamp(t / ${STEP}., 0., ${TIMES - 1}.); int i = int(x), p = int(plate + .5);
  return normalize(mix(texelFetch(uRot, ivec2(i, p), 0), texelFetch(uRot, ivec2(min(i + 1, ${TIMES - 1}), p), 0), fract(x)));
}
vec3 turn(vec4 q, vec3 v) { vec3 c = 2. * cross(q.xyz, v); return v + q.w * c + cross(q.xyz, c); }
vec3 carry(vec3 v, float plate, float base) { vec4 q = Q(plate, base); return turn(Q(plate, uT), turn(vec4(-q.xyz, q.w), v)); }
vec3 world(vec3 v) { return vec3(v.x, v.z, -v.y); }
vec4 clip(vec3 w) { return projectionMatrix * viewMatrix * vec4(w, 1.); }
const vec4 NOWHERE = vec4(2., 2., 2., 1.);
`;
const make = (vertexShader, fragmentShader, options = {}) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: vertexLib + vertexShader, fragmentShader: "precision highp float; out vec4 o; uniform vec3 uEye; uniform float uT, uClear;\n" + fragmentShader, uniforms: { ...u, ...options.uniforms }, side: T.DoubleSide, ...options.set });
const quad = attributes => {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  for (const [n, a] of Object.entries(attributes)) g.setAttribute(n, a);
  g.instanceCount = Object.values(attributes)[0].count;
  return g;
};
const into = (scene, geometry, material, order) => {
  const m = new T.Mesh(geometry, material);
  m.frustumCulled = false; m.renderOrder = order;
  scene.add(m);
  return m;
};
const inside = new T.Scene(), skin = new T.Scene(), ink = new T.Scene();
const ball = r => new T.SphereGeometry(r, 128, 96);
const CORE = 3480 / 6371;

// ---- the mantle and the core
const plain = "out vec3 vW; void main(){ vW = position; gl_Position = clip(position); }";
into(inside, ball(1), make(plain, `in vec3 vW;
void main() {
  vec3 ray = normalize(vW - uEye); float near = length(cross(uEye, ray));
  vec3 c = mix(vec3(.34, .13, .085), vec3(.135, .062, .062), smoothstep(${CORE.toFixed(4)}, 1., near));
  c += vec3(.11, .06, .045) * smoothstep(.012, 0., abs(near - ${(1 - 660 / 6371).toFixed(4)}));
  o = vec4(c, 1.);
}`, { set: { side: T.BackSide, depthWrite: false } }), 0);
into(inside, ball(CORE), make(plain, `in vec3 vW;
void main() {
  vec3 n = normalize(vW), e = normalize(uEye - vW); float f = max(dot(n, e), 0.);
  o = vec4(mix(vec3(.62, .2, .1), vec3(1., .66, .36), pow(f, 1.4)), 1.);
}`, { set: { side: T.FrontSide } }), 1);

// ---- slabs: each piece joins a trench to where that trench stood one step later
const farallon = new Set([902, 903, 909, 911, 970].map(p => head.plates.indexOf(p)).filter(i => i >= 0));
const isFar = Int16Array.from(col["slab.plate"], p => farallon.has(p) ? 1 : 0);
const slabs = into(inside, quad({
  iA: pack("slab.a.0", "slab.a.1", "slab.a.2", "slab.az0"), iB: pack("slab.b.0", "slab.b.1", "slab.b.2", "slab.az1"),
  iC: pack("slab.c.0", "slab.c.1", "slab.c.2", "slab.az2"), iD: pack("slab.d.0", "slab.d.1", "slab.d.2", "slab.az3"), iE: pack("slab.time", isFar)
}), make(`in vec4 iA, iB, iC, iD; in vec2 iE;
out vec3 vW, vN; out float vAge, vTime, vDepth, vLate;
const float DIP = .8727;
void main() {
  vec2 k = position.xy * vec2(1.05, 1.06) - vec2(.025, .03);                    // pieces overlap a little, so no cracks show
  k.y = min(k.y, (iE.x - uT) / ${STEP}.);                                       // the newest piece stops at today's trench
  float t = iE.x - k.y * ${STEP}.;
  if (iE.x <= uT || (uOnly > .5 && iE.y < .5)) { gl_Position = NOWHERE; return; }
  vec3 p = normalize(mix(mix(iA.xyz, iB.xyz, k.x), mix(iC.xyz, iD.xyz, k.x), k.y));
  vec4 az = vec4(iA.w, iB.w, iC.w, iD.w) / 32767. * 3.14159265, sn = sin(az), cs = cos(az);
  vec2 way = normalize(vec2(mix(mix(sn.x, sn.y, k.x), mix(sn.z, sn.w, k.x), k.y), mix(mix(cs.x, cs.y, k.x), mix(cs.z, cs.w, k.x), k.y)));
  vec3 e = normalize(cross(vec3(0., 0., 1.), p)), d = way.x * e + way.y * cross(p, e);
  float age = max(t - uT, 0.), top = 660. / 50., z = age < top ? age * 50. : 660. + (age - top) * uLower;
  vLate = max(z - 2850., 0.) / uLower; z = min(z, 2880.);
  float off = min(z, 660.) / tan(DIP) / KM, r = 1. - z / KM;
  vec3 up = p * cos(off) + d * sin(off), ahead = d * cos(off) - p * sin(off);
  vN = world(mix(ahead, up * cos(DIP) + ahead * sin(DIP), 1. - smoothstep(560., 760., z)));
  vW = world(up * r); vAge = age; vTime = t; vDepth = z;
  gl_Position = clip(vW);
}`, ramp("tint", slabStops) + String.raw`
in vec3 vW, vN; in float vAge, vTime, vDepth, vLate;
void main() {
  vec3 n = normalize(vN), e = normalize(uEye - vW), key = normalize(e + vec3(.25, .75, .1));
  float facing = abs(dot(n, e)), light = .74 + .31 * abs(dot(n, key));                  // a narrow range, so gray only ever means a guess
  vec3 c = tint(vAge) * light + vec3(.16, .2, .24) * pow(1. - facing, 3.) * exp(-vAge / 60.);
  float ring = abs(fract(vTime / 20. + .5) - .5) * 20., w = fwidth(vTime);
  c *= 1. - .34 * (1. - smoothstep(0., max(w * 1.2, .25), ring)) * step(w, 6.);
  float back = dot(normalize(vW), normalize(uEye)) * length(vW);
  c = mix(c, vec3(.2, .085, .075), smoothstep(.35, -.75, back) * .82);
  float guess = smoothstep(130., 215., vTime);                                  // by date, so an old view looks as uncertain as it is
  c = mix(c, vec3(dot(c, vec3(.3, .59, .11))), .55 * guess);
  float a = mix(1., .3, guess) * (1. - smoothstep(0., 22., vLate));
  o = vec4(c, a);
}`, { set: { alphaToCoverage: true } }), 2);

// ---- the surface is drawn to its own picture first, so it can fade as one sheet
const facing = "float lit(vec3 w){ vec3 n = normalize(w), e = normalize(uEye - w); return .62 + .42 * pow(max(dot(n, normalize(e + vec3(-.2, .5, .0))), 0.), .8); }\n";
into(skin, ball(1), make(plain, facing + "in vec3 vW; void main(){ o = vec4(" + vec("#4b5260") + " * lit(vW), .5); }", { set: { side: T.FrontSide } }), 0);
const near = "if (dot(vW, uEye - vW) <= 0.) discard; ";                          // flat pieces sag below the globe, so hide the far side by angle, not by depth
const flat = { depthTest: false, depthWrite: false, blending: T.NoBlending };
into(skin, quad({ iA: pack("floor.a.0", "floor.a.1", "floor.a.2", "floor.plate"), iB: pack("floor.b.0", "floor.b.1", "floor.b.2", "floor.base"), iD: pack("floor.d.0", "floor.d.1", "floor.d.2", "floor.birth"), iE: pack("floor.end", "floor.end") }),
  make(`in vec4 iA, iB, iD; in vec2 iE; out vec3 vW; out float vAge;
void main() {
  float base = iB.w, birth = iD.w, first = base == birth ? birth + ${head.floorStep}. : base;
  if (uT > first || uT <= iE.x) { gl_Position = NOWHERE; return; }
  float grown = clamp((birth + ${head.floorStep}. - uT) / ${head.floorStep}., 0., 1.);          // a strip opens from its old edge toward the ridge
  float y = mix(1. - grown - .7 * clamp((birth - uT) / 4., 0., 1.), 1.3, position.y);                 // older strips reach under younger ones
  vec3 p = mix(iA.xyz, iB.xyz, position.x * 1.16 - .08) + iD.xyz * y;
  vW = world(normalize(carry(normalize(p), iA.w, base))) * 1.0008;
  if (dot(normalize(vW), normalize(uEye)) < -.15) { gl_Position = NOWHERE; return; }
  vAge = max(birth + y * ${head.floorStep}. - uT, 0.);
  gl_Position = clip(vW);
}`, facing + ramp("tint", floorStops) + "in vec3 vW; in float vAge; void main(){ " + near + "o = vec4(tint(vAge) * lit(vW), .5); }", { set: flat }), 1);
const groups = { 1: "#d8a873", 2: "#c98a66", 3: "#b8ab83", 4: "#a99b83", 5: "#d9917a", 6: "#c2a07c", 7: "#d3b56c", 8: "#b18f97", 9: "#b0a295" };
const vertexTint = plate => {
  const out = new Float32Array(plate.length * 3), seen = {};
  for (let i = 0; i < plate.length; i++) {
    const c = seen[plate[i]] ??= new T.Color(groups[String(head.plates[plate[i]])[0]] ?? groups[9]);
    out.set([c.r, c.g, c.b], i * 3);
  }
  return new T.BufferAttribute(out, 3);
};
const shell = name => {
  const g = new T.BufferGeometry(), n = col[name + ".plate"].length, at = new Float32Array(n * 3), own = new Float32Array(n * 2);
  for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) at[i * 3 + k] = col[name + ".at." + k][i] / 32767;
  for (let i = 0; i < n; i++) { own[i * 2] = col[name + ".plate"][i]; own[i * 2 + 1] = col[name + ".from"][i]; }
  g.setAttribute("position", new T.BufferAttribute(at, 3)); g.setAttribute("aOwn", new T.BufferAttribute(own, 2)); g.setAttribute("aTint", vertexTint(col[name + ".plate"]));
  g.setIndex(new T.BufferAttribute(new Uint32Array(col[name + ".tri"]), 1));
  return g;
};
const shellVertex = r => "in vec2 aOwn; in vec3 aTint; out vec3 vW, vTint; void main(){ if (aOwn.y < uT) { gl_Position = NOWHERE; return; } vTint = aTint; vW = world(turn(Q(aOwn.x, uT), position)) * " + r + "; gl_Position = clip(vW); }";
const land = shell("land");
into(skin, shell("crust"), make(shellVertex("1.002"), facing + "in vec3 vW, vTint; void main(){ " + near + "o = vec4(mix(vTint, vec3(.27, .38, .42), .62) * lit(vW), .75); }", { set: flat }), 2);
into(skin, land, make(shellVertex("1.003"), facing + "in vec3 vW, vTint; void main(){ " + near + "o = vec4(vTint * lit(vW), 1.); }", { set: flat }), 3);

// ---- lines stay crisp on top, whatever the surface does
const front = "float front(vec3 w){ return smoothstep(.0, .06, dot(normalize(w), normalize(uEye - w))); }\n";
const over = { transparent: true, depthTest: false, depthWrite: false };
const coastGeometry = new T.BufferGeometry();
for (const n of ["position", "aOwn", "aTint"]) coastGeometry.setAttribute(n, land.getAttribute(n));
coastGeometry.setIndex(new T.BufferAttribute(new Uint32Array(col["land.edge"]), 1));
const coast = new T.LineSegments(coastGeometry, make(shellVertex("1.003"), front + "in vec3 vW, vTint; void main(){ o = vec4(mix(vec3(.12, .08, .07), vTint * 1.12, smoothstep(.2, .6, uClear)), front(vW) * mix(.45, .85, uClear)); }", { set: over }));
coast.frustumCulled = false; coast.renderOrder = 0; ink.add(coast);
// lines are stored in order of time; only the ones for the step in view are sent to be drawn
const allLines = { iA: pack("line.a.0", "line.a.1", "line.a.2", "line.one"), iB: pack("line.b.0", "line.b.1", "line.b.2", "line.two"), iE: pack("line.kind", "line.time") };
const firstLine = new Uint32Array(OLDEST / STEP + 2);
for (const v of col["line.time"]) firstLine[v / STEP + 1]++;
for (let i = 1; i < firstLine.length; i++) firstLine[i] += firstLine[i - 1];
const mostLines = firstLine.reduce((m, v, i) => i ? Math.max(m, v - firstLine[i - 1]) : 0, 0);
const lineAttributes = Object.fromEntries(Object.entries(allLines).map(([n, a]) => [n, new T.InstancedBufferAttribute(new Int16Array(mostLines * a.itemSize), a.itemSize).setUsage(T.DynamicDrawUsage)]));
let lineStep = -1;
function pickLines(t) {
  const step = Math.floor((t + 1) / STEP);
  if (step === lineStep) return;
  lineStep = step;
  const from = firstLine[step], to = firstLine[step + 1];
  for (const n in allLines) { const w = allLines[n].itemSize; lineAttributes[n].array.set(allLines[n].array.subarray(from * w, to * w)); lineAttributes[n].needsUpdate = true; }
  borderGeometry.instanceCount = tooth.instanceCount = to - from;
}
const lineHead = "in vec4 iA, iB; in vec2 iE; uniform float uRatio; out vec3 vW; flat out int vKind;\nvec3 ride(vec3 p){ return normalize(carry(normalize(p), iA.w, iE.y) + carry(normalize(p), iB.w, iE.y)); }\n";
const lineFragment = front + "in vec3 vW; flat in int vKind; uniform float uCase; const vec3 C[6] = vec3[6](" + kinds.map(k => vec(k[0])).join() + "); void main(){ o = uCase > 0. ? vec4(" + vec("#141011") + ", front(vW) * (vKind == 4 || vKind == 2 ? .35 : .8)) : vec4(C[vKind], front(vW) * (vKind == 4 ? .5 : vKind == 2 ? .75 : 1.)); }";
const ratio = { uRatio: { value: 1 } }, plainLine = { ...ratio, uCase: { value: 0 } }, cased = { ...ratio, uCase: { value: 1 } };
const borderGeometry = quad(lineAttributes), borderVertex = lineHead + "uniform float uCase;\nconst float WIDE[6] = float[6](" + kinds.map(k => k[1].toFixed(1)).join() + ");\n" + `void main() {
  vKind = int(iE.x + .5);
  vec3 a = world(ride(iA.xyz)) * 1.004, b = world(ride(iB.xyz)) * 1.004; vec4 ca = clip(a), cb = clip(b);
  vec2 way = normalize((cb.xy / cb.w - ca.xy / ca.w) * uSize + 1e-6); vec4 c = position.x < .5 ? ca : cb;
  float half_ = (WIDE[vKind] * .5 + uCase * 1.4) * uRatio;
  c.xy += (vec2(-way.y, way.x) * (position.y * 2. - 1.) + way * (position.x * 2. - 1.) * .5) * half_ * 2. / uSize * c.w;
  vW = position.x < .5 ? a : b; gl_Position = c;
}`;
const tooth = quad(lineAttributes);
tooth.setIndex([0, 1, 2]);
const toothVertex = lineHead + `uniform float uCase;
void main() {
  if (iE.x != 3.) { gl_Position = NOWHERE; return; }
  vKind = 3;
  vec3 a = ride(iA.xyz), b = ride(iB.xyz), m = normalize(a + b), way = normalize(b - a), left = cross(m, way);   // the overriding plate is on the left
  float s = min(.02, (9. + uCase * 4.) * uRatio * 2. * distance(uEye, world(m)) / (projectionMatrix[1][1] * uSize.y));   // 9 pixels tall, or less on a small globe
  if (length(b - a) < s) { gl_Position = NOWHERE; return; }                     // no room for a tooth
  vec3 p = (position.y > .5 ? m + left * s : m + way * (position.x - .5) * s * 1.2) - left * s * uCase * .12;
  vW = world(normalize(p)) * 1.004; gl_Position = clip(vW);
}`;
// a dark edge is drawn first, so the lines read on pale slabs, land and the core
const boundaries = [cased, plainLine].flatMap((uniforms, k) => [
  into(ink, borderGeometry, make(borderVertex, lineFragment, { set: over, uniforms }), 1 + k * 2),
  into(ink, tooth, make(toothVertex, lineFragment, { set: over, uniforms }), 2 + k * 2)]);

// ---------------------------------------------------------------- drawing
const canvas = document.querySelector("canvas"), stage = $("stage");
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setClearColor("#141011", 1);
renderer.autoClear = false;
const camera = new T.PerspectiveCamera(30, 1, 0.05, 30);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 1.6, maxDistance: 9, rotateSpeed: 0.6 });
const picture = new T.WebGLRenderTarget(2, 2, { samples: 4 });
const sheet = new T.Scene();
into(sheet, quad({ iZ: new T.InstancedBufferAttribute(new Float32Array(1), 1) }), make("out vec2 vUv; void main(){ vUv = position.xy; gl_Position = vec4(position.xy * 2. - 1., 0., 1.); }",
  "in vec2 vUv; uniform sampler2D uPicture; void main(){ vec4 c = texture(uPicture, vUv); float s = 1. - uClear, part = clamp((c.a - .5) * 2., 0., 1.), edge = smoothstep(0., .5, c.a); if (c.a < .01) discard; c.rgb = mix(c.rgb, vec3(dot(c.rgb, vec3(.3, .59, .11))), .85 * smoothstep(.08, .45, uClear)); o = vec4(c.rgb, edge * mix(pow(s, 1.7), pow(s, .85), part)); }",
  { uniforms: { uPicture: { value: picture.texture } }, set: { transparent: true, depthTest: false, depthWrite: false } }), 0);
let dirty = true, W = 0, H = 0, cap = 2, slow = 16;       // cap: highest pixel ratio used, lowered when frames come slowly
const poke = () => { dirty = true; };
controls.addEventListener("change", poke);
const wide = () => innerWidth > 860;
function size() {
  W = stage.clientWidth; H = stage.clientHeight;
  const r = Math.min(devicePixelRatio || 1, cap);
  renderer.setPixelRatio(r); renderer.setSize(W, H, false);
  picture.setSize(W * r, H * r); u.uSize.value.set(W * r, H * r); ratio.uRatio.value = r;
  // center the whole globe in the part of the window that the text and controls leave open
  const left = wide() ? $("story").offsetWidth : 0, right = wide() ? $("panel").offsetWidth : 0, top = wide() ? 44 : 40, bottom = wide() ? $("timeline").offsetHeight : 6;
  const open = Math.min(W - left - right, H - top - bottom), tan = Math.tan(Math.asin(1 / 4.4));
  camera.aspect = W / H; camera.fov = 2 * Math.atan(Math.min(tan * H / (0.95 * Math.max(open, 80)), 1.2)) * 180 / Math.PI;
  camera.setViewOffset(W, H, (right - left) / 2, (bottom - top) / 2, W, H);
  camera.updateProjectionMatrix(); poke();
  for (const e of $("eras").children) { e.textContent = e.title; if (e.scrollWidth > e.clientWidth) e.textContent = ""; }
}
new ResizeObserver(size).observe(stage);
canvas.addEventListener("webglcontextrestored", size);

// ---------------------------------------------------------------- names
const spot = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180; return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; };
const at = (p, plate, t) => {
  const x = clamp(t / STEP, 0, TIMES - 1), i = Math.floor(x), j = Math.min(i + 1, TIMES - 1), f = x - i, k = (plate * TIMES + i) * 4, m = (plate * TIMES + j) * 4;
  return new T.Vector3(...p).applyQuaternion(new T.Quaternion(...[0, 1, 2, 3].map(n => quats[k + n] * (1 - f) + quats[m + n] * f)).normalize());
};
const back = (p, plate, t) => { const k = (plate * TIMES + t / STEP) * 4; return new T.Vector3(...p).applyQuaternion(new T.Quaternion(-quats[k], -quats[k + 1], -quats[k + 2], quats[k + 3])).toArray(); };
const owner = p => { let best = -9, who = 0; for (let i = 0; i < col["land.plate"].length; i++) { const d = p[0] * col["land.at.0"][i] + p[1] * col["land.at.1"][i] + p[2] * col["land.at.2"][i]; if (d > best && col["land.from"][i] > 240) { best = d; who = col["land.plate"][i]; } } return who; };
const labels = [["North America", -98, 52], ["South America", -58, -12], ["Africa", 22, 4], ["Europe", 22, 52], ["Siberia", 105, 63], ["India", 78, 22], ["Australia", 134, -25], ["Antarctica", 70, -78], ["China", 110, 28], ["Arabia", 46, 23], ["Greenland", -41, 73], ["Utah", -111.8, 40.7, "pin"]]
  .map(([name, lon, lat, cls = ""]) => { const p = spot(lon, lat); return { name, cls, p, plate: owner(p) }; });
const seas = { 901: "Pacific plate", 902: "Farallon plate", 926: "Izanagi plate", 919: "Phoenix plate", 911: "Nazca plate", 918: "Kula plate", 505: "Tethys Ocean", 530: "Tethys Ocean", 534: "Tethys Ocean" };
const seaAt = {};
for (const [t, rows] of Object.entries(head.names)) {
  seaAt[t] = {};
  for (const [pid, name, area, c] of rows) {
    if (!seas[pid] || area < 0.012 || (pid >= 505 && pid <= 534 && !/tethys/i.test(name))) continue;
    const old = seaAt[t][seas[pid]];
    if (!old || old.area < area) seaAt[t][seas[pid]] = { area, plate: head.plates.indexOf(pid), p: back(c, head.plates.indexOf(pid), +t) };
  }
}
for (const name of new Set(Object.values(seas))) labels.push({ name, cls: "sea", sea: true });
for (const l of labels) { l.el = document.createElement("span"); l.el.className = l.cls; l.el.textContent = l.name; $("labels").append(l.el); }
const rings = [[both(660) + " down", 1 - 660 / 6371], ["Core, " + both(2890) + " down", CORE]].map(([name, r]) => { const el = document.createElement("span"); el.className = "deep"; el.textContent = name; $("labels").append(el); return { el, r }; });
function placeRings(show, taken, blocked) {
  const D = camera.position.length(), out = camera.position.clone().normalize(), right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  for (const { el, r } of rings) {
    let on = show && u.uClear.value > 0.4 && D > 2.6;
    if (on) {
      const side = right.clone().multiplyScalar(-0.64).addScaledVector(up, -0.77), v = out.clone().multiplyScalar(r * r / D).addScaledVector(side, r * Math.sqrt(1 - r * r / (D * D))).project(camera);
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H + 4, w = el.offsetWidth;
      on = !blocked(x, y, w);
      if (on) taken.push([x, y + 9, w]);
      el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) translateX(-50%)";
    }
    el.style.visibility = on ? "visible" : "hidden";
  }
}
function place(t) {
  const edge = stage.getBoundingClientRect(), boxes = ["header a", "header span", ".mast", "#chapter", "#steps", "#panel", "#timeline"].map(s => document.querySelector(s).getBoundingClientRect());
  const blocked = (x, y, w) => x - w / 2 < 4 || x + w / 2 > W - 4 || boxes.some(b => x + w / 2 > b.left - edge.left - 6 && x - w / 2 < b.right - edge.left + 6 && y + 18 > b.top - edge.top && y < b.bottom - edge.top + 4);
  const show = $("names").checked, ten = Math.round(t / 10) * 10, v = new T.Vector3(), taken = [];
  placeRings(show, taken, blocked);
  for (const l of [...labels].sort((a, b) => (b.cls === "pin") - (a.cls === "pin"))) {
    const s = l.sea ? seaAt[ten]?.[l.name] : l;
    let on = show && !!s;
    if (on) {
      const p = at(s.p, s.plate, t); v.set(p.x, p.z, -p.y);
      const open = v.dot(camera.position) - 1 > 0.25 * (camera.position.length() - 1);
      v.project(camera);
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, w = l.el.offsetWidth || l.name.length * 7;
      on = open && !blocked(x, y - 9, w) && !taken.some(b => Math.abs(b[0] - x) < (b[2] + w) / 2 + 6 && Math.abs(b[1] - y) < 19);
      if (on) { taken.push([x, y, w]); l.el.style.transform = "translate(" + x.toFixed(1) + "px," + (y + (l.cls === "pin" ? 5 : -9)).toFixed(1) + "px) translateX(-50%)"; }
    }
    l.el.style.visibility = on ? "visible" : "hidden";
  }
}

// ---------------------------------------------------------------- time and controls
const eras = [["Triassic", 250, 201.4], ["Jurassic", 201.4, 143.1], ["Cretaceous", 143.1, 66], ["Paleogene", 66, 23], ["Neogene", 23, 2.6], ["Quaternary", 2.6, 0]];
$("eras").innerHTML = eras.map(([n, a, b]) => '<i style="flex:' + (a - b) + ' 0 0" title="' + n + '">' + n + "</i>").join("");
$("ticks").innerHTML = [250, 200, 150, 100, 50, 0].map(v => '<span style="left:' + (100 - v / OLDEST * 100) + '%">' + (v === 250 ? '250<b> million years ago</b>' : v || "Today") + "</span>").join("");
let t = OLDEST, playing = false, flight = null, last = 0, told = "", era = -1;
const icon = { true: '<svg viewBox="0 0 20 20"><path d="M4 2h4v16H4zM12 2h4v16h-4z"/></svg>', false: '<svg viewBox="0 0 20 20"><path d="M5 2l13 8-13 8z"/></svg>' };
function setTime(v) {
  t = clamp(v, 0, OLDEST); u.uT.value = t; $("time").value = OLDEST - t;
  const n = Math.round(t), text = n ? n + " million years ago" : "Today";
  if (text !== told) {
    told = $("when").textContent = text; $("time").setAttribute("aria-valuetext", text);
  }
  const k = Math.max(eras.findIndex(([, a, b]) => t <= a && t > b), t <= 0 ? 5 : 0);
  if (k !== era) { era = k; $("era").textContent = eras[k][0]; [...$("eras").children].forEach((e, i) => e.classList.toggle("on", i === k)); }
  $("guess").hidden = t <= 130;
  poke();
}
function play(on) {
  if (on && t <= stopAt) setTime(replay);
  playing = on; $("play").innerHTML = icon[on]; $("play").setAttribute("aria-label", on ? "Pause" : "Play"); poke();
}
function setClear(v) { u.uClear.value = v; $("glass").value = v * 100; $("floorRamp").style.opacity = 1 - 0.7 * v; poke(); }
const eye = (lon, lat, far) => { const p = spot(lon, lat); return new T.Vector3(p[0], p[2], -p[1]).multiplyScalar(far); };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- chapters
const cities = {}, city = c => cities[c] ??= (p => ({ p, plate: owner(p) }))(spot(...c)), where = (c, t) => at(city(c).p, city(c).plate, t);
const sunk = age => 660 + (age - 13.2) * 13;                // km, at the speed the chapters start with
// the first step from which the pink line north of India is there at every later step
const collision = (() => {
  const seen = new Set();
  for (let i = 0; i < col["line.kind"].length; i++) {
    if (col["line.kind"][i] !== 5) continue;
    const [x, y, z] = [0, 1, 2].map(k => col["line.a." + k][i] / 32767), lon = Math.atan2(y, x) * 180 / Math.PI;
    if (lon > 65 && lon < 96 && z > 0) seen.add(col["line.time"][i]);
  }
  let v = 0;
  while (seen.has(v + STEP)) v += STEP;
  return v;
})();
const story = buildStory({
  away: (a, b, t) => 6371 * where(a, t).angleTo(where(b, t)),
  latitude: (a, t) => Math.asin(where(a, t).z) * 180 / Math.PI,
  moved: (a, t, later) => 6371 * where(a, t).angleTo(where(a, later)),
  depth: sunk, collision
});
let chapter = 0, stopAt = 0, replay = OLDEST, pace = 9, fade = null, wake = 0;
$("dots").replaceChildren(...story.map((c, k) => {
  const b = document.createElement("button");
  b.type = "button"; b.title = c.title; b.setAttribute("aria-label", "Chapter " + (k + 1) + ": " + c.title);
  b.onclick = () => openChapter(k);
  return b;
}));
function openChapter(k, still = calm) {
  chapter = (k + story.length) % story.length;
  const c = story[chapter], [lon, lat, far] = c.view, runs = c.from > c.to;
  clearTimeout(wake); flight = null;
  stopAt = c.to; replay = runs ? c.from : OLDEST; pace = c.pace ?? 9; fade = c.fade ?? null;
  play(false); setTime(still ? c.to : c.from);
  $("chapterTitle").textContent = c.title; $("chapterText").textContent = c.text; $("chapter").scrollTop = 0;
  [...$("dots").children].forEach((b, i) => i === chapter ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"));
  for (const id of ["slabs", "lines", "names"]) $(id).checked = true;
  $("farallon").checked = !!c.only; $("rate").value = 13;
  setRate(13); showLayers();
  const b = eye(lon, lat, far), clear = still && fade ? fade[2] : c.clear;
  if (still) { camera.position.copy(b); setClear(clear); }
  else flight = { a: camera.position.clone(), b, c: u.uClear.value, d: clear, k: 0, then: () => { if (runs) play(true); } };
  try { history.replaceState(null, "", chapter ? "#" + c.key : location.pathname + location.search); } catch { /* some embedded pages do not allow it */ }
}
// someone takes hold while the camera is still on its way: stop it there and go on with the chapter
function settle() { if (flight) { const f = flight; flight = null; setClear(f.d); f.then(); } }
function free() { clearTimeout(wake); settle(); stopAt = 0; replay = OLDEST; pace = 9; fade = null; play(false); }
const fromHash = () => story.findIndex(c => "#" + c.key === location.hash);
$("prev").onclick = () => openChapter(chapter - 1);
$("next").onclick = () => openChapter(chapter + 1);
$("reset").onclick = () => openChapter(chapter);
$("notes").onclick = () => $("about").showModal();
$("about").onclick = e => { if (e.target === $("about")) $("about").close(); };
addEventListener("hashchange", () => { const k = Math.max(fromHash(), 0); if (k !== chapter) openChapter(k); });

$("play").onclick = () => { clearTimeout(wake); if (flight) { settle(); play(true); } else play(!playing); };
$("time").oninput = e => { free(); setTime(OLDEST - e.target.value); };
$("glass").oninput = e => { const v = e.target.value / 100; settle(); fade = null; setClear(v); };
const down = age => { const z = 660 + (age - 13.2) * u.uLower.value; return z >= 2890 ? "At the core" : both(z).replace(" (", "<br>").replace(")", ""); };
const setRate = v => { u.uLower.value = v; $("rateOut").textContent = (v / 25.4).toFixed(2) + " in (" + v + " mm) a year"; $("deep").innerHTML = "<span>Surface</span><span>" + down(100) + "</span><span>" + down(200) + "</span>"; poke(); };
$("rate").oninput = e => setRate(+e.target.value);
function showLayers() { slabs.visible = $("slabs").checked; for (const b of boundaries) b.visible = $("lines").checked; u.uOnly.value = $("farallon").checked ? 1 : 0; poke(); }
for (const id of ["slabs", "lines", "names", "farallon"]) $(id).onchange = showLayers;
canvas.onkeydown = e => {
  const move = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
  if (e.key === " ") $("play").click(); else if (move) { free(); setTime(t + move * (e.shiftKey ? 10 : 1)); } else return;
  e.preventDefault();
};
for (const kind of ["pointerdown", "wheel"]) canvas.addEventListener(kind, settle, { passive: true });
const facts = { half: both(SLAB2.half, 1), south: both(SLAB2.southAmerica, 1), floorHalf: FLOOR.half };
for (const e of document.querySelectorAll("[data-fact]")) e.textContent = facts[e.dataset.fact];

size();
const first = Math.max(fromHash(), 0);
openChapter(first, true);
if (!first && !calm) {                                      // the opening waits a moment on Pangaea, then runs
  setTime(story[0].from); setClear(story[0].clear);
  wake = setTimeout(() => play(true), 1400);
}
let drew = false;
function frame(now) {
  requestAnimationFrame(frame);
  const gap = now - last, dt = Math.min(gap / 1000, 0.1); last = now;
  if (drew && gap < 250) {                                  // two frames in a row were drawn, so the gap is the real frame time; longer gaps mean a hidden window
    slow = slow * 0.92 + gap * 0.08;
    if (slow > 28 && cap > 1) { cap = Math.max(1, Math.min(cap, devicePixelRatio || 1) - 0.25); slow = 16; size(); }
  }
  if (flight) {
    flight.k = Math.min(1, flight.k + dt / 1.6);
    const k = flight.k * flight.k * (3 - 2 * flight.k), r = flight.a.length() * (1 - k) + flight.b.length() * k;
    const q = new T.Quaternion().setFromUnitVectors(flight.a.clone().normalize(), flight.b.clone().normalize());
    camera.position.copy(flight.a).normalize().applyQuaternion(new T.Quaternion().slerp(q, k)).multiplyScalar(r);
    setClear(flight.c * (1 - k) + flight.d * k);
    if (flight.k >= 1) { const f = flight; flight = null; f.then(); }
  }
  if (playing) { setTime(Math.max(stopAt, t - dt * pace)); if (fade) setClear(story[chapter].clear + (fade[2] - story[chapter].clear) * clamp((fade[0] - t) / (fade[0] - fade[1]), 0, 1)); if (t <= stopAt) play(false); }
  controls.update();
  drew = dirty;
  if (!dirty) return;
  dirty = false;
  draw();
}
function draw() {
  pickLines(t);
  camera.updateMatrixWorld(); u.uEye.value.copy(camera.position);
  if (u.uClear.value < 0.995) { renderer.setRenderTarget(picture); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(skin, camera); }
  renderer.setRenderTarget(null); renderer.setClearColor("#141011", 1); renderer.clear();
  if (u.uClear.value > 0.005) renderer.render(inside, camera);
  if (u.uClear.value < 0.995) renderer.render(sheet, camera);
  renderer.render(ink, camera);
  place(t);
}
$("wait").remove();
window.globe = { story, openChapter, setTime, setClear, look: (lon, lat, far) => { flight = null; camera.position.copy(eye(lon, lat, far)); poke(); }, play, draw, renderer, get t() { return t; }, get chapter() { return chapter; }, get state() { return { t, playing, stopAt, clear: u.uClear.value, flying: !!flight, only: u.uOnly.value, far: camera.position.length() }; } };
requestAnimationFrame(frame);
