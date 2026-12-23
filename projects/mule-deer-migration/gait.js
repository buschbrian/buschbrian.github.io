// How the deer moves: a four-beat walk, standing and grazing, solved in 3D for every deer in every frame.
// The body is posed first, then each leg is bent so that its hoof meets the ground under it.
import * as THREE from "../30-day-map-challenge-explorer/three/build/three.core.js"; // the same copy, by path, so the tests can load it
import { B, BONES, FLEX, J, LEGS, cl, mix, ss } from "./body.js";
const { sin, cos, hypot, atan2, PI, exp } = Math;

export const STRIDE = 0.94,
  REST = 0.15, // strides a second that close.js still counts while the tracked deer stands
  HALT = 8 / 48; // a point in the walk with every hoof near the ground, where a deer can stop and start
const SWING = 1, // how far the shoulder blade turns, in radians, and slides, for each meter the hoof is ahead
  SLIDE = 0.075,
  SINK = 0.11; // how far the pastern gives under a loaded leg, in radians
const DUTY = 0.64,
  REACH = (STRIDE * DUTY) / 2,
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
// hoof and cannon angles in degrees through one stride of a leg, tuned so that no joint jumps or runs out of reach
const HOOF = {
  F: [
    [0, -2],
    [0.05, 0],
    [D0 * 0.78, 0],
    [D0, -39.6],
    [sw(0.306), -40.8],
    [sw(0.376), -36.3],
    [sw(0.958), -6.1],
  ],
  H: [
    [0, 4.5],
    [0.05, 0],
    [D0 * 0.74, 0],
    [D0, -42.3],
    [sw(0.091), -51.9],
    [sw(0.844), 3.7],
    [sw(0.934), -2.4],
  ],
};
const CAN = {
  F: [
    [0, 19],
    [D0 * 0.5, -2.9],
    [D0 * 0.85, -19.2],
    [D0, -26.8],
    [sw(0.389), -27.5],
    [sw(0.731), -1.3],
    [sw(0.8), 10],
  ],
  H: [
    [0, 17.7],
    [D0 * 0.5, -10.3],
    [D0 * 0.85, -19],
    [D0, -39.1],
    [sw(0.085), -43.9],
    [sw(0.809), 8.2],
    [sw(0.931), 8.4],
  ],
};
const swing = (s) => mix(s, ss(0, 1, s), 0.75), // how far through its swing a hoof is, and how high
  lifted = (fr, s) => (fr ? 0.092 : 0.078) * Math.pow(Math.max(0, sin(PI * Math.pow(s, 0.85))), 1.25);
const STAND = { FL: 0.035, FR: -0.05, HL: -0.05, HR: 0.045 }; // where the hooves rest, ahead of the joint above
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
        A = REACH;
      if (!w) {
        const st = STAND[n];
        return { x: st, y: 0, dx: 0, hoof: 0, can: st * (fr ? 0.9 : 1.3), load: 0.5, in: 0, ph };
      }
      let dx = A * (1 - (2 * ph) / DUTY),
        y = 0;
      if (ph >= DUTY) {
        const s = (ph - DUTY) / (1 - DUTY);
        dx = -A + 2 * A * swing(s);
        y = lifted(fr, s);
      }
      return {
        x: dx + (fr ? -0.01 : 0.015),
        y,
        dx,
        hoof: keys(fr ? HOOF.F : HOOF.H, ph) * rad,
        can: keys(fr ? CAN.F : CAN.H, ph) * rad,
        load: ph < DUTY ? sin((PI * ph) / DUTY) : 0, // how much weight the leg carries
        in: 0.017, // a walking deer sets its feet close to one line
        ph,
      };
    });
  return {
    // each end of the trunk is highest over the middle of its own legs' steps, so the chest rises as the hips sink
    y: w ? -0.016 + 0.003 * c2(-0.05) - (halt ? 0.012 : 0) : br * 0.5,
    pitch: w ? 1.1 * rad * c2(-0.05) - (halt ? 3 * rad : 0) : clip === 2 ? -3 * rad : 0,
    hip: w ? 1.4 * rad * c2(-0.07) : 0,
    // the weight moves over the standing leg, first at the hips and then at the chest
    swayHip: w ? 0.016 * c1(-0.3) : 0,
    swayChest: w ? 0.013 * c1(-0.52) : 0,
    // the hips swing with the hind legs, the chest against them
    yawHip: w ? 3.4 * rad * c1(0.02) : 0,
    yawChest: w ? -2.3 * rad * c1(0.24) : 0,
    // each end drops a little on the side of the leg in the air, and the hips drop most
    rollHip: w ? 3.6 * rad * c1(0.16) : 0,
    rollChest: w ? 1.5 * rad * c1(-0.02) : 0,
    neck: gait
      ? [2, 2, 1].map((a, i) => a + (4.3 - i * 0.9) * c2(0.19 + i * 0.025))
      : clip === 1
        ? [0, 0, 0].map((a, i) => a + 1.2 * sin(2 * PI * t + i))
        : [-52, -40, -27].map((a, i) => a + 2.4 * sin(4 * PI * t + i)),
    head: gait ? -3 - 5.6 * c2(0.23) : clip === 1 ? 2 * sin(2 * PI * t) : 66 + 4 * sin(6 * PI * t),
    ear: gait ? 5 * c2(0.4) : 0,
    // the tail hangs from the hips and follows them late, its tip later still
    tail: w ? 3 * c2(-0.17) : 0,
    tip: w ? 5 * c2(-0.25) : 0,
    wag: w ? -0.055 * c1(0.04) : 0,
    wagTip: w ? -0.1 * c1(-0.05) : 0,
    legs,
  };
}
// Stopping. A hoof on the ground stays there while the body slows down over it, and a hoof in the air finishes a shorter
// step where the deer will stand. That needs a memory of the last frame; without one the walk fades into the stand.
function settle(old, { phase, k, clock, idle = 0 }) {
  const dt = clock - old.clock,
    gone = (((((phase - old.phase) % 1) + 1.5) % 1) - 0.5 - idle * dt) * STRIDE,
    next = { phase, k, clock, legs: null, lost: false, left: old.left };
  if (k < 0.002 || clock === undefined) return next;
  if (old.lost || !(dt >= 0 && dt < 0.2 && gone > -0.03 && gone < 0.25 && k >= old.k - 1e-6)) return { ...next, lost: true };
  const go = Math.max(0, gone);
  // what is left to walk, from how fast the ease-out in k runs
  const u = 0.5 - sin(Math.asin(cl(1 - 2 * k, -1, 1)) / 3);
  if (k > 0.02 && k < 0.9 && dt > 0 && k > old.k) {
    const time = (6 * u * (1 - u) * dt) / (k - old.k);
    next.left = (go / dt / (1 - k)) * time * (0.5 - u + u ** 3 - u ** 4 / 2);
  } else next.left = k > 0.02 ? Math.max(0, (old.left ?? 0) - go) : REACH * 2;
  const calm = ss(0.4, 1, k),
    goal = ([n]) => STAND[n] - (n[0] === "F" ? -0.01 : 0.015),
    // the angles of a hoof on the ground, by how far it is ahead of its joint
    flat = (leg, x) => {
      const fr = leg[0][0] === "F",
        ph = cl((1 - x / REACH) / 2) * DUTY;
      return [keys(fr ? HOOF.F : HOOF.H, ph) * rad, mix(keys(fr ? CAN.F : CAN.H, ph) * rad, STAND[leg[0]] * (fr ? 0.9 : 1.3), calm), sin((PI * ph) / DUTY)];
    };
  const legs = old.legs
    ? old.legs.map((l) => ({ ...l }))
    : side(0, (((old.phase % 1) + 1) % 1)).legs.map((l, i) => {
        const s = l.ph < DUTY ? 0 : (l.ph - DUTY) / (1 - DUTY);
        return { x: l.dx, s, up: l.ph >= DUTY, from: -REACH, was: [keys(i < 2 ? HOOF.F : HOOF.H, DUTY) * rad, keys(i < 2 ? CAN.F : CAN.H, DUTY) * rad], load: l.load };
      });
  let air = legs.filter((l) => l.up).length;
  next.legs = legs;
  next.out = legs.map((l, i) => {
    const leg = LEGS[i],
      fr = i < 2;
    let over = 0; // the part of this frame after the hoof lands
    if (!l.up) {
      l.x -= go;
      const off = Math.abs(l.x - next.left - goal(leg));
      if (l.x < -REACH || (k > 0.55 && off > 0.07 && !air)) Object.assign(l, { up: true, s: 0, from: l.x, was: flat(leg, l.x) }, air++);
    } else {
      const step = Math.max(go / (STRIDE * (1 - DUTY)), dt / 0.46);
      over = step > 0 ? cl((l.s + step - 1) / step) : 0;
      l.s = Math.min(1, l.s + step);
    }
    let y = 0,
      [hoof, can, load] = flat(leg, l.x);
    if (l.up) {
      const to = cl(goal(leg) + next.left, -REACH, REACH),
        size = cl(Math.abs(to - l.from) / (2 * REACH), 0.3, 1),
        [h1, c1] = flat(leg, to),
        bend = (q, a, b) => mix(a, b, l.s) + size * rad * (keys(q, DUTY + l.s * (1 - DUTY) * 0.9999) - mix(keys(q, DUTY), keys(q, 0), l.s));
      l.x = mix(l.from, to, swing(l.s)) - go * over;
      y = size * lifted(fr, l.s);
      hoof = bend(fr ? HOOF.F : HOOF.H, l.was[0], h1);
      can = bend(fr ? CAN.F : CAN.H, l.was[1], c1);
      load = 0;
      if (l.s >= 1) ((l.up = false), air--);
    }
    l.load = mix(load, l.load, exp(-dt * 14));
    return { x: l.x + (fr ? -0.01 : 0.015), y, dx: l.x, hoof, can, load: mix(l.load, 0.5, calm), in: 0.017, ph: 0 };
  });
  return next;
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
  T = new THREE.Matrix4(),
  P = new THREE.Vector3();
// turn about a point: yaw, roll and pitch in radians
const about = (m, x, y, z, yaw, roll, pitch = 0) =>
  m.makeRotationFromEuler(E.set(roll, yaw, pitch, "YXZ")).multiply(N.makeTranslation(-x, -y, -z)).premultiply(N.makeTranslation(x, y, z));

// One row of the texture for each deer: three texels for each bone, the rows of its matrix, then one for each muscle,
// how far it slides the skin along the body and how far it pushes it out.
export function herdRig(n) {
  const W = BONES.length * 3 + FLEX.length * 2 + 1,
    data = new Float32Array(W * n * 4),
    map = new THREE.DataTexture(data, W, n, THREE.RGBAFormat, THREE.FloatType);
  map.needsUpdate = true;
  const past = Array.from({ length: n }, () => ({ k: 0, phase: 0, clock: 0 })),
    hooves = Array.from({ length: n }, () => LEGS.map(() => [0, 0, 0]));
  // look = [yaw, pitch] of the head against the body, ears = [left, right] and tail are turns, bend is the curve of
  // the path under the deer in radians a meter, chew opens the jaw and grind moves it sideways, both in radians, tip is
  // the turn of the end of the tail, shift is how far a standing deer leans to its left in meters, ground(x, z) is how far the land is above the plane of the deer's feet
  const pose = (row, { phase, a = 0, b = a, mix: k = 0, look = [0, 0], ears = [0, 0], tail = 0, tip = tail, chew = 0, grind = 0, shift = 0, bend = 0, breath = 0, ground, clock, idle }) => {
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
    past[row] = settle(past[row], { phase, k: a === 0 && b === 1 ? k : 0, clock, idle });
    if (past[row].out) p.legs = past[row].out;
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
      pelvis = new THREE.Matrix4(),
      loin = new THREE.Matrix4();
    about(chest, 0.2, 0.78, 0, p.yawChest + bend * 0.22, p.rollChest + tilt - shift * 0.8);
    about(pelvis, -0.24, 0.78, 0, p.yawHip - bend * 0.3, p.rollHip + tilt - shift * 2.4);
    chest.elements[14] += p.swayChest + shift * 0.7;
    pelvis.elements[14] += p.swayHip + shift;
    {
      // the loin joins the back of the ribs to the front of the hips
      const front = P.set(0.1, 0.78, 0).applyMatrix4(chest).z,
        back = P.set(-0.18, 0.78, 0).applyMatrix4(pelvis).z;
      about(loin, -0.04, 0.78, 0, atan2(back - front, 0.28), (p.rollHip + p.rollChest) / 2 + tilt - shift * 1.6);
      loin.elements[14] += (front + back) / 2;
    }
    put(B.chest, chest, rest, now, p.pitch);
    put(B.pelvis, pelvis, hipRest, hipNow, p.pitch + p.hip);
    put(B.loin, loin, hipRest, hipNow, p.pitch + p.hip / 2);

    let turn = p.pitch,
      up = [rest, now, turn];
    const reach = chest.clone(),
      // the head turns first and the neck follows it
      [yaw, trail] = [look[0], look[2] ?? look[0]].map((v) => v + bend * 0.5 - (p.yawChest + bend * 0.22));
    ["neck1", "neck2", "neck3", "head"].forEach((name, i) => {
      const at = ap(J[name], ...up),
        part = i < 3 ? trail * [0.24, 0.24, 0.2][i] : yaw - trail * 0.68;
      turn += (i < 3 ? p.neck[i] : p.head) * rad + look[1] * [0.15, 0.2, 0.2, 0.45][i];
      // the neck leans, so a turned head also tips over a little
      reach.multiply(about(M, at[0], at[1], 0, part, i === 3 ? -yaw * 0.1 : trail * 0.05));
      put(B[name], reach, J[name], at, turn);
      up = [J[name], at, turn];
    });
    const jawAt = ap(J.jaw, ...up);
    put(B.jaw, T.copy(reach).multiply(about(M, jawAt[0], jawAt[1], 0, grind, 0)), J.jaw, jawAt, turn - chew);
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
    about(T, tailAt[0], tailAt[1], 0, 0, tail + p.wag);
    const tailTurn = p.pitch + p.hip + p.tail * rad - Math.abs(tail) * 0.35,
      tipAt = plus(rot(sub(J.tail2, J.tail), tailTurn), tailAt);
    put(B.tail, T.premultiply(pelvis), J.tail, tailAt, tailTurn);
    put(B.tail2, T.multiply(about(M, tipAt[0], tipAt[1], 0, 0, tip - tail + p.wagTip)), J.tail2, tipAt, tailTurn + p.tip * rad - Math.abs(tip) * 0.25);

    LEGS.forEach(([n, s], i) => {
      const fr = n[0] === "F",
        R = fr ? J.F : J.H,
        l = p.legs[i],
        load = cl(l.load + s * shift * 14),
        hoof = l.hoof + SINK * load,
        z = s * 0.077,
        root = fr ? ap(J.blade, rest, now, p.pitch) : ap(R[0], hipRest, hipNow, p.pitch + p.hip);
      if (fr) {
        // the shoulder blade slides and turns on the ribs: forward with the leg, and up when the leg carries weight
        const swung = p.pitch + l.dx * SWING;
        root[0] += l.dx * SLIDE;
        root[1] += 0.013 * (load - 0.45);
        put(B[s > 0 ? "bladeL" : "bladeR"], chest, J.blade, root, swung);
        const point = plus(root, rot(sub(R[0], J.blade), swung));
        [root[0], root[1]] = point;
      } else root[0] += l.dx * 0.07;
      P.set(root[0], root[1], z).applyMatrix4(fr ? chest : pelvis);
      const top = [P.x, P.y],
        toe = [R[4][0] + l.x, l.y + land[i]],
        out = z - s * l.in - P.z,
        fall = P.y - toe[1],
        splay = atan2(out, fall);
      toe[1] = P.y - hypot(out, fall);
      const fet = plus(toe, rot(sub(R[3], R[4]), hoof)),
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
      put(j + 3, leg, R[3], ft, hoof);
      P.set(R[4][0], R[4][1], z).applyMatrix4(X[j + 3]);
      // height is above the land under the hoof, for its shade
      hooves[row][i] = [P.x, P.y - land[i], P.z, P.y];
    });

    // how hard each muscle works, from the angles of the joints it moves and the weight on the leg
    const lean = (b) => atan2(data[(row * W + b * 3 + 1) * 4], data[(row * W + b * 3) * 4]),
      work = (m, v) => {
        const { a, c, out, slide } = FLEX[m % FLEX.length],
          o = (row * W + BONES.length * 3 + m) * 4,
          k = (v * slide) / hypot(c[0] - a[0], c[1] - a[1]);
        data.set([(a[0] - c[0]) * k, (a[1] - c[1]) * k, 0, v * out], o);
      };
    LEGS.forEach(([n, s], i) => {
      const l = p.legs[i],
        j = B[n + "1"],
        m = s > 0 ? 0 : FLEX.length,
        ahead = cl(l.dx / REACH, -1, 1),
        // weight taken early in the step, and pushed off late in it
        early = l.load * (0.6 + 0.4 * ahead),
        late = l.load * (0.6 - 0.4 * ahead),
        mid = lean(j + 1) - lean(j), // elbow or stifle
        low = lean(j + 2) - lean(j + 1); // knee or hock
      if (n[0] === "F") {
        work(m, 0.15 + 0.9 * ss(-0.1, 0.6, mid) + 0.3 * early);
        work(m + 1, 0.1 + 1.1 * early - 0.5 * ss(0, 0.7, mid));
        work(m + 2, 0.1 + 0.9 * ss(0.1, 1, -low) + 0.3 * l.load);
      } else {
        work(m + 3, 0.1 + 0.9 * early);
        work(m + 4, 0.1 + 0.6 * early + 0.8 * ss(0.05, 0.45, -mid));
        work(m + 5, 0.05 + 1.1 * late);
        work(m + 6, 0.1 + 0.9 * late + 0.3 * ss(0.3, 0.8, -low));
      }
    });
    data.set([0, 0, 0, 0.0025 * breath], (row * W + BONES.length * 3 + FLEX.length * 2) * 4);
    map.needsUpdate = true;
  };
  return { map, data, width: W, hooves, pose };
}

// What a deer pays attention to at one moment of its own clock. seen is the turn toward the camera. graze (head down),
// still and eat (chewing, head up or down) run from 0 to 1. Built from the clock alone, so each frame of the film can be drawn again.
const chance = (i, j) => {
    const v = sin(i * 127.1 + j * 311.7) * 43758.5453;
    return v - Math.floor(v);
  },
  pulse = (t, a, b, soft) => ss(a, a + soft, t) * (1 - ss(b - soft * 1.4, b, t)),
  // a slow walk between chance values from -1 to 1: it holds each one, then takes `soft` seconds to reach the next
  roam = (t, who, key, span, soft) => {
    const u = t / span + chance(who, key),
      n = Math.floor(u);
    return mix(chance(n, who * 17 + key), chance(n + 1, who * 17 + key), ss(1 - soft / span, 1, u - n)) * 2 - 1;
  };
// how far a grazing deer has its head up, from 0 to 1: a few seconds now and then, at its own times
export function lookUp(clock, who) {
  const span = 13 + 4 * chance(who, 5),
    u = clock / span + chance(who, 6),
    from = 4 + 4 * chance(who, Math.floor(u) + 200);
  return pulse((u % 1) * span, from, from + 5, 1.6);
}
// where a deer thinks the camera is. It follows a fast camera at its own pace, so the head never jumps
export const heed = (at, to, dt) => {
  if (at === undefined || !dt) return to;
  const by = Math.atan2(sin(to - at), cos(to - at)),
    next = at + cl(by, -0.9 * dt, 0.9 * dt);
  return Math.atan2(sin(next), cos(next));
};
export function mind(clock, who, seen, graze = 0, still = 0, eat = graze) {
  // one glance in each stretch of nine to twelve seconds
  const span = 9.5 + 2.2 * chance(who, 1),
    u = clock / span + chance(who, 2) * 0.6 + (who ? 0 : 0.28),
    n = Math.floor(u),
    t = (u - n) * span,
    from = 1.5 + 3 * chance(who, n + 10),
    until = from + 3 + 1.3 * chance(who, n + 40),
    quick = 0.75 + 0.5 * chance(who, n + 60), // no two turns take the same time
    turned = (late) => pulse(t - late, from, until, quick) * (1 - graze) * (1 - ss(1.8, 2.4, Math.abs(seen))),
    glance = turned(0),
    neck = turned(0.25),
    // a deer that has stopped looks up, eases, and looks up again
    alert = Math.max(glance, still * (who ? 0.5 + 0.5 * roam(clock, who, 7, 5.3 + who * 0.6, 1.1) : 0.8 + 0.2 * roam(clock, who, 7, 5.3, 1.1))),
    ears = [0, 1].map((e) => {
      const every = 2.9 + 0.5 * chance(who, e + 80),
        v = clock / every + e * 0.47 + who * 0.31,
        m = Math.floor(v),
        w = (v - m) * every,
        // an ear swings back to listen, and now and then flicks at a fly
        back = chance(m, e * 7 + who) > 0.45 ? pulse(w, 0.3, 2.2, 0.45) * (0.5 + 0.5 * chance(m, e + 90)) : 0,
        flick = chance(m, e * 5 + who + 50) > 0.6 ? pulse(w, 2.3, 2.62, 0.09) * 0.8 : 0;
      return back * (1 - 0.8 * alert) + flick - 0.28 * alert;
    }),
    // two or three flicks of the tail, the tip a moment behind the root
    every = 4.1 + 1.9 * chance(who, 71),
    flick = (late) => {
      const v = (clock - late) / every + who * 0.37,
        m = Math.floor(v);
      return chance(m, who + 70) > 0.5 ? pulse((v - m) * every, 0.5, 1.8, 0.35) * sin((clock - late) * (13 + 3 * chance(who, m + 72))) : 0;
    },
    tail = (late) => 0.36 * flick(late) + 0.05 * sin((clock - late) * 2.1 + who);
  const drift = (late) => (0.09 * sin((clock - late) * 0.61 + who * 2) + 0.05 * sin((clock - late) * 1.37 + who)) * (1 - graze * 0.7),
    way = cl(seen, -1.3, 1.3);
  // Chewing: bouts with a pause between them, the jaw opening to one side and closing to the other. Grazing, she tugs at
  // a tuft in the pause; standing, only some of the bouts are chewed.
  const bout = 5.6 + 1.6 * chance(who, 30),
    c = clock / bout + chance(who, 31),
    cn = Math.floor(c),
    ct = (c - cn) * bout,
    rest = 1.3 + 0.9 * chance(cn, who + 32),
    munch = pulse(ct, rest, bout, 0.3) * Math.max(eat, chance(cn, who + 33) > 0.45 ? 0.8 * still : 0),
    jaw = clock * 2 * PI * (1.45 + 0.2 * chance(who, 34)),
    tug = pulse(ct, 0.05, rest, 0.3) * graze;
  return {
    clock,
    idle: who ? 0 : REST * still,
    look: [
      way * glance + (1 - glance) * drift(0) + graze * 0.16 * roam(clock, who, 35, bout, 1.6),
      // the head dips as it swings round, then comes up to look with the nose still angled down
      (0.1 * alert - (0.3 * neck * (1 - neck) + 0.24 * neck) * Math.abs(way)) * (1 - graze) + tug * 0.05 * (1 - cos(clock * 8.5)) + graze * 0.03 * (1 + roam(clock, who, 36, bout * 0.7, 1.2)),
      way * neck + (1 - neck) * drift(0.25) + graze * 0.16 * roam(clock - 0.2, who, 35, bout, 1.6),
    ],
    ears,
    tail: tail(0),
    tip: 1.5 * tail(0.08),
    chew: 0.11 * munch * (0.5 - 0.5 * cos(jaw)) + 0.05 * tug * (0.5 - 0.5 * cos(clock * 8.5)),
    grind: 0.05 * munch * sin(jaw + 0.6),
    // a standing deer rests on one side, then the other
    shift: 0.02 * still * roam(clock, who, 37, 5.5 + 2.5 * chance(who, 38), 1.7),
    breath: sin(clock * (1.75 + 0.3 * chance(who, 39)) + who),
  };
}
