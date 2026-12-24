// The canyon's rock and ground. The shape is lidar. The beds, stains, cracks and grain are drawn in, after photographs of the Narrows.
import * as THREE from "three";
import { NOISE, LIGHT, BOUNCE, HAZE, OCT } from "./shaders.js";

const VERTEX = /* glsl */`
in vec4 aN, aS, aW0, aW1, aW2, aW3;
out vec3 vP, vN, vBent, vGlow; out vec2 vSky;
${OCT}${BOUNCE}
void main() {
  vec4 p = modelMatrix * vec4(position, 1.);
  vP = p.xyz; vN = oct(aN.xy); vBent = oct(aN.zw); vSky = vec2(aS.x * aS.x, aS.y * aS.y); vGlow = bounced(aW0, aW1, aW2, aW3);
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const FRAGMENT = /* glsl */`
precision highp float; precision highp sampler2DArray;
in vec3 vP, vN, vBent, vGlow; in vec2 vSky; out vec4 outColor;
uniform sampler2D uPhoto, uLevel; uniform sampler2DArray uScans; uniform vec4 uPhotoBox; uniform float uFar, uMirror;
${NOISE}${LIGHT}${HAZE}
vec4 scan(float layer, vec3 p, vec3 w, float size, float level) {
  vec4 o = vec4(0.); float s = 1. / size, l = max(0., level + log2(s));
  if (w.x > 0.) { vec3 t = textureLod(uScans, vec3(p.zy * s, layer), l).rgb; o += w.x * vec4(0., t.y * 2. - 1., t.x * 2. - 1., t.z * t.z * 2.4); }
  if (w.z > 0.) { vec3 t = textureLod(uScans, vec3(p.xy * s + .37, layer), l).rgb; o += w.z * vec4(t.x * 2. - 1., t.y * 2. - 1., 0., t.z * t.z * 2.4); }
  if (w.y > 0.) { vec3 t = textureLod(uScans, vec3(p.xz * s + .71, layer), l).rgb; o += w.y * vec4(t.x * 2. - 1., 0., t.y * 2. - 1., t.z * t.z * 2.4); }
  return o;
}
// Wind-laid beds: sets several meters thick, each with fine layers that sweep down and flatten at the base.
vec2 sweep(vec3 p, float thick, float seed, float px) {
  float k = p.y / thick + (gn(p.xz * .011 + seed) - .5) * 1.4, i = floor(k), f = k - i, a = -.8 + (hash1(i + seed) - .5) * 1.7;
  float q = dot(p.xz, vec2(cos(a), sin(a))) + thick * 1.9 * log(f + .09), wide = px * (1. + 2.6 / (f + .06));
  float l = (gn(vec2(q * .5, i * 3. + seed)) - .5) * smoothstep(1.4, .4, wide) + (gn(vec2(q * 1.7, i * 5.)) - .5) * .9 * smoothstep(.5, .14, wide) + (gn(vec2(q * 5.3, i * 7.)) - .5) * .6 * smoothstep(.16, .05, wide);
  float e = .03 + px * 1.6 / thick;
  return vec2(l * smoothstep(0., e, min(f, 1. - f)), smoothstep(e, 0., min(f, (1. - f) * 1.6)) * smoothstep(.35, .7, gn(p.xz * .05 + floor(k + .5) * 9.)));  // no jump from one bed to the next
}
// The drawn relief, in meters: fine layers, a groove between beds, the step where a slab came away, and scallops cut by floods.
float slabAt(vec3 p) { return gn3(p * vec3(.045, .030, .045) + 21.) * .65 + gn3(p * vec3(.17, .10, .17) + 5.) * .35; }
float relief(vec3 p, float foot, float px) {
  vec2 b = sweep(p, 13., 4., px); float s = slabAt(p), step = smoothstep(.575 - px * .02, .583 + px * .04, s), scallop = gn3(vec3(p.x * .5, p.y * .9, p.z * .5) + 70.) + .4 * gn3(vec3(p.x * 1.4, p.y * 2.3, p.z * 1.4) + 30.);
  return (b.x * .045 - b.y * .10 - step * .16) * (1. - foot) + scallop * .22 * foot;
}
void main() {
  float dist = distance(uEye, vP);
  #ifdef FLAT
  if (vP.y < uMirror) discard;
  #endif
  #ifdef SWEEP
  float sweepD = distance(uScan.xyz, vP) - uScan.w;
  if (sweepD < 0.) discard;
  #endif
  vec3 N = normalize(vN), dx = dFdx(vP), dy = dFdy(vP);
  float px = max(length(dx), length(dy)) * .7, level = log2(1024. * sqrt(length(dx) * length(dy)) + 1e-9);
  vec2 lv = texture(uLevel, (vec2(vP.x, -vP.z) - vec2(-200., -300.)) / vec2(2000., 3500.)).rg * vec2(63.75, 255.);
  float above = vP.y - lv.x, off = lv.y, near = 1. - uFar;
  float steep = 1. - smoothstep(.50, .74, N.y + .10 * (gn(vP.xz * .7) - .5));
  vec3 w = pow(abs(N), vec3(10.)); w /= w.x + w.y + w.z; w = max(w - .1, 0.); w /= w.x + w.y + w.z;

  // Rock. It goes from red-brown low in the canyon to cream on the high domes.
  float big = gn3(vP * vec3(.022, .016, .022) + 3.), mid = gn3(vP * vec3(.085, .055, .085) + 11.), fine = gn3(vP * vec3(.6, .35, .6));
  float up = smoothstep(95., 290., above + (big - .5) * 170.);
  vec3 warm = mix(vec3(.420, .262, .180), vec3(.330, .212, .158), smoothstep(.35, .7, mid));
  vec3 gray = mix(vec3(.255, .192, .168), vec3(.300, .232, .205), fine);
  vec3 c = mix(warm, gray, smoothstep(.40, .62, big * .7 + mid * .3) * .8 * (1. - up));
  c = mix(c, mix(vec3(.600, .500, .392), vec3(.555, .425, .315), smoothstep(.4, .75, mid)), up);
  vec2 bed = sweep(vP, 13., 4., px);
  c *= 1. + bed.x * .24; float cave = 1. - bed.y * .30;
  // Where a slab has come away the rock is fresh and bright, with a step at its edge.
  float slab = slabAt(vP), fresh = smoothstep(.575, .583 + px * .012, slab) * steep;
  c = mix(c, mix(vec3(.500, .305, .200), vec3(.60, .44, .33), up), fresh * .55); cave *= 1. - .34 * smoothstep(.022, 0., abs(slab - .579)) * steep * smoothstep(.40, .10, px);
  // Desert varnish and water stains: broad curtains, and narrow streaks in them.
  float curtain = gn(vP.xz * .06 + 31.) * .6 + gn(vP.xz * .23 + 7.) * .4, start = gn(vP.xz * .10 + 50.) * 60. + gn(vP.xz * .8) * 9., hang = fract((vP.y + start) / 74.);
  float streak = gn3(vec3(vP.x * 1.15, vP.y * .035, vP.z * 1.15)) * .55 + gn3(vec3(vP.x * 3.9, vP.y * .06, vP.z * 3.9) + 5.) * .45 * smoothstep(.5, .1, px) + .225 * smoothstep(.1, .5, px);
  float stain = smoothstep(.36, .60, curtain * .62 + streak * .38 + (hang - .5) * .16 + (1. - smoothstep(6., 40., above)) * .05) * steep * (1. - fresh * .75) * (1. - up * .55);
  c = mix(c, mix(vec3(.098, .076, .072), vec3(.150, .112, .100), streak), stain * .80);
  float pale = smoothstep(.60, .80, gn3(vec3(vP.x * .9 + 40., vP.y * .022, vP.z * .9)) * .7 + streak * .3) * steep * (1. - stain); c = mix(c, vec3(.50, .415, .35), pale * .30);
  // Floods scour and polish the foot of the wall, and leave silt on it.
  float river = smoothstep(75., 45., off) * near, foot = (1. - smoothstep(1.4, 4.6, above + (gn(vP.xz * .22) - .5) * 2.6)) * river;
  c = mix(c, mix(vec3(.185, .150, .138), vec3(.255, .205, .182), fine), foot * .70 * steep);

  // Ground: sand and river stones by the water, soil and slickrock above. The aerial photograph colors what it can see.
  vec2 uv = (vec2(vP.x, -vP.z) - uPhotoBox.xy) / uPhotoBox.zw; vec4 ph = texture(uPhoto, uv);
  float seen = ph.a * smoothstep(0., .01, min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y))) * mix(1., smoothstep(.12, .42, vSky.x), .8 * smoothstep(120., 40., off) * near), flatGround = 1. - steep;
  float bar = river * (1. - smoothstep(.7, 2.4, above + (gn(vP.xz * .3) - .5)));
  vec3 g = mix(mix(vec3(.340, .262, .195), vec3(.400, .315, .240), fine), mix(vec3(.250, .215, .190), vec3(.330, .282, .240), gn(vP.xz * 1.7)), bar);
  g = mix(g, mix(c, vec3(.36, .27, .20), .5), smoothstep(4., 30., above) * (1. - seen));
  g = mix(g, ph.rgb, seen * mix(.92, .35, near * smoothstep(160., 30., dist)));
  float take = mix(flatGround, max(flatGround, smoothstep(.22, .55, N.y) * .92), seen);
  vec3 col = mix(c, g, take);

  // Scans of real rock: a broad one, then finer ones as you come close. They add grain and small relief.
  vec3 bump = vec3(0.); float grain = 1.;
  #ifndef FLAT
  {
    vec4 a = scan(0., vP, w, 19., level); float k = steep * smoothstep(900., 250., dist);
    grain *= mix(1., a.w, .55 * k); bump += a.xyz * .70 * k;
    k = smoothstep(150., 40., dist);
    if (k > 0.) { a = scan(steep > .5 ? 1. : 3., vP + 3., w, steep > .5 ? 5.3 : 2.6, level); grain *= mix(1., a.w, .50 * k); bump += a.xyz * .75 * k; }
    k = smoothstep(34., 7., dist);
    if (k > 0.) { a = scan(2., vP + 7., w, 1.35, level); grain *= mix(1., a.w, .50 * k); bump += a.xyz * .50 * k; }
    grain = mix(1., grain, 1. - foot * .35 * steep); bump *= 1. - foot * .30 * steep;
    k = steep * smoothstep(.30, .08, px) * smoothstep(.10, .35, abs(dot(N, uEye - vP)) / dist);
    // The slope of the drawn relief, from how it changes between neighboring pixels.
    float h = k > .01 ? relief(vP, foot, px * 2.6) : 0.; vec3 r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1);
    vec3 lean = (dFdx(h) * r1 + dFdy(h) * r2) * sign(det) / max(abs(det), 1e-9); bump -= lean * min(1., .9 / max(length(lean), 1e-4)) * k;
  }
  #endif
  col *= grain;
  float wet = river * (1. - smoothstep(.06, .30 + .25 * gn(vP.xz * 1.3), above)); col *= mix(1., .46, wet);
  vec3 n = normalize(N + bump);

  // Light: the sun, the open sky, and what comes off the other walls.
  float open = vSky.x, sun = dot(n, uSun) > 0. ? sunlit(vP, N) * smoothstep(-.05, .12, dot(N, uSun)) : 0.;
  float turn = (.5 + .5 * dot(n, vBent)) / (.5 + .5 * dot(N, vBent)), soft = mix(1., .55 + .45 * grain, .6);
  vec3 glow = tame(vGlow);
  vec3 light = uSunCol * max(0., dot(n, uSun)) * sun + (uSkyCol * open * turn * turn + uSkyCol * uRockGlow * vSky.y + uSunCol * glow * mix(1., turn, .6)) * cave * soft;
  vec3 outc = col * light;
  // Varnish and wet rock shine a little.
  vec3 V = normalize(uEye - vP), R = reflect(-V, n); float edge = pow(1. - max(0., dot(n, V)), 5.), shine = max(stain * .55 * (1. - fresh), max(wet, foot * steep * .5));
  outc += (uSkyCol * open * smoothstep(-.1, .8, R.y) * 1.8 + uSunCol * glow) * shine * (.035 + .55 * edge);
  outc += uSunCol * sun * shine * pow(max(0., dot(R, uSun)), 24.) * .25;
  outColor = vec4(haze(outc, dist), 1.);
  #ifndef FLAT
  // The back of the surface shows only through an opening the lidar left in a wall. It is drawn as rock in deep shade, lit by a little of the sky and never by the sun.
  if (!gl_FrontFacing) outColor.rgb = vec3(.033, .021, .016) * dot(uSkyCol, vec3(1.));
  #endif
  #ifdef SWEEP
  outColor.rgb += vec3(1., .55, .22) * exp(-sweepD * sweepD * .6) * .6;
  #endif
}`;

// Three kinds: plain, SWEEP while the laser view opens or closes, and FLAT for the reflection. The plain one drops no pixels, so the graphics chip can skip rock that is hidden behind other rock.
export function rockMaterial(uniforms, defines = {}) {
  return new THREE.ShaderMaterial({ defines, glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, side: THREE.DoubleSide });
}

// The packed surface parts become meshes. Positions stay whole numbers, and each mesh's matrix turns them into meters.
export function rockMesh(reader, m, material) {
  const pos = reader.u16(m.v, 3), dirs = new Uint8Array(m.v * 4), sky = new Uint8Array(m.v * 4), w = new Uint8Array(m.v * 16);
  reader.plain(m.v, 2, dirs, 4, 0);
  const light = reader.u8(m.v, 5);
  for (let i = 0; i < m.v; i++) { const o = i * 5; sky[4 * i] = light[o]; sky[4 * i + 1] = light[o + 1]; dirs[4 * i + 2] = light[o + 2]; dirs[4 * i + 3] = light[o + 3]; w[16 * i + 15] = light[o + 4]; }
  reader.u8(m.v, 15, w, 16, 0);
  const corners = reader.corners(m.t), g = new THREE.BufferGeometry(), all = new THREE.InterleavedBuffer(w, 16);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aN", new THREE.BufferAttribute(dirs, 4, true));
  g.setAttribute("aS", new THREE.BufferAttribute(sky, 4, true));
  for (let i = 0; i < 4; i++) g.setAttribute("aW" + i, new THREE.InterleavedBufferAttribute(all, 4, i * 4, true));
  g.setIndex(new THREE.BufferAttribute(m.v < 65536 ? Uint16Array.from(corners) : corners, 1));
  // Positions are whole steps of 1/grid meters, so that parts meet exactly.
  const [x, y, z] = m.lo, s = 1 / m.grid, size = m.hi.map((h, i) => (h - m.lo[i]) * m.grid);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(...size));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(g, material);
  mesh.isRock = true;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.set(s, 0, 0, x, 0, 0, s, z, 0, -s, 0, -y, 0, 0, 0, 1);
  mesh.matrixWorld.copy(mesh.matrix);
  mesh.box = g.boundingBox.clone().applyMatrix4(mesh.matrix);
  return mesh;
}
