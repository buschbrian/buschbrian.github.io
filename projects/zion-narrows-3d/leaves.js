// Trees and shrubs. Each tuft of leaves stands where a laser pulse met a plant. The leaf shapes, colors and trunks are drawn.
import * as THREE from "three";
import { Reader, bytes, json, part } from "./data.js";
import { NOISE, SHADE, LIGHT, BOUNCE, HAZE, OCT } from "./shaders.js";
const { min, max, sin, cos, PI, hypot, floor } = Math;

// Sixteen small pictures of leaf tufts, drawn once. Red: shade in the tuft. Alpha: the outline.
function tufts() {
  const n = 128, c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = c.height = n * 4;
  let s = 7;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 16; i++) {
    x.save();
    x.beginPath();
    x.rect((i % 4) * n, floor(i / 4) * n, n, n);
    x.clip();
    x.translate((i % 4 + 0.5) * n, (floor(i / 4) + 0.5) * n);
    for (let j = 0; j < 46; j++) {
      const a = r() * 2 * PI, d = Math.sqrt(r()) * n * 0.37, l = n * (0.055 + 0.05 * r()), v = floor(105 + 90 * j / 46 + 60 * r());
      x.save();
      x.translate(cos(a) * d, sin(a) * d);
      x.rotate(a + (r() - 0.5) * 2.2);
      x.fillStyle = `rgb(${v},${floor(255 * r())},0)`;
      x.beginPath();
      x.moveTo(-l, 0);
      x.quadraticCurveTo(-l * 0.1, -l * 0.62, l, 0);
      x.quadraticCurveTo(-l * 0.1, l * 0.62, -l, 0);
      x.fill();
      x.restore();
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const PLACE = /* glsl */`
in vec4 aL; in float aAt; uniform float uSize, uHigh, uBare, uGold; uniform vec3 uLo; uniform float uStep;
vec3 place(out float h, out float own, out float leafy) {
  vec3 q = position * 65535. / uStep + uLo; h = hash2(q.xy * 3.1 + q.z); own = hash2(floor(q.xy / 7.) + 3.);
  leafy = aAt < 0. ? step(own, .25) : step(own, .86);            // drops its leaves in the fall, or stays green
  return vec3(q.x, q.z, -q.y); }
`;
const VERTEX = /* glsl */`
precision highp float;
${NOISE}${SHADE}${BOUNCE}${OCT}
uniform sampler2D uRiverLight; uniform float uCount; uniform vec3 uEye; uniform vec4 uScan;
${PLACE}
out vec3 vColor; out vec2 vCell; out float vTurn, vDist;
float tap(highp sampler2D m, mat4 M, vec3 p, float b) { vec3 q = (M * vec4(p, 1.)).xyz * .5 + .5; if (max(abs(q.x - .5), abs(q.y - .5)) > .49) return -1.; vec2 t = 1.5 / vec2(textureSize(m, 0)); float s = 0.; for (int i = 0; i < 4; i++) s += step(q.z - b, textureLod(m, q.xy + vec2(i % 2, i / 2) * t * 2. - t, 0.).r); return s / 4.; }
void main() {
  float h, own, leafy; vec3 p = place(h, own, leafy); vec3 N = oct(aL.xy);
  p.xz += (gn(p.xz * .3 + uTime * .5) - .5) * .10 * (1. - aL.w);
  vDist = distance(p, uEye); vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
  float size = uSize * (.75 + .6 * h); gl_PointSize = min(size * projectionMatrix[1][1] * uHigh * .5 / max(.1, -mv.z), 700.);
  if (vDist < 1.1 || hash2(p.xz * 1.7) < uBare * leafy * .93 || distance(p, uScan.xyz) < uScan.w) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float lit = uSunCol.r < .001 ? 0. : tap(uShade0, uShadeM0, p + uSun * .5, .0004); if (lit < 0.) lit = tap(uShade1, uShadeM1, p + uSun * 1.5, .0004); lit = abs(lit);
  vec3 green = mix(vec3(.098, .132, .046), vec3(.168, .208, .066), h) * mix(.8, 1.2, own); if (leafy < .5) green = mix(vec3(.060, .085, .042), vec3(.105, .120, .062), h);
  vec3 gold = mix(vec3(.55, .33, .045), vec3(.50, .19, .04), step(.8, own)) * mix(.8, 1.15, h); green = mix(green, gold, uGold * leafy); green = mix(green, vec3(.16, .13, .11), uBare * leafy);
  float d = max(0., dot(N, uSun)), back = pow(max(0., dot(normalize(p - uEye), uSun)), 3.) * .7;
  vec3 light = uSunCol * lit * (.18 + .75 * d + back) * (1. - aL.w * .55) + uSkyCol * aL.z * (.55 + .45 * N.y) * (1.1 - aL.w * .7);
  if (aAt >= 0.) { float u = (aAt * .5 + .5) / uCount; vec4 l4 = textureLod(uRiverLight, vec2(.9, u), 0.);
    light += (uSunCol * tame(bounced(textureLod(uRiverLight, vec2(.1, u), 0.), textureLod(uRiverLight, vec2(.3, u), 0.), textureLod(uRiverLight, vec2(.5, u), 0.), textureLod(uRiverLight, vec2(.7, u), 0.))) + uSkyCol * uRockGlow * l4.y * l4.y) * (1. - aL.w * .5); }
  else light += (uSunCol * max(.1, uSun.y) * .06 + uSkyCol * .1) * vec3(1., .7, .5);
  vColor = green * light; float k = floor(h * 15.99); vCell = vec2(mod(k, 4.), floor(k / 4.)); vTurn = hash2(p.zx) * 6.28;
}`;
const FRAGMENT = /* glsl */`
precision highp float;
in vec3 vColor; in vec2 vCell; in float vTurn, vDist; out vec4 outColor; uniform sampler2D uTufts;
${HAZE}
void main() {
  vec2 c = gl_PointCoord - .5; float s = sin(vTurn), k = cos(vTurn); c = mat2(k, s, -s, k) * c; if (max(abs(c.x), abs(c.y)) > .5) discard;
  vec4 t = texture(uTufts, (vCell + c + .5) / 4.); if (t.a < .35) discard;
  outColor = vec4(haze(vColor * (.55 + .75 * t.r), vDist), 1.);
}`;
const SHADE_V = `precision highp float; ${NOISE} ${PLACE} void main() { float h, own, leafy; vec3 p = place(h, own, leafy); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); gl_PointSize = max(1., uSize * .8 * uHigh); if (hash2(p.xz * 1.7) < uBare * leafy * .93) gl_Position = vec4(2., 2., 2., 1.); }`;
const SHADE_F = "precision highp float; out vec4 c; void main() { vec2 p = gl_PointCoord - .5; if (dot(p, p) > .22) discard; c = vec4(1.); }";

export async function makeLeaves(world) {
  const info = await json("leaves.json"), { shared, river } = world, group = new THREE.Group(), parts = new Map(), art = tufts();
  const season = { uBare: { value: 0 }, uGold: { value: 0 }, uHigh: { value: 900 }, uTufts: { value: art } }, shadeHigh = { value: 14 };
  function build(data, m, step, size, local) {
    const r = new Reader(data), n = m.n, pos = r.u16(n, 3), a = r.u8(n, 5), l = new Uint8Array(n * 4), at = new Float32Array(n).fill(-1);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) l[4 * i + c] = a[5 * i + c];
    if (local) {
      let k = null;
      for (let i = 0; i < n; i++) { const x = pos[3 * i] / step + m.lo[0], z = -(pos[3 * i + 1] / step + m.lo[1]); k = river.nearest(x, z, i % 400 ? k : null).k; at[i] = k; }
    }
    const g = new THREE.BufferGeometry(), own = { uSize: { value: size }, uLo: { value: new THREE.Vector3(...m.lo) }, uStep: { value: step } };
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3, true));
    g.setAttribute("aL", new THREE.BufferAttribute(l, 4, true));
    g.setAttribute("aAt", new THREE.BufferAttribute(at, 1));
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < n; i += 7) box.expandByPoint(v.set(pos[3 * i] / step + m.lo[0], pos[3 * i + 2] / step + m.lo[2], -(pos[3 * i + 1] / step + m.lo[1])));
    g.boundingSphere = box.expandByScalar(3).getBoundingSphere(new THREE.Sphere());
    const make = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...shared, ...season, ...own, ...extra } });
    const p = new THREE.Points(g, make(VERTEX, FRAGMENT));
    p.bright = p.material;
    p.dark = make(SHADE_V, SHADE_F, { uHigh: shadeHigh });
    p.info = m;
    group.add(p);
    return p;
  }
  const out = { group, info, season, wide: null };
  out.shadeSize = (perMeter) => { shadeHigh.value = perMeter; };
  out.swap = (dark) => { for (const p of group.children) if (p.dark) p.material = dark ? p.dark : p.bright; };
  out.loadFar = async (onBytes) => {
    out.wide = build(await bytes("leaffar.bin.gz", onBytes), info.far, 20, 3, false);
    out.mid = build(await bytes("leafmid.bin.gz", onBytes), info.mid, 20, 2.6, false);   // the trees by the river, seen from above
  };
  let busy = 0;
  Object.defineProperty(out, "busy", { get: () => busy });
  out.stream = (k) => {
    const here = k * river.info.step / world.mesh.chunk;
    for (const p of Object.keys(info.near).map(Number).filter((p) => Math.abs(p + 0.5 - here) < 4.2).sort((a, b) => Math.abs(a + 0.5 - here) - Math.abs(b + 0.5 - here))) {
      if (parts.has(p) || busy >= 2) continue;
      parts.set(p, null);
      busy++;
      part(`leaf${String(p).padStart(2, "0")}.bin.gz`).then((d) => { parts.set(p, build(d, info.near[p], 64, 0.62, true)); world.shadeStale = true; }).catch(() => parts.delete(p)).finally(() => { busy--; out.stream(k); });
    }
    for (const [p, o] of parts) if (o && Math.abs(p + 0.5 - here) > 8) { group.remove(o); o.geometry.dispose(); o.bright.dispose(); o.dark.dispose(); parts.delete(p); }
  };

  // Trunks: a leaning, tapered stem with two or three limbs under each tall crown.
  const tr = new Reader(await bytes("trunks.bin.gz")).u16(info.trunks, 4), n = info.trunks, g = new THREE.CylinderGeometry(0.35, 1, 1, 7, 4, true);
  g.translate(0, 0.5, 0);
  const wood = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: shared,
    vertexShader: `in float aAt; out vec3 vP, vN; out float vAt; void main() { vec4 p = instanceMatrix * vec4(position, 1.); vP = p.xyz; vN = normalize(mat3(instanceMatrix) * vec3(normal.x, 0., normal.z)); vAt = aAt; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `precision highp float; in vec3 vP, vN; in float vAt; out vec4 outColor; uniform sampler2D uRiverLight; uniform float uCount; ${NOISE}${LIGHT}${BOUNCE}${HAZE}
      void main() { if (distance(vP, uScan.xyz) < uScan.w) discard; vec3 N = normalize(vN); float u = (vAt * .5 + .5) / uCount, b = gn3(vec3(vP.x * 9., vP.y * 1.6, vP.z * 9.)); vec4 l = texture(uRiverLight, vec2(.9, u)); vec3 c = mix(vec3(.085, .070, .060), vec3(.215, .185, .155), b);
        vec3 light = uSunCol * max(0., dot(N, uSun)) * sunlit(vP, N) + uSkyCol * l.x * l.x * .55 + uSunCol * tame(bounced(texture(uRiverLight, vec2(.1, u)), texture(uRiverLight, vec2(.3, u)), texture(uRiverLight, vec2(.5, u)), texture(uRiverLight, vec2(.7, u)))) + uSkyCol * uRockGlow * l.y * l.y; outColor = vec4(haze(c * light, distance(vP, uEye)), 1.); }` }), n * 4);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new Float32Array(n * 4);
  let s = 3, c = 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < n; i++) {
    const x = (tr[4 * i] - 1024) / 16, z = -(tr[4 * i + 1] - 1024) / 16, y = tr[4 * i + 2] / 32, h = tr[4 * i + 3] / 32, k = river.nearest(x, z).k, lean = new THREE.Vector3((rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3).normalize(), foot = new THREE.Vector3(x, y - 0.3, z), w = 0.05 + h * 0.013;
    M.compose(foot, q.setFromUnitVectors(up, lean), new THREE.Vector3(w, h * 0.72, w));
    at[c] = k;
    wood.setMatrixAt(c++, M);
    for (let j = 0; j < 3; j++) {
      const t = 0.28 + 0.14 * j, a = rnd() * 6.28, dir = new THREE.Vector3(cos(a) * 0.75, 1, sin(a) * 0.75).normalize();
      M.compose(foot.clone().addScaledVector(lean, h * 0.72 * t), q.setFromUnitVectors(up, dir), new THREE.Vector3(w * 0.42, h * 0.40, w * 0.42));
      at[c] = k;
      wood.setMatrixAt(c++, M);
    }
  }
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 1));
  wood.frustumCulled = false;
  out.wood = wood;
  return out;
}

// Fall color and bare branches by the day of the year, as cottonwoods and box elders behave on the canyon floor.
export function seasonOf(day) {
  const s = (a, b, v) => { const t = min(1, max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  return { gold: s(284, 305, day), bare: max(s(312, 334, day), 1 - s(88, 118, day)) };
}
