// What stands around the real buildings today: neighbors as plain blocks with photographed roofs, and trees where the photograph shows them.
import * as THREE from "three";
import { patch } from "./shade.js";

// the lit building's glow on what stands near it
const GLOW = /* glsl */ `
  { vec2 q_ = (vW.xz - uPlan.xy) * 1000., p_ = vec2(q_.x * uPlan.z - q_.y * uPlan.w, q_.x * uPlan.w + q_.y * uPlan.z);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .70, .40) * .45 * uNight * exp(-length(p_ - clamp(p_, -uSize.xy, uSize.xy)) / 15.); }`;

const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

function roofOf(p, n) {
  // the long axis of a plan and how far a hipped roof's ridge runs along it; null when the plan is too big or too ragged for one
  let area = 0,
    best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += (p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]) / 2;
  }
  area = Math.abs(area);
  if (area > 420 || area < 40) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      l = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]);
    if (l < 2) continue;
    const c = (p[2 * j] - p[2 * i]) / l,
      s = (p[2 * j + 1] - p[2 * i + 1]) / l,
      r = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < n; k++) {
      const u = p[2 * k] * c + p[2 * k + 1] * s,
        v = -p[2 * k] * s + p[2 * k + 1] * c;
      r[0] = Math.min(r[0], u);
      r[1] = Math.max(r[1], u);
      r[2] = Math.min(r[2], v);
      r[3] = Math.max(r[3], v);
    }
    const w = r[1] - r[0],
      h = r[3] - r[2];
    if (!best || w * h < best.box) best = { box: w * h, c, s, r, w, h };
  }
  if (!best || area / best.box < 0.72) return null;
  let { c, s, r, w, h } = best;
  const u = (r[0] + r[1]) / 2,
    v = (r[2] + r[3]) / 2,
    x = u * c - v * s,
    y = u * s + v * c;
  if (h > w) [c, s, w, h] = [-s, c, h, w];
  return { x, y, c, s, half: (w - h) / 2, rise: Math.min(3.2, h * 0.24) };
}

function blocks(list, walls, q) {
  const P = [],
    C = [],
    I = [], // base of the block, height above it, a number of its own, 1 on roofs and 0.3 on stone walls
    r = rng(Math.round(q.pad * 10) + 1),
    tone = new THREE.Color();
  for (const b of [...list, ...walls]) {
    const [h10, b10, ...xy] = b,
      n = xy.length / 2,
      p = xy.map((v, i) => (i % 2 ? -v : v) / 10); // x east, z south
    let land = Infinity;
    for (let i = 0; i < n; i++) land = Math.min(land, q.ground(p[2 * i], p[2 * i + 1]));
    const stone = walls.includes(b),
      lo = stone ? q.foot.y + b10 / 10 : land + b10 / 10 - (b10 ? 0 : 1.5),
      hip = b10 ? null : roofOf(p, n),
      hi = (stone ? q.foot.y : land) + h10 / 10 - (hip ? hip.rise * 0.5 : 0),
      id = r(),
      k = r();
    // painted wood and pale brick on small ones; stone, concrete and glass on tall ones
    if (stone) tone.set("#c9ba9b");
    else if (h10 > 130) tone.setHSL(0.09, 0.05 + 0.05 * id, 0.44 + 0.2 * id);
    else if (k < 0.3) tone.setHSL(0.035 + 0.02 * id, 0.26, 0.4 + 0.1 * id);
    else tone.setHSL(0.09 + 0.03 * id, 0.1, 0.48 + 0.22 * id);
    const put = (x, y, z, roof) => {
      P.push(x, y, z);
      C.push(tone.r, tone.g, tone.b);
      I.push(land, h10 / 10, id, stone ? 0.3 : roof);
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        [ax, az, bx, bz] = [p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1]];
      for (const [x, y, z] of [
        [ax, lo, az],
        [bx, lo, bz],
        [bx, hi, bz],
        [ax, lo, az],
        [bx, hi, bz],
        [ax, hi, az],
      ])
        put(x, y, z, 0);
      if (!hip) continue;
      const top = (x, z) => {
          const t = THREE.MathUtils.clamp((x - hip.x) * hip.c + (z - hip.y) * hip.s, -hip.half, hip.half);
          return [hip.x + hip.c * t, hi + hip.rise, hip.y + hip.s * t];
        },
        a = top(ax, az),
        b = top(bx, bz);
      for (const v of [[ax, hi, az], [bx, hi, bz], b, [ax, hi, az], b, a]) put(...v, 1);
    }
    if (hip) continue;
    const ring = Array.from({ length: n }, (_, i) => new THREE.Vector2(p[2 * i], -p[2 * i + 1]));
    for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) for (const i of t) put(p[2 * i], hi, p[2 * i + 1], 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute("aBlock", new THREE.Float32BufferAttribute(I, 4));
  g.computeVertexNormals();
  const m = new THREE.Mesh(
    g,
    patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.6 }), "blocks", {
      ve: false,
      edit: (s) => {
        Object.assign(s.uniforms, q.near4);
        s.vertexShader = s.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec4 aBlock; varying vec4 vB; varying vec3 vP, vPN;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvB = aBlock; vP = position; vPN = normal;");
        s.fragmentShader = s.fragmentShader
          .replace(
            "void main() {",
            "varying vec4 vB; varying vec3 vP, vPN; uniform sampler2D uPh0, uPh1; uniform float uWin; float gGlass, gLit;\nvoid main() {",
          )
          .replace(
            "#include <color_fragment>",
            /* glsl */ `#include <color_fragment>
            gGlass = 0.; gLit = 0.;
            if (vB.w > .5) { vec2 a_ = vP.xz / 1.5 + 256.5; bool in_ = max(abs(vP.x), abs(vP.z)) < 380.; diffuseColor.rgb = in_ ? texture2D(uPh0, a_ / 513.).rgb : texture2D(uPh1, (vP.xz / 6. + 256.5) / 513.).rgb; }
            else {
              vec3 n_ = normalize(vPN); float u_ = dot(vP.xz, vec2(-n_.z, n_.x)), y_ = vP.y - vB.x, big = step(13., vB.y); vec2 cell = mix(vec2(3.4, 2.9), vec2(3.1, 3.7), big), w_ = mix(vec2(.30, .38), vec2(.66, .56), big);
              vec2 c_ = vec2(u_, y_ - .5) / cell, f_ = abs(fract(c_) - .5) * 2.; float px = length(fwidth(vec2(u_, vP.y))), k_ = smoothstep(cell.x * .7, cell.x * .2, px);
              vec2 e_ = smoothstep(w_ + px / cell, w_ - px / cell, f_); float id_ = hs(floor(c_) + vB.z * 91.), there = step(vB.w, .1) * step(mix(.45, .04, big), hs(floor(c_) * vec2(1., big > .5 ? 0. : 1.) + vB.z * 37.));
              gGlass = mix(w_.x * w_.y * .8, e_.x * e_.y, k_) * there * step(.4, y_) * step(y_, vB.y - .7);
              gLit = gGlass * mix(.3, step(.68, id_) * (.5 + id_ * .6), k_);
              diffuseColor.rgb *= .92 + .12 * fbm(vec2(u_, vP.y) * .3); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.115, .135, .150), gGlass * .8); diffuseColor.rgb *= mix(.72, 1., smoothstep(0., 2.5, y_));
              if (vB.w > .1) { vec2 s_ = vec2(u_, vP.y) / vec2(.95, .48); s_.x += .5 * mod(floor(s_.y), 2.); vec2 j_ = abs(fract(s_) - .5) * 2.; // laid stone
                diffuseColor.rgb *= mix(.94, (.84 + .22 * hs(floor(s_))) * (1. - .22 * max(smoothstep(.95, .99, j_.x), smoothstep(.90, .98, j_.y))), smoothstep(.5, .12, px)); } }`,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .18, gGlass);",
          )
          .replace("#include <aomap_fragment>", "totalEmissiveRadiance += vec3(1., .66, .34) * .5 * gLit * uWin * (1. - uUnder);" + GLOW);
      },
    }),
  );
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

// each triangle of a crown is a spray of small leaves up close and filled in farther off
const LEAF = /* glsl */ `
  float leafTone = 1.;
  if (vLeaf.z > 0.) {
    vec2 i_ = floor(vLeaf.xy), k_ = i_ + vLeaf.w, c_ = i_ + .5 + .5 * vec2(leafHash(k_) - .5, leafHash(k_ + 7.3) - .5), f_ = vLeaf.xy - c_; float a_ = leafHash(k_ + 3.1) * 6.283, px_ = length(fwidth(vLeaf.xy)), far_ = smoothstep(.7, 2.4, px_);
    f_ = vec2(f_.x * cos(a_) - f_.y * sin(a_), f_.x * sin(a_) + f_.y * cos(a_));
    float in_ = min(c_.y, (vLeaf.z - abs(c_.x) - c_.y * .59) * .86);
    if (length(f_ * vec2(1., 1.9)) > .56 * smoothstep(.1, .5, in_) + far_ * 2. || (far_ > 0. && min(vLeaf.y, (vLeaf.z - abs(vLeaf.x) - vLeaf.y * .59) * .86) < (1. - far_) * .3)) discard;
    leafTone = mix(.72 + .56 * leafHash(k_ + 5.7), 1., far_);
  }`,
  HASH = "varying vec4 vLeaf; float leafHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nvoid main() {";
export function leaves(s) {
  s.vertexShader = s.vertexShader
    .replace("void main() {", "attribute vec4 aLeaf; varying vec4 vLeaf;\nvoid main() {")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLeaf = aLeaf;");
  s.fragmentShader = s.fragmentShader
    .replace("void main() {", HASH)
    .replace("#include <color_fragment>", LEAF + "\n#include <color_fragment>\ndiffuseColor.rgb *= leafTone;")
    .replace("#include <aomap_fragment>", "#include <aomap_fragment>" + GLOW);
}
const shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
shade.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader
    .replace("void main() {", "attribute vec4 aLeaf; varying vec4 vLeaf;\nvoid main() {")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLeaf = aLeaf;");
  s.fragmentShader = s.fragmentShader.replace("void main() {", HASH + LEAF);
};

function crown(seed, sprays) {
  // a broadleaf crown one unit in radius on a short trunk: leaves on a few overlapping lobes, darker inside and below
  const r = rng(seed),
    p = [],
    n = [],
    c = [],
    f = [], // where a point lies on its spray, counted in leaves
    v = (x, y, z) => new THREE.Vector3(x, y, z),
    lobes = Array.from({ length: 8 }, (_, i) => {
      const a = i * 2.4,
        d = i ? 0.42 + r() * 0.16 : 0;
      return [Math.cos(a) * d, 1.05 + r() * 0.75 + (i ? 0 : 0.35), Math.sin(a) * d, 0.42 + r() * 0.16];
    });
  for (let k = 0; k < sprays; k++) {
    const [x, y, z, l] = lobes[k % 8],
      a = r() * 6.283,
      u = r() * 2 - 1,
      s = Math.sqrt(1 - u * u),
      d = v(s * Math.cos(a), u, s * Math.sin(a)),
      o = d
        .clone()
        .multiplyScalar(l * (0.75 + 0.25 * r()))
        .add(v(x, y, z)),
      t = v(r() - 0.5, r() - 0.5, r() - 0.5)
        .cross(d)
        .normalize(),
      b = t.clone().cross(d).normalize().addScaledVector(d, 0.5),
      w = Math.sqrt(300 / sprays) * (0.14 + r() * 0.07),
      W = w / 0.021,
      id = Math.floor(r() * 997),
      m = d
        .clone()
        .lerp(
          o
            .clone()
            .sub(v(0, 1.3, 0))
            .normalize(),
          0.6,
        )
        .normalize(),
      sh = 0.45 + 0.55 * THREE.MathUtils.smoothstep(o.y + Math.hypot(o.x, o.z) * 0.5, 0.7, 2),
      e = sh * (0.8 + r() * 0.4);
    for (const q of [o.clone().addScaledVector(t, w), o.clone().addScaledVector(t, -w), o.clone().addScaledVector(b, w * 1.7)]) {
      p.push(q.x, q.y, q.z);
      n.push(m.x, m.y, m.z);
      c.push(e, e, e);
    }
    f.push(W, 0, W, id, -W, 0, W, id, 0, 1.7 * W, W, id);
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 6.283,
      b = ((k + 1) / 6) * 6.283,
      w = 0.07;
    for (const [g, y] of [
      [a, 0],
      [b, 0],
      [b, 1.2],
      [a, 0],
      [b, 1.2],
      [a, 1.2],
    ]) {
      p.push(Math.cos(g) * w, y, Math.sin(g) * w);
      n.push(Math.cos(g), 0, Math.sin(g));
      c.push(0.5, 0.36, 0.26);
      f.push(0, 0, 0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute("aLeaf", new THREE.Float32BufferAttribute(f, 4));
  return g;
}

const crowns = {};
export function makeTown(near, data, q, leaf) {
  near.add(blocks(data.blocks, data.walls, q));
  const r = rng(77),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    T = new THREE.Vector3(),
    Z = new THREE.Vector3(),
    col = new THREE.Color(),
    hsl = {},
    { clamp } = THREE.MathUtils,
    lots = [[], [], [], []]; // two shapes, each in a full and a light version for trees farther off
  for (const t of data.trees) lots[(Math.hypot(t[0] / 10 - q.foot.x, -t[1] / 10 - q.foot.z) > 150 ? 2 : 0) + (r() < 0.5 ? 1 : 0)].push(t);
  lots.forEach((lot, k) => {
    const g = (crowns[k] ??= crown(5 + (k % 2) * 8, k > 1 ? 150 : 1100)),
      own = new THREE.BufferGeometry(),
      m = new THREE.InstancedMesh(own, leaf, lot.length),
      hours = new Float32Array(lot.length * 2);
    for (const [n, a] of Object.entries(g.attributes)) own.setAttribute(n, a);
    lot.forEach(([x, y, w, R, G, B], i) => {
      x /= 10;
      y /= -10;
      w /= 10;
      const tall = (w * 0.75 + 2) * (0.85 + r() * 0.35);
      E.set(0, r() * 6.283, 0);
      m.setMatrixAt(i, M.compose(T.set(x, q.ground(x, y) - 0.1, y), Q.setFromEuler(E), Z.set(w, tall, w)));
      hours.set(q.sunny(x, y), 2 * i);
      col.setRGB(R / 255, G / 255, B / 255, THREE.SRGBColorSpace).getHSL(hsl);
      m.setColorAt(
        i,
        col.setHSL(clamp(hsl.h, 0.2, 0.29) - r() * 0.03, 0.34 + r() * 0.12, clamp(hsl.l * 1.4, 0.055, 0.1) * (0.85 + r() * 0.3)),
      ); // a leaf green; the photograph's own is mostly shade
    });
    own.setAttribute("aSun", new THREE.InstancedBufferAttribute(hours, 2));
    m.castShadow = m.receiveShadow = true;
    m.customDepthMaterial = shade;
    m.frustumCulled = false;
    near.add(m);
  });
}
