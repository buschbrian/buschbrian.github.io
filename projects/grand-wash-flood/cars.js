// Parked cars, drawn from scratch at real size: no make or model in particular. Meters, nose toward +x, wheels on y = 0.
// Each body is a skin stretched over cross sections from tail to nose, so doors, hood and roof curve into each other and
// the wheel openings are cut from the sides. Red dust lies on the lower body.
import * as THREE from "three";
const { min, max, abs, sqrt, hypot, sin, cos, PI, sign } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  ss = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  V3 = THREE.Vector3,
  // a soft line through points sorted by x
  line = (pts) => (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++)
      if (x <= pts[i][0]) return mix(pts[i - 1][1], pts[i][1], ss(pts[i - 1][0], pts[i][0], x) * 0.5 + (0.5 * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]));
    return pts.at(-1)[1];
  };
// W is half the width, r the wheel, ax the axles, sill the lower edge. belt is the line under the windows and over the hood.
// cab lists the foot of the back glass, the back and front of the roof, and the foot of the windshield. post are the pillars
// between side windows, doors where the seams run, bed the inside of a pickup's bed
const KIND = {
  pickup: {
    W: 1.0, r: 0.41, ax: [-1.82, 1.9], sill: 0.5, tail: -2.92, nose: 2.92,
    belt: line([[-2.92, 1.24], [-1.1, 1.25], [1.2, 1.24], [2.2, 1.2], [2.7, 1.13], [2.92, 1.0]]),
    cab: [-1.02, -0.82, 0.42, 1.36], roof: 1.92, post: [-0.12], doors: [-0.95, -0.1, 0.98], bed: [-2.82, -1.14], lamp: 1.02,
  },
  suv: {
    W: 0.99, r: 0.4, ax: [-1.52, 1.52], sill: 0.45, tail: -2.52, nose: 2.52,
    belt: line([[-2.52, 1.12], [-2.3, 1.18], [1.0, 1.16], [1.8, 1.12], [2.3, 1.03], [2.52, 0.9]]),
    cab: [-2.46, -2.18, 0.2, 1.16], roof: 1.86, post: [-1.36, -0.3], doors: [-1.25, -0.28, 0.76], rails: 1, lamp: 0.93,
  },
  car: {
    W: 0.91, r: 0.335, ax: [-1.35, 1.38], sill: 0.32, tail: -2.28, nose: 2.32,
    belt: line([[-2.28, 0.92], [-2.0, 1.0], [0.8, 0.96], [1.6, 0.88], [2.1, 0.77], [2.32, 0.64]]),
    cab: [-1.9, -0.95, 0.12, 1.12], roof: 1.46, post: [-0.34], doors: [-1.12, -0.3, 0.72], lamp: 0.68,
  },
  van: {
    W: 0.98, r: 0.36, ax: [-1.75, 1.85], sill: 0.4, tail: -2.88, nose: 2.86,
    belt: line([[-2.88, 1.22], [1.7, 1.2], [2.3, 1.12], [2.7, 0.98], [2.86, 0.82]]),
    cab: [-2.86, -2.78, 1.05, 2.12], roof: 2.42, post: [0.12], doors: [-0.75, 0.2, 1.28], blind: 0.1, lamp: 0.86,
  },
};
const PAINT = 0,
  GLASS = 1,
  DARK = 2,
  SHINE = 3,
  DUST = new THREE.Color("#8f5a44");
const SKINS = [
  new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.55, clearcoatRoughness: 0.22, side: THREE.DoubleSide }),
  // the glass mirrors the canyon, and tints what little shows of the inside
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.07, metalness: 0.55, side: THREE.DoubleSide }),
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }),
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.45, side: THREE.DoubleSide }),
];

// the dark patch under a car: deepest between the wheels and at each tire, gone a hand past the sills
let patch;
const under = () => {
  if (patch) return patch;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const q = c.getContext("2d"),
    d = q.createImageData(256, 128);
  for (let i = 0; i < 256 * 128; i++) {
    const x = ((i % 256) + 0.5) / 128 - 1,
      y = (((i / 256) | 0) + 0.5) / 64 - 1,
      e = hypot(max(0, abs(x) - 0.62), max(0, abs(y) - 0.42) * 0.62) / 0.34,
      t = Math.exp(-(((abs(x) - 0.55) / 0.13) ** 2) - ((abs(y) - 0.6) / 0.2) ** 2);
    d.data[i * 4 + 3] = 255 * min(0.86, 0.72 * (1 - ss(0, 1, e)) + 0.5 * t) * (1 - ss(0.86, 1, max(abs(x), abs(y))));
  }
  q.putImageData(d, 0, 0);
  return (patch = new THREE.MeshBasicMaterial({ color: "#120806", map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
};

export function makeCar(kind, color, env) {
  const k = KIND[kind],
    out = SKINS.map(() => ({ p: [], n: [], c: [] })),
    paint = new THREE.Color(color),
    black = new THREE.Color("#17181a"),
    glass = new THREE.Color("#39434a"),
    tmp = new THREE.Color(),
    // dust thins upward and gathers behind the wheels
    dusty = (c, x, y) => {
      const wheel = max(...k.ax.map((a) => Math.exp(-(((x - a + 0.35) / 0.55) ** 2))));
      return tmp.copy(c).lerp(DUST, cl(0.62 * (1 - ss(k.sill - 0.05, k.sill + 0.42 + 0.22 * wheel, y)) + 0.05));
    },
    push = (m, v, n, c) => {
      out[m].p.push(v.x, v.y, v.z);
      out[m].n.push(n.x, n.y, n.z);
      out[m].c.push(c.r, c.g, c.b);
    },
    [c0, c1, c2, c3] = k.cab,
    // the roof line: it rises over the back glass, runs nearly level, and falls down the windshield
    top = (x) => {
      const b = k.belt(x);
      if (x <= c0 || x >= c3) return b;
      const crown = k.roof - 0.05 * ((x - (c1 + c2) / 2) / ((c2 - c1) / 2 + 0.3)) ** 2;
      return x < c1 ? mix(b, crown, ((x - c0) / (c1 - c0)) ** 0.85) : x > c2 ? mix(b, crown, ((c3 - x) / (c3 - c2)) ** 0.88) : crown;
    },
    // half the width at x: the nose and tail curve in
    half = (x) => k.W * (1 - 0.14 * ss(k.nose - 0.75, k.nose, x) ** 1.6 - 0.07 * ss(k.tail + 0.4, k.tail, x)),
    arch = k.r + 0.075,
    lower = (x) => {
      let y = k.sill + 0.1 * ss(k.nose - 0.5, k.nose, x);
      for (const a of k.ax) if (abs(x - a) < arch) y = max(y, k.r + sqrt(arch * arch - (x - a) ** 2));
      return y;
    },
    inBed = (x) => k.bed && x > k.bed[0] && x < k.bed[1];
  // stations along the car, close together where the shape turns. A pair a hair apart makes a sharp step
  const at = new Set([k.tail, k.tail + 0.05, k.tail + 0.16, c0, c1, c2, c3, k.nose - 0.05, k.nose - 0.14, k.nose - 0.3, k.nose]);
  for (const a of k.ax) for (let i = 0; i <= 12; i++) at.add(a - arch * cos((i / 12) * PI));
  for (const p of k.post) for (const s of [-0.045, 0.045]) at.add(p + s);
  if (k.bed) for (const b of k.bed) for (const s of [-0.004, 0.004]) at.add(b + s);
  for (let x = k.tail; x < k.nose; x += 0.24) at.add(x);
  for (const [a, b] of [[c0, c1], [c2, c3]]) for (let i = 1; i < 5; i++) at.add(mix(a, b, i / 5));
  const X = [...at].filter((x) => x >= k.tail && x <= k.nose).sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 0.003),
    // one cross section from the lower edge to the middle of the top
    section = (x) => {
      const w = half(x),
        lo = lower(x),
        b = max(lo + 0.05, k.belt(x)),
        t = top(x),
        up = t - b,
        lean = 0.17 * up + 0.02;
      const side = [
        [w - 0.045, lo],
        [w - 0.008, mix(lo, b, 0.14)],
        [w + 0.006, mix(lo, b, 0.45)],
        [w - 0.004, mix(lo, b, 0.72)],
        [w - 0.012, mix(lo, b, 0.93)],
        [w - 0.045, b],
      ];
      if (inBed(x)) {
        const f = 0.74;
        return [...side, [w - 0.1, b], [w - 0.115, mix(b, f, 0.5)], [w - 0.12, f], [w * 0.4, f], [0, f]];
      }
      return up > 0.004
        ? [...side, [w - 0.07, b + 0.035 * cl(up * 8)], [w - 0.07 - lean, t - 0.075 * cl(up * 3)], [w - 0.13 - lean, t - 0.02 * cl(up * 6)], [(w - lean) * 0.5, t + 0.012], [0, t + 0.018]]
        : [...side, [w - 0.11, b + 0.012], [w - 0.24, b + 0.02], [w * 0.55, b + 0.034], [w * 0.3, b + 0.042], [0, b + 0.044]];
    },
    G = X.map(section),
    K = G[0].length,
    faces = [];
  const face = (m, c, q) => {
    const n = new V3().subVectors(q[2], q[0]).cross(new V3().subVectors(q[3], q[1]));
    if (n.length() > 1e-9) faces.push({ m, c, q, n });
  };
  for (let i = 0; i < X.length - 1; i++)
    for (let j = 0; j < K - 1; j++) {
      const x = (X[i] + X[i + 1]) / 2,
        tall = top(x) - k.belt(x),
        bed = inBed(X[i]) || inBed(X[i + 1]),
        step = X[i + 1] - X[i] < 0.02;
      let m = PAINT;
      if (bed && j > 5) m = DARK;
      else if (j === 6 && tall > 0.09 && !bed) {
        // side windows, between the pillars
        const back = c0 + 0.16 + 0.12 * (c1 - c0),
          clear = k.post.every((p) => abs(x - p) > 0.046);
        if (clear && x > (k.blind ?? back) && x < c3 - 0.2 && x > back) m = GLASS;
      } else if (j > 7 && !bed && ((x > c2 + 0.03 && x < c3 - 0.03) || (x > c0 + 0.02 && x < c1 - 0.02 && !k.blind))) m = GLASS;
      if (step && k.bed && x > k.bed[0] + 0.1 && j > 7) m = PAINT;
      for (const s of [1, -1]) {
        const v = (a, b) => new V3(X[a], G[a][b][1], s * G[a][b][0]),
          q = [v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)];
        face(m, m === GLASS ? glass : m === DARK ? black : paint, s > 0 ? q : q.reverse());
      }
    }
  // the flat ends
  for (const [i, way] of [[0, -1], [X.length - 1, 1]])
    for (let j = 0; j < K - 1; j++) {
      const a = G[i][j],
        b = G[i][j + 1],
        q = [new V3(X[i], a[1], a[0]), new V3(X[i], a[1], -a[0]), new V3(X[i], b[1], -b[0]), new V3(X[i], b[1], b[0])];
      face(PAINT, paint, way > 0 ? q : q.reverse());
    }
  // light rounds a corner only where two faces nearly agree, so folds stay crisp and panels stay smooth
  {
    const near = new Map(),
      key = (v) => [v.x, v.y, v.z].map((e) => Math.round(e * 2000)).join();
    for (const f of faces) for (const v of f.q) (near.get(key(v)) || near.set(key(v), []).get(key(v))).push(f);
    for (const f of faces) {
      const u = f.n.clone().normalize(),
        N = f.q.map((v) => {
          const s = new V3();
          for (const g of near.get(key(v))) if (g.n.dot(u) > 0.78 * g.n.length()) s.add(g.n);
          return s.normalize();
        });
      for (const i of [0, 1, 2, 0, 2, 3]) push(f.m, f.q[i], N[i], f.m === GLASS ? f.c : dusty(f.c, f.q[i].x, f.q[i].y));
    }
  }
  const add = (m, geo, c, dust = 0) => {
      const q = geo.index ? geo.toNonIndexed() : geo,
        p = q.attributes.position,
        n = q.attributes.normal,
        col = new THREE.Color(c);
      for (let i = 0; i < p.count; i++) {
        const v = new V3().fromBufferAttribute(p, i);
        push(m, v, new V3().fromBufferAttribute(n, i), dust ? tmp.copy(col).lerp(DUST, dust) : dusty(col, v.x, v.y));
      }
    },
    box = (m, c, x, y, z, a, b, d, turn = 0) => add(m, new THREE.BoxGeometry(a, b, d).rotateY(turn).translate(x, y, z), c),
    // the skin of the side at x and y, to lay seams and handles on
    side = (x, y) => {
      const s = section(x);
      for (let j = 1; j < 6; j++) if (y <= s[j][1]) return mix(s[j - 1][0], s[j][0], cl((y - s[j - 1][1]) / (s[j][1] - s[j - 1][1])));
      return s[5][0];
    },
    w = half(k.nose),
    pale = "#c9cccd",
    truck = kind === "pickup" || kind === "suv";
  for (const s of [1, -1]) {
    // door seams, handles, sill and rub strip
    for (const x of k.doors) {
      const lo = max(lower(x), k.sill) + 0.06,
        hi = k.belt(x) - 0.02;
      for (let i = 0; i < 5; i++) {
        const a = mix(lo, hi, i / 5),
          b = mix(lo, hi, (i + 1) / 5);
        box(DARK, "#0c0c0d", x, (a + b) / 2, s * side(x, (a + b) / 2), 0.011, b - a + 0.004, 0.014);
      }
    }
    for (const x of k.doors.slice(0, 2)) box(kind === "car" ? PAINT : DARK, kind === "car" ? color : "#1b1c1e", x + 0.2, k.belt(x) - 0.13, s * (side(x + 0.2, k.belt(x) - 0.13) + 0.012), 0.17, 0.032, 0.035);
    box(DARK, "#1d1e20", (k.ax[0] + k.ax[1]) / 2, k.sill - 0.005, s * (k.W - 0.075), k.ax[1] - k.ax[0] - 2 * arch - 0.04, 0.09, 0.09);
    // mirrors on short arms
    {
      const x = c3 - 0.42,
        y = k.belt(x) + 0.13;
      const shell = new THREE.SphereGeometry(1, 12, 8),
        p = shell.attributes.position;
      for (let i = 0; i < p.count * 3; i++) p.array[i] = sign(p.array[i]) * abs(p.array[i]) ** 0.55;
      shell.computeVertexNormals();
      add(kind === "pickup" ? DARK : PAINT, shell.scale(0.06, 0.088, 0.115).translate(x, y, s * (k.W + 0.13)), kind === "pickup" ? "#202224" : color);
      box(DARK, "#202224", x, y - 0.06, s * (k.W + 0.01), 0.05, 0.04, 0.14);
      box(SHINE, "#8f989d", x - 0.058, y, s * (k.W + 0.13), 0.012, 0.13, 0.17);
    }
    // head and tail lamps wrap the corners
    const tall = truck ? 0.21 : 0.15;
    box(DARK, "#1a1c1e", k.nose - 0.05, k.lamp, s * (w - 0.17), 0.12, tall, 0.4, s * 0.16);
    box(SHINE, "#8e979c", k.nose - 0.043, k.lamp, s * (w - 0.18), 0.12, tall - 0.05, 0.33, s * 0.16);
    add(SHINE, new THREE.SphereGeometry(tall * 0.3, 10, 6).scale(0.4, 1, 1).translate(k.nose + 0.022, k.lamp, s * (w - 0.24)), "#f1f4f4");
    box(SHINE, "#b9742c", k.nose - 0.16, k.lamp, s * (side(k.nose - 0.16, k.lamp) - 0.012), 0.16, tall * 0.6, 0.04, s * 0.14);
    const t = half(k.tail);
    if (kind === "car") box(SHINE, "#8e1712", k.tail + 0.03, 0.78, s * (t - 0.2), 0.09, 0.14, 0.38, -s * 0.1);
    else box(SHINE, "#8e1712", k.tail + 0.03, kind === "van" ? 1.25 : 1.0, s * (t - 0.055), 0.1, kind === "van" ? 0.5 : 0.36, 0.12);
    if (k.rails) {
      const z = s * (k.W - 0.29);
      add(DARK, new THREE.CylinderGeometry(0.018, 0.018, c2 - c1 - 0.3, 6).rotateZ(PI / 2).translate((c1 + c2) / 2, k.roof + 0.055, z), "#26282a");
      for (const x of [c1 + 0.2, (c1 + c2) / 2, c2 - 0.2]) box(DARK, "#26282a", x, k.roof + 0.025, z, 0.07, 0.06, 0.03);
    }
  }
  // grille, bumpers, plates and wipers
  const g0 = k.lamp + (truck ? 0 : -0.07);
  box(DARK, "#101112", k.nose - 0.02, g0, 0, 0.07, truck ? 0.24 : 0.13, 2 * w - 0.74);
  for (let i = 0; i < 3; i++) box(SHINE, truck ? pale : "#5b6063", k.nose + 0.018, g0 + (i - 1) * (truck ? 0.075 : 0.042), 0, 0.02, 0.018, 2 * w - 0.8);
  const bump = truck && kind === "pickup" ? [SHINE, "#a9adaf"] : [PAINT, color],
    yb = k.sill + 0.1;
  add(bump[0], new THREE.CapsuleGeometry(0.115, 2 * w - 0.34, 3, 8).rotateX(PI / 2).scale(0.8, 1.05, 1).translate(k.nose - 0.02, yb, 0), bump[1]);
  add(bump[0], new THREE.CapsuleGeometry(0.105, 2 * half(k.tail) - 0.32, 3, 8).rotateX(PI / 2).scale(0.8, 1, 1).translate(k.tail + 0.01, yb, 0), bump[1]);
  box(DARK, "#141516", k.nose - 0.03, yb - 0.13, 0, 0.1, 0.1, 2 * w - 0.3);
  box(SHINE, "#d9d9d2", k.tail - (kind === "pickup" ? 0.09 : 0.012), kind === "pickup" ? yb : 0.86, 0, 0.014, 0.15, 0.3);
  for (const z of [-0.35, 0.3]) add(DARK, new THREE.BoxGeometry(0.02, 0.012, 0.56).rotateY(0.12).translate(c3 - 0.1, k.belt(c3 - 0.1) + 0.075, z), "#0d0d0e");
  if (kind === "pickup") box(DARK, "#0e0e0f", k.tail - 0.006, 1.13, 0, 0.02, 0.05, 0.26);
  if (kind === "van") box(DARK, "#0c0c0d", k.tail - 0.004, 1.45, 0, 0.012, 1.7, 0.016);
  // underside and wheel wells, so no daylight shows through the openings
  box(DARK, "#0b0b0c", (k.tail + k.nose) / 2, k.sill + 0.12, 0, k.nose - k.tail - 0.5, 0.16, 2 * k.W - 0.62);
  const tire = new THREE.LatheGeometry(
      [[0.6, -0.1], [0.72, -0.118], [0.9, -0.118], [0.97, -0.1], [1, -0.06], [1, 0.06], [0.97, 0.1], [0.9, 0.118], [0.72, 0.118], [0.6, 0.1]].map(([r, y]) => new THREE.Vector2(r * k.r, y)),
      26,
    ),
    rim = new THREE.LatheGeometry([[0.03, 0.035], [0.12, 0.05], [0.2, 0.03], [0.52, 0.012], [0.6, 0.075], [0.66, 0.1], [0.67, 0.07]].map(([r, y]) => new THREE.Vector2(r * k.r, y)), 26);
  for (const x of k.ax)
    for (const s of [1, -1]) {
      const z = s * (k.W - 0.135),
        spin = x * 2.3 + s,
        fit = (g) => g.rotateX((s * PI) / 2).translate(x, k.r, z);
      add(DARK, fit(tire.clone()), "#1b1b1b", 0.06);
      add(SHINE, fit(rim.clone()), kind === "van" ? "#8d9192" : "#9a9fa2", 0.1);
      // gaps between the spokes
      for (let i = 0; i < 6; i++) {
        const a = spin + (i / 6) * 2 * PI,
          g = new THREE.CylinderGeometry(0.075 * k.r + 0.012, 0.04 * k.r, 0.024, 6).scale(1, 1, 1.7).translate(0, 0.02, 0.38 * k.r).rotateY(a);
        add(DARK, fit(g), "#0d0d0e", 0.05);
      }
      add(DARK, new THREE.CylinderGeometry(arch, arch, 0.34, 20, 1, true, -PI / 2, PI).rotateX(-PI / 2).translate(x, k.r, s * (k.W - 0.225)), "#0a0a0b", 0.03);
    }
  const o = new THREE.Group();
  o.userData.mats = SKINS;
  if (env) for (const m of SKINS) m.envMap = env;
  out.forEach((d, i) => {
    const b = new THREE.BufferGeometry();
    b.setAttribute("position", new THREE.Float32BufferAttribute(d.p, 3));
    b.setAttribute("normal", new THREE.Float32BufferAttribute(d.n, 3));
    b.setAttribute("color", new THREE.Float32BufferAttribute(d.c, 3));
    const m = new THREE.Mesh(b, SKINS[i]);
    m.castShadow = i !== SHINE;
    m.receiveShadow = true;
    o.add(m);
  });
  // it lies just over the ground: the wheels are set 3 cm into it
  const g = new THREE.PlaneGeometry((k.nose - k.tail) * 1.16, 2 * k.W * 1.42).rotateX(-PI / 2).translate((k.nose + k.tail) / 2, 0.055, 0),
    shade = new THREE.Mesh(g, under());
  shade.renderOrder = 1;
  o.add(shade);
  return o;
}
