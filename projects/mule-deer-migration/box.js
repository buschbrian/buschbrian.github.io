// The concrete elk crossing under US 191 south of Monticello, and the ground dug out for it, in meters. The opening is
// 26 ft wide, 14 ft 6 in high and 54 ft long (Cramer 2019, UDOT report). The lidar is older than the box, so the road fill
// is still whole there and the cut is made here. The headwall, wings, barrier and finish are judged from a photo, and no
// photo is used here. It shares the noise and helpers of road.js, which are only read once both files have loaded.
import * as THREE from "three";
import { BOUNCE, GLOOM, NOISE, cl, geometry, mix, num, patch, sm, soft } from "./road.js";
const { abs, min, max, hypot, floor } = Math;

// the wall beside the opening, the bevel of its upper corners, and the wall above it
const JAMB = 0.35,
  BEVELED = 0.4,
  HEAD = 1.9,
  BAND = 0.42,
  PROUD = 0.07,
  // each wing runs this far along the road and leans out by this much per meter
  REACH = 7.4,
  LEAN = 0.577,
  THICK = 0.3,
  // the ground in front and behind meets inside the concrete, and past the tips where both are the natural ground. That is
  // more than one square of the mesh past them, or a crack would show
  SEAM = 0.17,
  PAST = 0.4;
// half the length of the concrete barrier
export const BARRIER = 9.6;

// The two pieces of ground at the box: roof is the fill behind the walls, front is the cut before them. From the walls the
// cut runs level for 7 m, then eases into the natural ground by 20 m. Its sides rise to the tips of the wings
export function dig(o, gy) {
  const A = o.long,
    b0 = o.half + JAMB,
    b1 = b0 + REACH,
    level = (u, v) => gy(...o.at(u, v)) - o.y,
    head = min(o.rise + HEAD, max(o.rise + 0.7, level(0, 0) - 0.1)),
    wall = (b) => A + cl(b - b0, 0, REACH) * LEAN,
    tips = [-1, 1].map((e) => [-1, 1].map((s) => cl(level(e * (wall(b1) - SEAM), s * b1), 0.4, head - 0.6))),
    tip = (u, v) => tips[+(u > 0)][+(v > 0)],
    // the top of the concrete
    line = (u, v) => mix(head, tip(u, v) + 0.05, cl((abs(v) - b0) / REACH)),
    ease = (d) => (d * d) / (d + 1),
    // the fill is raised or lowered to lie just under that top
    pull = (a, b) => (b < b1 ? sm(6.8, wall(b) - SEAM, a) : 0),
    roof = (u, v) => {
      const p = pull(abs(u), abs(v)),
        gap = p && line(u, v) - level((u < 0 ? -1 : 1) * (wall(abs(v)) - SEAM), v);
      return level(u, v) + p * min((gap - 0.12) * (1 - sm(b1 - 1, b1, abs(v))), gap - 0.03);
    },
    front = (u, v) => {
      const [a, b] = [abs(u), abs(v)],
        y = level(u, v),
        low = y * sm(A + 7, A + 20, a),
        steep = max(0.35, (1.3 * tip(u, v)) / ease(REACH - 0.6 - 0.25 * REACH * LEAN)),
        far = steep * ease(max(0, b - b0 - 0.6 - 0.25 * max(0, a - A))),
        // no farther from the level floor than the side slope allows, with a soft edge
        cut = far > 1e-3 ? low + (y - low) / (1 + (abs(y - low) / far) ** 8) ** 0.125 : low,
        rough = 0.3 * (soft(u * 0.45, v * 0.45) - 0.5) + 0.12 * (soft(u * 1.3, v * 1.3) - 0.5);
      return mix(cut + rough * sm(0.2, 1.2, far) * sm(0.1, 1, abs(y - cut)), y, sm(b1 - 1.2, b1, b));
    },
    behind = (a, b) => b < b1 + PAST && a < wall(b) - SEAM,
    on = (f) => (x, z) => o.y + f(...o.to(x, z)),
    cell = (test) => (i, j) => test(...o.to(i + 0.5, j + 0.5).map(abs)),
    inside = (a, b) => a < A + 20.75 && b < b1 + PAST + 0.75;
  return {
    crest: A - 0.6,
    head,
    line,
    front,
    b0,
    b1,
    wall,
    land: on((u, v) => (behind(abs(u), abs(v)) ? roof : front)(u, v)),
    covers: (x, z) => cell(inside)(floor(x), floor(z)),
    // shape, the meters it fills, and how much of its surface is freshly moved dirt, for the shader
    pieces: [
      [
        on(front),
        cell((a, b) => inside(a, b) && (a > wall(b) - 1.2 || b > b1 + PAST - 0.8)),
        (u, v) => [max(sm(0.15, 1.2, abs(level(u, v) - front(u, v))), (1 - sm(A + 8, A + 17, abs(u))) * (1 - sm(b1 - 3, b1, abs(v)))), 0, -1],
      ],
      [on(roof), cell((a, b) => b < b1 + PAST + 0.75 && a < wall(b) + 0.8), (u, v) => [pull(abs(u), abs(v)) * (1 - sm(b1 - 1, b1, abs(v))), 0, -2]],
    ],
    // no plants or shadows of wire on the concrete or in the way through
    clear: (a, b) => b > b1 + 0.3 || (abs(a - wall(b)) > 0.6 && (a < A || a > A + 5 || b > o.half + 1)),
  };
}
// the same split for the ground's shader. q runs along the box, up from its floor and across it
export const SPLIT = (o) => `
  bool behind(vec3 q){float b=abs(q.z);return b<${num(o.half + JAMB + REACH + PAST)}&&abs(q.x)<${num(o.long - SEAM)}+clamp(b-${num(o.half + JAMB)},0.,${num(REACH)})*${num(LEAN)};}
  `;

function builder() {
  const P = [],
    N = [],
    U = [],
    K = [],
    I = [];
  return {
    // four corners in order, the way they face, their places on the forms and [inside, ground height, seed]
    quad(p, n, uv, k) {
      const first = P.length / 3,
        [a, b, c] = p.map((q) => new THREE.Vector3(...q)),
        turn = b.sub(a).cross(c.sub(a)).dot(new THREE.Vector3(...n)) < 0;
      p.forEach((q, i) => {
        P.push(...q);
        N.push(...n);
        U.push(...uv[i]);
        K.push(...(Array.isArray(k[0]) ? k[i] : k));
      });
      I.push(...(turn ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((i) => i + first));
    },
    mesh(m) {
      const o = new THREE.Mesh(
        geometry(
          [
            ["position", P, 3],
            ["normal", N, 3],
            ["uv", U, 2],
            ["cast_", K, 3],
          ],
          I,
        ),
        m,
      );
      o.castShadow = o.receiveShadow = true;
      return o;
    },
  };
}

// box, headwalls and wings. Here x runs along the box, y up from its floor and z across it
export function culvert(o, dug, material) {
  const g = builder(),
    A = o.long,
    { half, rise } = o,
    { b0, b1, head, wall } = dug,
    deep = -0.6,
    knee = rise - BEVELED,
    zy = (p) => p.map(([, y, z]) => [z, y]),
    xy = (p) => p.map(([x, y]) => [x, y]),
    xz = (p) => p.map(([x, , z]) => [z, x]),
    box = (p, n, uv, seed, inside = 0) => g.quad(p, n, uv(p), [inside, uv === xz ? -99 : 0, seed]),
    strip = (a, b) => [
      [-A, ...a],
      [A, ...a],
      [A, ...b],
      [-A, ...b],
    ];
  for (const s of [-1, 1]) {
    box(strip([deep, s * half], [knee, s * half]), [0, 0, -s], xy, 3 + s, 1);
    box(strip([knee, s * half], [rise, s * (half - BEVELED)]), [0, -Math.SQRT1_2, -s * Math.SQRT1_2], xy, 6 + s, 1);
    // the buried outside of the wall, so the sun's shadow has some depth and no light creeps in along the floor
    box(strip([-1.5, s * b0], [rise + BAND, s * b0]), [0, 0, s], xy, 3 + s);
  }
  box(strip([rise, half - BEVELED], [rise, BEVELED - half]), [0, -1, 0], xz, 9, 1);
  box(strip([rise + BAND, -b0], [rise + BAND, b0]), [0, 1, 0], xz, 9);
  for (const e of [-1, 1]) {
    const flat = (x, l) => l.map(([z, y]) => [e * x, y, z]),
      rect = (x, z0, z1, y0, y1) => flat(x, [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]),
      ledge = (y, x0, x1) => [[e * x0, y, -b0], [e * x1, y, -b0], [e * x1, y, b0], [e * x0, y, b0]],
      up = rise + BAND;
    for (const s of [-1, 1]) {
      box(rect(A, s * half, s * b0, deep, knee), [e, 0, 0], zy, 12 + s);
      box(flat(A, [[s * half, knee], [s * b0, knee], [s * b0, rise], [s * (half - BEVELED), rise]]), [e, 0, 0], zy, 12 + s);
      const side = [[A - THICK, up], [A + PROUD, up], [A + PROUD, head], [A - THICK, head]].map(([x, y]) => [e * x, y, s * b0]);
      box(side, [0, 0, s], xy, 15);
      // the wing, in 12 pieces so that the dirt splashed on it follows the ground
      const k = hypot(1, LEAN),
        n = [e / k, 0, (-s * LEAN) / k],
        at = (f, y, back = 0) => [e * wall(b0 + REACH * f) - n[0] * back, y, s * (b0 + REACH * f) - n[2] * back],
        top = (f) => dug.line(e, s * (b0 + REACH * f)),
        foot = (f) => dug.front(e * (wall(b0 + REACH * f) + 0.05), s * (b0 + REACH * f)),
        run = (f) => f * REACH * k,
        seed = 20 + 2 * e + s;
      for (let i = 0; i < 12; i++) {
        const [f, h] = [i / 12, (i + 1) / 12],
          form = [[run(f), deep], [run(h), deep], [run(h), top(h)], [run(f), top(f)]],
          dirt = [f, h, h, f].map((v) => [0, foot(v), seed]);
        g.quad([at(f, deep), at(h, deep), at(h, top(h)), at(f, top(f))], n, form, dirt);
        g.quad([at(f, top(f)), at(h, top(h)), at(h, top(h), THICK), at(f, top(f), THICK)], [0, 1, 0], form, [0, -9, seed]);
        g.quad([at(f, deep, THICK), at(h, deep, THICK), at(h, top(h), THICK), at(f, top(f), THICK)], n.map((v) => -v), form, [0, -9, seed]);
      }
      box([at(1, deep), at(1, deep, THICK), at(1, top(1), THICK), at(1, top(1))], [e * LEAN / k, 0, s / k], xy, seed);
    }
    box(rect(A, -b0, b0, rise, up), [e, 0, 0], zy, 15);
    box(rect(A + PROUD, -b0, b0, up, head), [e, 0, 0], zy, 16);
    box(ledge(up, A, A + PROUD), [0, -1, 0], xz, 16);
    box(ledge(head, A - THICK, A + PROUD), [0, 1, 0], xz, 16);
    box(rect(A - THICK, -b0, b0, up, head), [-e, 0, 0], zy, 16);
  }
  return g.mesh(material);
}

// a concrete barrier along each side of the road, where the guardrail stops
export function barrier({ at }, material) {
  const g = builder(),
    // from the center line, and up from the road
    shape = [[5.79, -0.2], [5.79, 0.08], [5.91, 0.33], [5.96, 0.81], [6.19, 0.81], [6.22, -0.5]],
    n = 14;
  for (const s of [-1, 1]) {
    const y = (u) => at(u, s * 5.95)[1],
      point = (u, [w, h]) => {
        const [x, , z] = at(u, s * w);
        return [x, y(u) + h, z];
      };
    for (let i = 0; i < n; i++) {
      const [u, v] = [i, i + 1].map((k) => (k / n - 0.5) * 2 * BARRIER),
        [p, , q] = at(u, 0),
        [r, , t] = at(u, s);
      for (let k = 1; k < shape.length; k++) {
        const [a, b] = [shape[k - 1], shape[k]],
          l = hypot(b[0] - a[0], b[1] - a[1]),
          [w, h] = [(a[1] - b[1]) / l, (b[0] - a[0]) / l];
        g.quad([point(u, a), point(v, a), point(v, b), point(u, b)], [(r - p) * w, h, (t - q) * w], [[u, a[1]], [v, a[1]], [v, b[1]], [u, b[1]]], [0, -0.35, 100 + s]);
      }
    }
    for (const e of [-1, 1]) {
      const [x, , z] = at(e * BARRIER, 0),
        [x1, , z1] = at(e * (BARRIER - 1), 0),
        side = (list) => g.quad(list.map((c) => point(e * BARRIER, c)), [x - x1, 0, z - z1], list, [0, -0.35, 100 + s]);
      side([shape[0], shape[1], [6.2, 0.08], shape[5]]);
      side([shape[1], shape[2], [6.2, 0.33], [6.2, 0.08]]);
      side([shape[2], shape[3], shape[4], [6.2, 0.33]]);
    }
  }
  return g.mesh(material);
}

export function concrete(o) {
  return patch(
    new THREE.MeshStandardMaterial({ color: "#bfbcb3", roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
    "concrete" + o.long + o.half,
    {},
    { head: "attribute vec3 cast_;varying vec3 vP,vK;varying vec2 vR;\n", begin_vertex: "#include <begin_vertex>\nvP=position;vR=uv;vK=cast_;" },
    {
      head: "varying vec3 vP,vK;varying vec2 vR;\n" + NOISE + GLOOM(o),
      color_fragment: `
        float u = vR.x, y = vR.y, pw = max(1e-4, fwidth(u) + fwidth(y)), forms = step(vK.z, 50.), seed = vK.z * 7.3;
        // forms: boards 2 ft wide with their grain, sheets 4 ft high, and a row of tie holes up each board
        float wide = mix(3.2, .61, forms), b = u / wide + .5, id = floor(b), v0 = (.5 - abs(fract(b) - .5)) * wide, h0 = abs(mod(y + .1, 2.44) - 1.22);
        float tone = rh(vec2(id, floor((y + 1.32) / 2.44) + seed)), grain = rn(vec2(u * 34., y * 1.7 + seed)) * .6 + rn(vec2(u * 90., y * 4.)) * .4;
        float cloud = rn(vec2(u, y) * .6 + seed) * .55 + rn(vec2(u, y) * 2.3 + seed) * .45, run = rn(vec2(u * 4.3 + seed, y * .32)) * .5 + rn(vec2(u * 15., y * .7 + seed)) * .3 + rn(vec2(u * 1.1, y * .9 + seed)) * .2;
        float near_ = 1. - smoothstep(.008, .04, pw);
        diffuseColor.rgb *= (.8 + .14 * tone * forms) * (.8 + .36 * cloud) * mix(1., .93 + .14 * grain, near_ * forms) * (.95 + .1 * rn(vec2(u, y) * 43.));
        diffuseColor.rgb *= 1. - min(1., .014 / pw) * (.34 * smoothstep(.007 + pw, .001, v0) * (.4 + .6 * tone) + .42 * forms * smoothstep(.01 + pw, .002, h0));
        // water carries dark streaks down from the top and lime out of the joints
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .185, .165), .42 * smoothstep(.52, .8, run));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .49, .46), .4 * smoothstep(.6, .85, rn(vec2(u * 5. + seed, y * .8)) * .7 + .3 * cloud));
        {
          vec2 t = vec2((fract(b) - .5) * wide, mod(y + .1, .81) - .405);
          float d = length(t), hole = forms * (1. - smoothstep(.02, .05, pw));
          diffuseColor.rgb *= 1. + hole * (.1 * smoothstep(.05, .035, d) - .55 * smoothstep(.02 + pw * .5, .012, d));
          float pits = smoothstep(.7, .8, rn(vec2(u, y) * 61.) * .6 + .4 * rn(vec2(y, u) * 133.));
          diffuseColor.rgb *= 1. - .2 * pits * near_;
        }
        // red dirt splashed up from the ground
        float up_ = y - vK.y + (run - .5) * .7;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.29, .18, .125), .7 * smoothstep(.55, -.1, up_) + .12 * smoothstep(1.8, .3, up_));`,
      aomap_fragment: `
        if (vK.x > .5) {
          float day = mouth(vP.x) + mouth(-vP.x), corner = mix(.72, 1., smoothstep(${num(o.rise)}, ${num(o.rise - 1.3)}, vP.y)) * mix(.75, 1., smoothstep(-.1, .9, vP.y));
          reflectedLight.indirectDiffuse = diffuseColor.rgb * ${BOUNCE} * (.8 + 2.3 * day) * corner;
          reflectedLight.indirectSpecular *= day * .5;
        }`,
    },
  );
}
