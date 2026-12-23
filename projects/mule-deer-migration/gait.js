// How the deer moves: a four-beat walk, standing and grazing, solved in 3D for every deer in every frame.
// The body is posed first, then each leg is bent so that its hoof meets the ground under it.
import * as THREE from "../30-day-map-challenge-explorer/three/build/three.core.js"; // the same copy, by path, so the tests can load it
import { B, BONES, J, LEGS, cl, mix, ss } from "./body.js";
const { sin, cos, hypot, atan2, PI, exp } = Math;

export const STRIDE = 0.94,
  HALT = 8 / 48; // a point in the walk with every hoof near the ground, where a deer can stop and start
const DUTY = 0.64,
  rot = ([x, y], a) => [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1]],
  plus = (a, b) => [a[0] + b[0], a[1] + b[1]],
  ang = (a, b) => atan2(b[1] - a[1], b[0] - a[0]),
  rad = PI / 180;
const keys = (k, t) => {
  t = ((t % 1) + 1) % 1;
  let o = 0,
    wt = 0;
  for (let q = -3; q <= 3; q++) {
    const w = exp((-q * q) / 4),
      u = (((t + q * 0.014) % 1) + 1) % 1;
    let i = 0;
    while (i < k.length - 1 && k[i + 1][0] <= u) i++;
    const [a, va] = k[i],
      [b, vb] = k[i + 1] || [1 + k[0][0], k[0][1]];
    o += w * mix(va, vb, ss(0, 1, (u - a) / (b - a)));
    wt += w;
  }
  return o / wt;
};
const D0 = DUTY,
  sw = (s) => D0 + s * (1 - D0);
const HOOF = {
  F: [
    [0, 4],
    [0.05, 0],
    [D0 * 0.78, 0],
    [D0, -42],
    [sw(0.35), -82],
    [sw(0.85), 6],
  ],
  H: [
    [0, 3],
    [0.05, 0],
    [D0 * 0.74, 0],
    [D0, -46],
    [sw(0.35), -70],
    [sw(0.85), 5],
  ],
};
const CAN = {
  F: [
    [0, 17],
    [D0 * 0.5, 0],
    [D0 * 0.85, -17],
    [D0, -34],
    [sw(0.36), -84],
    [sw(0.72), -14],
    [sw(0.93), 18],
  ],
  H: [
    [0, 14],
    [D0 * 0.5, -4],
    [D0 * 0.85, -22],
    [D0, -40],
    [sw(0.34), -62],
    [sw(0.75), -4],
    [sw(0.94), 15],
  ],
};
// one clip at one moment: the angles of the body from the side, and where each hoof wants to be
function side(clip, t) {
  // clip 3 grazes on halted walking legs: body and legs held at HALT, neck and head as in browse
  const halt = clip === 3,
    gait = clip === 0,
    w = gait || halt,
    u = halt ? HALT : t,
    c2 = (o) => cos(4 * PI * (u + o)),
    c1 = (o) => cos(2 * PI * (u + o));
  if (halt) clip = 2;
  const br = sin(2 * PI * t) * 0.0025,
    legs = LEGS.map(([n]) => {
      const fr = n[0] === "F",
        ph = (((u - { HL: 0, FL: 0.22, HR: 0.5, FR: 0.72 }[n]) % 1) + 1) % 1,
        A = (STRIDE * DUTY) / 2;
      if (!w) {
        const st = { FL: 0.035, FR: -0.05, HL: -0.05, HR: 0.045 }[n];
        return { x: st, y: 0, dx: 0, hoof: 0, can: st * (fr ? 0.9 : 1.3), load: 0.5, in: 0 };
      }
      let dx = A * (1 - (2 * ph) / DUTY),
        y = 0;
      if (ph >= DUTY) {
        const s = (ph - DUTY) / (1 - DUTY);
        dx = -A + 2 * A * mix(s, ss(0, 1, s), 0.75);
        y = (fr ? 0.105 : 0.085) * Math.pow(sin(PI * Math.pow(s, 0.85)), 1.25);
      }
      return {
        x: dx + (fr ? -0.01 : 0.015),
        y,
        dx,
        hoof: keys(fr ? HOOF.F : HOOF.H, ph) * rad,
        can: keys(fr ? CAN.F : CAN.H, ph) * rad,
        load: ph < DUTY ? sin((PI * ph) / DUTY) : 0, // how much weight the leg carries
        in: 0.017, // a walking deer sets its feet close to one line
      };
    });
  return {
    y: w ? -0.016 + 0.009 * c2(0.05) : br * 0.5,
    pitch: w ? 1.1 * rad * c2(0.08) : clip === 2 ? -1.5 * rad : 0,
    hip: w ? 1.2 * rad * c2(0.3) : 0,
    // the hips swing with the hind legs, the chest against them
    sway: w ? 0.011 * c1(0.1) : 0,
    yawHip: w ? 3.4 * rad * c1(0.02) : 0,
    yawChest: w ? -2.3 * rad * c1(0.24) : 0,
    rollHip: w ? 2.6 * rad * c1(0.14) : 0,
    rollChest: w ? 1.7 * rad * c1(0.36) : 0,
    neck: gait
      ? [2, 2, 1].map((a, i) => a + (3.1 - i * 0.7) * c2(0.19 + i * 0.025))
      : clip === 1
        ? [0, 0, 0].map((a, i) => a + 1.2 * sin(2 * PI * t + i))
        : [-46, -33, -20].map((a, i) => a + 2.4 * sin(4 * PI * t + i)),
    head: gait ? -3 - 4.4 * c2(0.23) : clip === 1 ? 2 * sin(2 * PI * t) : 62 + 4 * sin(6 * PI * t),
    ear: gait ? 5 * c2(0.4) : 0,
    tail: w ? 4 * c2(0.2) : 0,
    legs,
  };
}
const blend = (a, b, t) =>
  typeof a === "number"
    ? mix(a, b, t)
    : Array.isArray(a)
      ? a.map((v, i) => blend(v, b[i], t))
      : Object.fromEntries(Object.keys(a).map((k) => [k, blend(a[k], b[k], t)]));

const X = Array.from({ length: BONES.length }, () => new THREE.Matrix4()),
  M = new THREE.Matrix4(),
  N = new THREE.Matrix4(),
  E = new THREE.Euler(),
  P = new THREE.Vector3();
// turn about a point: yaw, roll and pitch in radians
const about = (m, x, y, z, yaw, roll, pitch = 0) =>
  m.makeRotationFromEuler(E.set(roll, yaw, pitch, "YXZ")).multiply(N.makeTranslation(-x, -y, -z)).premultiply(N.makeTranslation(x, y, z));

// One row of the texture for each deer, three texels for each bone: the rows of its matrix.
export function herdRig(n) {
  const W = BONES.length * 3,
    data = new Float32Array(W * n * 4),
    map = new THREE.DataTexture(data, W, n, THREE.RGBAFormat, THREE.FloatType);
  map.needsUpdate = true;
  const hooves = Array.from({ length: n }, () => LEGS.map(() => [0, 0, 0]));
  // look = [yaw, pitch] of the head against the body, ears = [left, right] and tail are turns, bend is the curve of
  // the path under the deer in radians a metre, ground(x, z) is how far the land is above the plane of the deer's feet
  const pose = (row, { phase, a = 0, b = a, mix: k = 0, look = [0, 0], ears = [0, 0], tail = 0, bend = 0, breath = 0, ground }) => {
    const t = ((phase % 1) + 1) % 1,
      p = k < 0.002 ? side(a, t) : k > 0.998 ? side(b, t) : blend(side(a, t), side(b, t), k),
      put = (bone, extra, rest, now, turn) => {
        const c = cos(turn),
          s = sin(turn);
        X[bone].set(c, -s, 0, now[0] - c * rest[0] + s * rest[1], s, c, 0, now[1] - s * rest[0] - c * rest[1], 0, 0, 1, 0, 0, 0, 0, 1).premultiply(extra);
        const o = (row * W + bone * 3) * 4,
          e = X[bone].elements;
        for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) data[o + r * 4 + q] = e[q * 4 + r];
      },
      ap = (q, rest, now, turn) => plus(rot(sub(q, rest), turn), now);
    // the land under each hoof lifts and tilts the body a little; the legs take up the rest
    const land = LEGS.map(([n, s], i) => {
      if (!ground) return 0;
      const l = p.legs[i];
      return cl(ground((n[0] === "F" ? J.F : J.H)[4][0] + l.x, s * (0.077 - l.in)), -0.16, 0.16);
    });
    const lift = (land[0] + land[1] + land[2] + land[3]) / 4 - Math.max(0, ...land.map((v) => -v)) * 0.25,
      tilt = -atan2((land[0] + land[2] - land[1] - land[3]) / 2, 0.154) * 0.35,
      rest = [0, 0.75],
      now = [0, 0.75 + p.y + lift + breath * 0.0012],
      hipRest = [-0.1, 0.8],
      hipNow = ap(hipRest, rest, now, p.pitch),
      chest = new THREE.Matrix4(),
      pelvis = new THREE.Matrix4();
    about(chest, 0, 0.78, 0, p.yawChest + bend * 0.22, p.rollChest + tilt);
    about(pelvis, 0, 0.78, 0, p.yawHip - bend * 0.3, p.rollHip + tilt);
    for (const q of [chest, pelvis]) q.elements[14] += p.sway;
    put(B.chest, chest, rest, now, p.pitch);
    put(B.pelvis, pelvis, hipRest, hipNow, p.pitch + p.hip);

    let turn = p.pitch,
      up = [rest, now, turn];
    const reach = chest.clone(),
      yaw = look[0] + bend * 0.5 - (p.yawChest + bend * 0.22);
    ["neck1", "neck2", "neck3", "head"].forEach((name, i) => {
      const at = ap(J[name], ...up),
        share = [0.24, 0.24, 0.2, 0.32][i];
      turn += (i < 3 ? p.neck[i] : p.head) * rad + look[1] * [0.15, 0.2, 0.2, 0.45][i];
      // the neck leans, so a turned head also tips over a little
      reach.multiply(about(M, at[0], at[1], 0, yaw * share, i === 3 ? -yaw * 0.1 : yaw * 0.05));
      put(B[name], reach, J[name], at, turn);
      up = [J[name], at, turn];
    });
    const earAt = ap(J.ear, ...up);
    [
      ["earL", 1],
      ["earR", -1],
    ].forEach(([name, s], i) => {
      const v = ears[i];
      about(M, earAt[0], earAt[1], s * 0.05, -s * v * 1.0, s * v * 0.16);
      put(B[name], M.premultiply(reach), J.ear, earAt, turn + (p.ear + (i ? -3 : 3)) * rad - v * 0.12);
    });
    const tailAt = ap(J.tail, hipRest, hipNow, p.pitch + p.hip);
    about(M, tailAt[0], tailAt[1], 0, 0, tail);
    put(B.tail, M.premultiply(pelvis), J.tail, tailAt, p.pitch + p.hip + p.tail * rad - Math.abs(tail) * 0.35);

    LEGS.forEach(([n, s], i) => {
      const fr = n[0] === "F",
        R = fr ? J.F : J.H,
        l = p.legs[i],
        z = s * 0.077,
        root = fr ? ap(R[0], rest, now, p.pitch) : ap(R[0], hipRest, hipNow, p.pitch + p.hip);
      // the shoulder blade slides on the ribs: forward with the leg, and up when the leg carries weight
      root[0] += l.dx * (fr ? 0.32 : 0.07);
      root[1] += fr ? 0.013 * (l.load - 0.45) : 0;
      P.set(root[0], root[1], z).applyMatrix4(fr ? chest : pelvis);
      const top = [P.x, P.y],
        toe = [R[4][0] + l.x, l.y + land[i]],
        out = z - s * l.in - P.z,
        fall = P.y - toe[1],
        splay = atan2(out, fall);
      toe[1] = P.y - hypot(out, fall);
      const fet = plus(toe, rot(sub(R[3], R[4]), l.hoof)),
        l1 = hypot(...sub(R[1], R[0])),
        l2 = hypot(...sub(R[2], R[1]));
      let kn = plus(fet, rot(sub(R[2], R[3]), l.can));
      const v = sub(kn, top),
        far = hypot(...v),
        d = Math.min(far, (l1 + l2) * 0.9985);
      kn = plus(top, [(v[0] * d) / far, (v[1] * d) / far]);
      const q = Math.acos(cl((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)),
        th = ang(top, kn) + (fr ? -q : q),
        mid = plus(top, [l1 * cos(th), l1 * sin(th)]),
        shin = ang(kn, fet) - ang(R[2], R[3]),
        ft = plus(kn, rot(sub(R[3], R[2]), shin)),
        // swing the flat leg out from the hip so the hoof lands to the side where it belongs
        leg = about(new THREE.Matrix4(), top[0], top[1], z, 0, -splay);
      leg.elements[14] += P.z - z;
      const j = B[n + "1"];
      put(j, leg, R[0], top, th - ang(R[0], R[1]));
      put(j + 1, leg, R[1], mid, ang(mid, kn) - ang(R[1], R[2]));
      put(j + 2, leg, R[2], kn, shin);
      put(j + 3, leg, R[3], ft, l.hoof);
      P.set(R[4][0], R[4][1], z).applyMatrix4(X[j + 3]);
      // height is above the land under the hoof, for its shade
      hooves[row][i] = [P.x, P.y - land[i], P.z, P.y];
    });
    map.needsUpdate = true;
  };
  return { map, data, width: W, hooves, pose };
}

// What a deer pays attention to at one moment of its own clock. seen is the turn toward the camera, graze and still
// run from 0 to 1. Built from the clock alone, so each frame of the film can be drawn again.
const chance = (i, j) => {
    const v = sin(i * 127.1 + j * 311.7) * 43758.5453;
    return v - Math.floor(v);
  },
  pulse = (t, a, b, soft) => ss(a, a + soft, t) * (1 - ss(b - soft * 1.4, b, t));
export function mind(clock, who, seen, graze = 0, still = 0) {
  // one glance in each stretch of nine to twelve seconds
  const span = 9.5 + 2.2 * chance(who, 1),
    u = clock / span + chance(who, 2) * 0.6 + (who ? 0 : 0.28),
    n = Math.floor(u),
    t = (u - n) * span,
    from = 1.5 + 3.5 * chance(who, n + 10),
    glance = pulse(t, from, from + 2.2 + 1.3 * chance(who, n + 40), 0.55) * (1 - graze) * (Math.abs(seen) < 2.3 ? 1 : 0),
    alert = Math.max(glance, still),
    ears = [0, 1].map((e) => {
      const v = clock / 3.1 + e * 0.47 + who * 0.31,
        m = Math.floor(v),
        w = (v - m) * 3.1,
        // an ear swings back to listen, and now and then flicks at a fly
        back = chance(m, e * 7 + who) > 0.45 ? pulse(w, 0.4, 2.3, 0.3) * (0.5 + 0.5 * chance(m, e + 90)) : 0,
        flick = chance(m, e * 5 + who + 50) > 0.6 ? pulse(w, 2.4, 2.72, 0.09) * 0.8 : 0;
      return back * (1 - 0.8 * alert) + flick - 0.28 * alert;
    }),
    beat = clock / 4.3 + who * 0.37,
    wag = chance(Math.floor(beat), who + 70) > 0.5 ? pulse((beat % 1) * 4.3, 0.5, 1.7, 0.2) * sin(clock * 15) : 0;
  return {
    look: [
      cl(seen, -1.3, 1.3) * glance + (1 - glance) * (0.09 * sin(clock * 0.61 + who * 2) + 0.05 * sin(clock * 1.37 + who)) * (1 - graze * 0.7),
      0.1 * alert * (1 - graze),
    ],
    ears,
    tail: 0.42 * wag + 0.05 * sin(clock * 2.1 + who),
    breath: sin(clock * 1.9 + who),
  };
}
