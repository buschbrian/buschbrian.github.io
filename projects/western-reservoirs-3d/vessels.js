import * as THREE from "three";

// Reservoirs as glass cylinders of water. Every cylinder has the same proportions and the same
// scale, so its volume stands for the capacity and the water in it for the water stored.
// The 30-day explorer draws its Day 1 with this file too.
export const ASPECT = 3.2;              // height divided by radius
const RADIUS = 45 / 28255000 ** (1 / 3); // Lake Mead, the largest, is 45 km in radius on the map
export const radiusOf = acreFeet => RADIUS * Math.cbrt(acreFeet);

// Water color by share of capacity, from pale and shallow to dark and full.
const STOPS = [[.08, 0x9ad2cb], [.3, 0x69b4bf], [.5, 0x3f8fb2], [.7, 0x2768a0], [.92, 0x143a80]]
  .map(([at, hex]) => [at, [hex >> 16 & 255, hex >> 8 & 255, hex & 255].map(v => v / 255)]);
export function colorOf(share) {
  let k = 0;
  while (k < STOPS.length - 2 && share > STOPS[k + 1][0]) k++;
  const [a, from] = STOPS[k], [b, to] = STOPS[k + 1], t = Math.min(1, Math.max(0, (share - a) / (b - a)));
  return from.map((v, i) => v + (to[i] - v) * t);
}

// Neighbors in a cluster would stand inside each other. Push them apart, small ones first.
export function spread(list, gap = 1.06) {
  const at = list.map(v => ({ x: v.x, y: v.y, r: v.r * gap, m: v.r ** 3 }));
  for (let round = 0; round < 90; round++) {
    let moved = 0;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const a = at[i], b = at[j], dx = b.x - a.x, dy = b.y - a.y, need = a.r + b.r;
        if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue;
        const far = Math.hypot(dx, dy) || .01;
        if (far >= need) continue;
        const push = (need - far) * .55 / far, share = b.m / (a.m + b.m);
        a.x -= dx * push * share; a.y -= dy * push * share;
        b.x += dx * push * (1 - share); b.y += dy * push * (1 - share);
        moved = Math.max(moved, need - far);
      }
    }
    if (moved < .05) break;
  }
  return at.map(({ x, y }) => ({ x, y }));
}

// A cylinder stands on the higher ground under it, and its foot fills the gap on the low side.
export function seat(ground, x, y, r) {
  const around = [ground(x, y)];
  for (let k = 0; k < 36; k++) {
    const dx = Math.cos(k * Math.PI / 18) * r, dy = Math.sin(k * Math.PI / 18) * r;
    for (const f of [.3, .55, .8, 1]) around.push(ground(x + dx * f, y + dy * f));
  }
  around.sort((a, b) => a - b);
  return around[Math.floor(around.length * .97)];
}

const vertex = `
attribute vec4 aPlace; // center x, base y, center z, radius
attribute vec3 aFill;  // height, share of the height filled, emphasis
attribute vec3 aTint;
varying vec3 vWorld, vTint;
varying vec4 vPlace;
varying vec3 vFill;
void main() {
  vPlace = aPlace; vFill = aFill; vTint = aTint;
  vWorld = vec3(aPlace.x, aPlace.y, aPlace.z) + vec3(position.x * aPlace.w * 1.03, position.y * aFill.x * 1.02, position.z * aPlace.w * 1.03);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;

// Each pixel follows its line of sight through one cylinder: glass, air, the water surface, water
// and glass again. Water takes more light the longer the path through it, as real water does.
const fragment = `
uniform vec3 uSun, uSky, uInk;
uniform float uLinear;
varying vec3 vWorld, vTint;
varying vec4 vPlace;
varying vec3 vFill;
void over(inout vec4 c, vec3 color, float alpha) { alpha = clamp(alpha, 0., 1.); c = vec4(color * alpha, alpha) + c * (1. - alpha); }
void main() {
  float R = vPlace.w, H = vFill.x, W = H * clamp(vFill.y, 0., 1.);
  vec3 ro = cameraPosition - vPlace.xyz, rd = normalize(vWorld - cameraPosition);
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), disc = b * b - a * (dot(ro.xz, ro.xz) - R * R);
  float side = sqrt(max(0., 1. - disc / (a * R * R))); // 0 on the axis, 1 at the outline
  float px = max(fwidth(side), 1e-5);
  float root = sqrt(max(disc, 0.)), t0 = (-b - root) / a, t1 = (-b + root) / a;
  float y0 = ro.y + rd.y * t0, y1 = ro.y + rd.y * t1;
  float py = length(fwidth(vWorld)) * .8 + 1e-5;
  float cover = clamp((1. - side) / px + .5, 0., 1.);
  float down = min(rd.y, -1e-4);
  float enter = max(t0, (H - ro.y) / down), leave = min(t1, -ro.y / down);
  bool hit = disc > 0. && enter < leave;
  vec2 n0 = (ro.xz + rd.xz * t0) / R, n1 = (ro.xz + rd.xz * t1) / R;
  vec4 c = vec4(0.);
  // The chosen reservoir has a red rim.
  float picked = step(1.5, vFill.z), line = max(py * (1.3 + picked), H * .006);
  vec3 rim = mix(mix(uInk, uSky, .16), vec3(.70, .25, .12), picked);

  if (disc > 0.) {
    // The far wall and its rim.
    float far = step(0., y1) * step(y1, H);
    over(c, uInk, far * (.05 + .30 * smoothstep(.80, 1., side)));
    over(c, uSky, far * .16 * smoothstep(.2, .9, dot(n1, -uSun.xz)));
    over(c, rim, .68 * (1. - smoothstep(line * .5, line * 1.4, abs(y1 - H))));
  }
  if (hit && W > 0.) {
    float cut = (W - ro.y) / down;
    bool through = cut > enter && cut < leave;
    float from = max(enter, cut), path = max(0., leave - from);
    vec3 at = ro + rd * from;
    if (through) {
      // Light bends down as it enters the surface.
      vec3 bent = refract(rd, vec3(0., 1., 0.), .75);
      float a2 = dot(bent.xz, bent.xz), b2 = dot(at.xz, bent.xz);
      float wall = (-b2 + sqrt(max(0., b2 * b2 - a2 * (dot(at.xz, at.xz) - R * R)))) / max(a2, 1e-5);
      path = min(wall, W / max(-bent.y, 1e-4));
    }
    float deep = path / R;
    vec3 shallow = mix(vTint, vec3(.80, .91, .92), .42), full = vTint * vec3(.80, .84, .90);
    vec3 water = mix(shallow, full, 1. - exp(-deep * .95));
    // The sun side is brighter, and light gathers low on the far side.
    float lit = dot(n0, uSun.xz);
    water *= .96 + .13 * lit;
    water += vec3(.10, .13, .13) * smoothstep(.35, 1., -lit) * (1. - smoothstep(0., .9 * W + .001, ro.y + rd.y * t0));
    float solid = through || from < leave ? (1. - exp(-deep * 5.5)) * .97 : 0.;
    if (from < leave) over(c, water, solid);
    if (through) {
      float slant = 1. - max(-rd.y, 0.), mirror = .10 + .75 * pow(slant, 4.), out_ = length(at.xz) / R;
      over(c, mix(uSky, vTint, .22), mirror);
      over(c, vec3(1.), .40 * smoothstep(.90, .985, out_));
    }
    // Where the water meets the near wall.
    over(c, vec3(1.), .55 * (1. - smoothstep(line * .4, line * 1.2, abs(y0 - W))) * step(y0, H));
  }
  if (disc > 0.) {
    float near = step(-.001, y0) * step(y0, H);
    float edge = smoothstep(.86, 1., side);
    over(c, uInk, near * (.035 + .50 * edge * edge));
    // Two tall windows reflected in the glass.
    vec2 half_ = normalize(uSun.xz - normalize(rd.xz));
    float glint = dot(n0, half_), cross_ = n0.x * half_.y - n0.y * half_.x;
    float ends = smoothstep(.02, .10, y0 / H) * (1. - smoothstep(.90, .97, y0 / H));
    float strip = smoothstep(.17, .11, abs(cross_ + .30)) + .55 * smoothstep(.05, .02, abs(cross_ + .53));
    over(c, vec3(1.), near * ends * strip * .42 * step(0., glint));
    // The thick base and the near rim.
    over(c, mix(uInk, vTint, .4), near * .35 * (1. - smoothstep(0., H * .02 + py, y0)));
    over(c, rim, .75 * (1. - smoothstep(line * .5, line * 1.4, abs(y0 - H))));
    // Quarter marks on the glass, once the cylinder is large enough to read them.
    float quarter = abs(fract(y0 / H * 4. + .5) - .5) / 4. * H;
    float mark = (1. - smoothstep(py * .5, py * 1.5, quarter)) * smoothstep(60., 110., H / py) * step(H * .1, y0) * step(y0, H * .9);
    float across = n0.x * rd.z - n0.y * rd.x;
    over(c, uInk, near * mark * .55 * (1. - smoothstep(.20, .23, abs(across + .16))));
  }
  c *= cover * min(1., vFill.z);
  if (c.a < .004) discard;
  if (uLinear > .5) c.rgb = pow(max(c.rgb / c.a, 0.), vec3(2.2)) * c.a;
  gl_FragColor = c;
}`;

const footVertex = `
attribute vec4 aPlace;
attribute vec3 aFill;
varying vec3 vN;
varying float vDown, vShow;
void main() {
  vN = normal; vDown = position.y; vShow = min(1., aFill.z);
  vec3 p = vec3(aPlace.x + position.x * aPlace.w * 1.03, aPlace.y + (position.y > .5 ? 0. : -aPlace.w * .5 - .6), aPlace.z + position.z * aPlace.w * 1.03);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const footFragment = `
uniform vec3 uSun, uFoot;
uniform float uLinear;
varying vec3 vN;
varying float vDown, vShow;
void main() {
  if (vShow < .5) discard;
  vec3 c = uFoot * (.78 + .26 * dot(normalize(vN), uSun));
  gl_FragColor = vec4(uLinear > .5 ? pow(c, vec3(2.2)) : c, 1.);
}`;

const shadowVertex = `
attribute vec4 aPlace;
attribute vec3 aFill;
attribute vec3 aTint;
uniform vec4 uArea; // x and z of the northwest corner, then the size
uniform vec3 uSun;
varying vec2 vAt;
varying vec3 vTint, vShape;
void main() {
  float R = aPlace.w, reach = aFill.x * length(uSun.xz) / uSun.y;
  vec2 along = -normalize(uSun.xz), across = vec2(-along.y, along.x);
  vAt = vec2(position.x * 1.5 * R, mix(-1.6 * R, reach + 1.6 * R, position.y + .5));
  vTint = aTint; vShape = vec3(R, reach, aFill.y) ;
  if (aFill.z < .5) vShape.x = 0.;
  vec2 xz = aPlace.xz + across * vAt.x + along * vAt.y;
  vec2 uv = (xz - uArea.xy) / uArea.zw;
  gl_Position = vec4(uv.x * 2. - 1., uv.y * 2. - 1., 0., 1.);
}`;
// The shadow of a glass of water: a faint one for the glass, a colored one for the water, and a
// brighter line down the middle where the cylinder works as a lens.
const shadowFragment = `
varying vec2 vAt;
varying vec3 vTint, vShape;
void main() {
  float R = vShape.x, reach = vShape.y;
  if (R <= 0.) discard;
  float w = abs(vAt.x) / R, soft = .05 + .16 * clamp(vAt.y / max(reach, .001), 0., 1.);
  float round_ = sqrt(max(0., 1. - min(w, 1.) * min(w, 1.))) * R;
  float inside = 1. - smoothstep(1. - soft, 1. + soft, w);
  float glass = inside * smoothstep(-round_ - soft * R, -round_ + soft * R, vAt.y) * (1. - smoothstep(reach + round_ - soft * R * 1.5, reach + round_ + soft * R * 1.5, vAt.y));
  float wet = glass * (1. - smoothstep(reach * vShape.z + round_ - soft * R, reach * vShape.z + round_ + soft * R, vAt.y)) * step(.001, vShape.z);
  vec3 light = vec3(1.) - glass * (.09 + .15 * smoothstep(.72, .98, w));
  light *= mix(vec3(1.), mix(vTint * .62 + .30, vec3(.95, 1., 1.), .75 * exp(-w * w * 14.)), wet * .80);
  float contact = 1. - smoothstep(.85, 1.45, length(vec2(vAt.x, vAt.y)) / R);
  light *= 1. - .34 * contact;
  gl_FragColor = vec4(light, 1.);
}`;

export function vessels(count, { sun, sky = [1, .995, .975], ink = [.09, .22, .28], foot = [.80, .775, .72], linear = false, area }) {
  const place = new Float32Array(count * 4), fill = new Float32Array(count * 3), tint = new Float32Array(count * 3);
  const uniforms = { uSun: { value: new THREE.Vector3(...sun).normalize() }, uSky: { value: new THREE.Vector3(...sky) },
    uInk: { value: new THREE.Vector3(...ink) }, uFoot: { value: new THREE.Vector3(...foot) }, uLinear: { value: linear ? 1 : 0 }, uArea: { value: new THREE.Vector4(...(area || [0, 0, 1, 1])) } };
  const attributes = { aPlace: new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4),
    aFill: new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3), aTint: new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3) };
  function mesh(shape, material) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = shape.index;
    geometry.setAttribute("position", shape.attributes.position);
    if (shape.attributes.normal) geometry.setAttribute("normal", shape.attributes.normal);
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    geometry.instanceCount = count;
    const out = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, ...material }));
    out.frustumCulled = false;
    return out;
  }
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, .5, 0);
  const glass = mesh(cylinder, { vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  glass.renderOrder = 5;
  const feet = mesh(new THREE.CylinderGeometry(1, 1.05, 1, 40).translate(0, .5, 0), { vertexShader: footVertex, fragmentShader: footFragment });
  const shade = mesh(new THREE.PlaneGeometry(2, 1), { vertexShader: shadowVertex, fragmentShader: shadowFragment, depthTest: false, depthWrite: false,
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, side: THREE.DoubleSide });
  const shadowScene = new THREE.Scene(), flat = new THREE.OrthographicCamera();
  shadowScene.add(shade);
  let shadow, stale = true;

  // Glass has to be drawn from back to front.
  const order = Uint16Array.from({ length: count }, (_, i) => i), far = new Float32Array(count), last = new THREE.Vector3(1e9, 0, 0);
  const group = new THREE.Group();
  group.add(feet, glass);
  return {
    group, count,
    set(i, { x, y, z, r, share, show = 1, color }) {
      place.set([x, y, z, r], i * 4);
      fill.set([r * ASPECT, share == null ? 0 : Math.min(1, share), show], i * 3);
      tint.set(color || colorOf(share ?? 0), i * 3);
      last.x = 1e9;
      stale = true;
    },
    top: i => [place[i * 4], place[i * 4 + 1] + fill[i * 3], place[i * 4 + 2]],
    radius: i => place[i * 4 + 3],
    shown: i => fill[i * 3 + 2] > .5 && place[i * 4 + 3] > .01,
    sort(camera) {
      if (camera.position.distanceToSquared(last) < 1e-6) return;
      last.copy(camera.position);
      for (let i = 0; i < count; i++) far[i] = Math.hypot(place[i * 4] - last.x, place[i * 4 + 1] - last.y, place[i * 4 + 2] - last.z) - place[i * 4 + 3];
      order.sort((a, b) => far[b] - far[a]);
      for (let k = 0; k < count; k++) {
        const i = order[k];
        for (let j = 0; j < 4; j++) attributes.aPlace.array[k * 4 + j] = place[i * 4 + j];
        for (let j = 0; j < 3; j++) {
          attributes.aFill.array[k * 3 + j] = fill[i * 3 + j];
          attributes.aTint.array[k * 3 + j] = tint[i * 3 + j];
        }
      }
      for (const attribute of Object.values(attributes)) attribute.needsUpdate = true;
    },
    // The shadows of all cylinders, seen from above, as one picture for the ground to read.
    shadows(renderer, width = 2048) {
      if (!shadow) shadow = new THREE.WebGLRenderTarget(width, Math.round(width * uniforms.uArea.value.w / uniforms.uArea.value.z), { depthBuffer: false });
      if (stale) {
        const before = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
        renderer.setRenderTarget(shadow);
        renderer.setClearColor(0xffffff, 1);
        renderer.clear();
        renderer.render(shadowScene, flat);
        renderer.setRenderTarget(before);
        renderer.setClearColor(color, alpha);
        stale = false;
      }
      return shadow.texture;
    },
    // The nearest cylinder on a line of sight.
    pick({ origin: o, direction: d }) {
      let best = -1, near = Infinity;
      for (let i = 0; i < count; i++) {
        if (fill[i * 3 + 2] < .5) continue;
        const r = Math.max(place[i * 4 + 3], .1), h = fill[i * 3], x = o.x - place[i * 4], y = o.y - place[i * 4 + 1], z = o.z - place[i * 4 + 2];
        const a = d.x * d.x + d.z * d.z, b = x * d.x + z * d.z, q = b * b - a * (x * x + z * z - r * r);
        if (q < 0) continue;
        const s = Math.sqrt(q);
        let t0 = (-b - s) / a, t1 = (-b + s) / a;
        const u = (0 - y) / d.y, v = (h - y) / d.y;
        t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
        if (t0 < t1 && t1 > 0 && t0 < near) { near = t0; best = i; }
      }
      return best < 0 ? null : { i: best, distance: near };
    }
  };
}
