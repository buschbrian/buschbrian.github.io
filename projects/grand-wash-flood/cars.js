// Parked cars, drawn from scratch at real size: no make or model in particular. Meters, nose toward +x, wheels on y = 0.
import * as THREE from "three";
const V3 = THREE.Vector3;
const KIND = {
  // length, width, belt height, roof height, body outline, cabin outline (x along, y up)
  pickup: {
    L: 5.95,
    W: 2.04,
    r: 0.43,
    ax: [1.92, -1.8],
    body: [
      [-2.9, 0.56],
      [-2.92, 0.86],
      [-1.06, 0.88],
      [-1.04, 1.26],
      [1.02, 1.28],
      [1.4, 1.27],
      [2.62, 1.21],
      [2.86, 1.12],
      [2.95, 0.98],
      [2.97, 0.6],
      [2.9, 0.44],
      [-2.85, 0.44],
    ],
    cab: [
      [-1.04, 1.25],
      [-0.92, 1.8],
      [-0.72, 1.9],
      [-0.45, 1.95],
      [0.38, 1.95],
      [0.66, 1.88],
      [0.86, 1.76],
      [1.46, 1.26],
    ],
    bed: 1,
    post: [-0.1],
    seams: [-1.0, -0.06, 1.12],
  },
  suv: {
    L: 5.35,
    W: 2.02,
    r: 0.41,
    ax: [1.62, -1.52],
    body: [
      [-2.58, 0.56],
      [-2.62, 0.95],
      [-2.58, 1.2],
      [1.0, 1.22],
      [1.4, 1.21],
      [2.35, 1.13],
      [2.6, 1.02],
      [2.7, 0.88],
      [2.7, 0.56],
      [2.62, 0.42],
      [-2.52, 0.42],
    ],
    cab: [
      [-2.56, 1.19],
      [-2.42, 1.74],
      [-2.26, 1.86],
      [-2.0, 1.92],
      [0.12, 1.93],
      [0.42, 1.86],
      [0.64, 1.74],
      [1.34, 1.2],
    ],
    post: [-1.4, -0.32],
    rails: 1,
    seams: [-1.36, -0.28, 0.98],
  },
  car: {
    L: 4.62,
    W: 1.86,
    r: 0.35,
    ax: [1.38, -1.33],
    body: [
      [-2.22, 0.5],
      [-2.28, 0.8],
      [-2.18, 1.04],
      [0.75, 1.04],
      [1.1, 1.03],
      [1.95, 0.92],
      [2.18, 0.8],
      [2.29, 0.64],
      [2.28, 0.44],
      [2.2, 0.32],
      [-2.15, 0.32],
    ],
    cab: [
      [-2.12, 1.03],
      [-1.86, 1.38],
      [-1.58, 1.54],
      [-1.2, 1.62],
      [-0.1, 1.63],
      [0.18, 1.57],
      [0.4, 1.47],
      [1.12, 1.02],
    ],
    post: [-1.22, -0.3],
    seams: [-1.1, -0.26, 0.82],
  },
  van: {
    L: 5.9,
    W: 2.06,
    r: 0.37,
    ax: [1.85, -1.8],
    body: [
      [-2.92, 0.5],
      [-2.95, 1.2],
      [1.7, 1.22],
      [2.35, 1.16],
      [2.72, 1.0],
      [2.9, 0.8],
      [2.93, 0.52],
      [2.86, 0.36],
      [-2.88, 0.36],
    ],
    cab: [
      [-2.93, 1.19],
      [-2.9, 2.3],
      [-2.8, 2.5],
      [-2.6, 2.58],
      [0.92, 2.58],
      [1.16, 2.5],
      [1.34, 2.34],
      [2.16, 1.17],
    ],
    post: [-1.2, 0.25],
    seams: [-0.6, 0.3, 1.45],
  },
};
export function makeCar(kind, color, env) {
  const k = KIND[kind],
    P = [[], [], [], [], []],
    N = [[], [], [], [], []],
    g = new THREE.Group(); // paint, glass, dark parts
  const tri = (m, a, b, c, n) => {
    const q = n || new V3().subVectors(b, a).cross(new V3().subVectors(c, a)).normalize();
    for (const v of [a, b, c]) {
      P[m].push(v.x, v.y, v.z);
      N[m].push(q.x, q.y, q.z);
    }
  };
  const quad = (m, a, b, c, d) => {
    tri(m, a, b, c);
    tri(m, a, c, d);
  };
  const top_ = Math.max(...k.cab.map((q) => q[1]));
  // walls lean in with height, so the sides catch light like pressed steel
  const half = (y, cab) =>
    cab
      ? k.W / 2 - 0.05 - (y - k.cab[0][1]) * 0.2 - 0.16 * Math.max(0, (y - top_ + 0.13) / 0.13) ** 2
      : k.W / 2 - 0.12 * Math.max(0, 0.75 - y) - 0.16 * Math.max(0, y - 0.85);
  const shell = (line, cab, m) => {
    const n = line.length,
      sh = new THREE.Shape(line.map((q) => new THREE.Vector2(...q))),
      hole = [];
    const f = THREE.ShapeUtils.triangulateShape(
      line.map((q) => new THREE.Vector2(...q)),
      hole,
    );
    for (const s of [1, -1]) {
      for (const [a, b, c] of f) {
        const v = [a, b, c].map((i) => new V3(line[i][0], line[i][1], s * half(line[i][1], cab)));
        const t = new V3().subVectors(v[1], v[0]).cross(new V3().subVectors(v[2], v[0]));
        t.z * s > 0 ? tri(m, ...v) : tri(m, v[0], v[2], v[1]);
      }
    }
    const mid = new V3();
    line.forEach((q) => {
      mid.x += q[0] / n;
      mid.y += q[1] / n;
    });
    for (let i = 0; i < n; i++) {
      const a = line[i],
        b = line[(i + 1) % n],
        v = [
          new V3(a[0], a[1], half(a[1], cab)),
          new V3(b[0], b[1], half(b[1], cab)),
          new V3(b[0], b[1], -half(b[1], cab)),
          new V3(a[0], a[1], -half(a[1], cab)),
        ],
        t = new V3().subVectors(v[1], v[0]).cross(new V3().subVectors(v[2], v[0]));
      const out = new V3((a[0] + b[0]) / 2 - mid.x, (a[1] + b[1]) / 2 - mid.y, 0);
      t.dot(out) > 0 ? quad(m, ...v) : quad(m, v[3], v[2], v[1], v[0]);
    }
  };
  shell(k.body, false, 0);
  shell(k.cab, true, 0);
  // side windows, cut by posts, then the front and back glass
  const c = k.cab,
    y0 = c[0][1] + 0.07,
    y1 = Math.max(...c.map((q) => q[1])) - 0.13,
    xAt = (y, front) => {
      const m_ = c.findIndex((q) => q[1] === top_),
        l = front ? c.slice(m_) : c.slice(0, m_ + 1);
      for (let i = 0; i < l.length - 1; i++) {
        const [a, b] = [l[i], l[i + 1]],
          lo = Math.min(a[1], b[1]),
          hi = Math.max(a[1], b[1]);
        if (y >= lo && y <= hi) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
      }
      return front ? l[0][0] : l.at(-1)[0];
    };
  const van = kind === "van",
    posts = [null, ...k.post, null];
  for (const s of [1, -1])
    for (let i = 0; i < posts.length - 1; i++) {
      if (van && i === 0) continue;
      const lo = i ? [posts[i] + 0.05, posts[i] + 0.05] : [xAt(y0, false) + 0.12, xAt(y1, false) + 0.1],
        hi =
          i < posts.length - 2
            ? [posts[i + 1] - 0.05, posts[i + 1] - 0.05]
            : [xAt(y0, true) - 0.16, xAt(y1, true) - 0.08],
        z = (y) => s * (half(y, true) + 0.012),
        yb = van ? y0 + 0.15 : y0,
        v = [new V3(lo[0], yb, z(yb)), new V3(hi[0], yb, z(yb)), new V3(hi[1], y1, z(y1)), new V3(lo[1], y1, z(y1))];
      s > 0 ? quad(1, ...v) : quad(1, v[3], v[2], v[1], v[0]);
    }
  for (const f of [true, false]) {
    const e = f ? 0.014 : -0.014,
      w = (y) => half(y, true) - 0.1,
      v = [
        new V3(xAt(y0, f) + e, y0, w(y0)),
        new V3(xAt(y0, f) + e, y0, -w(y0)),
        new V3(xAt(y1, f) + e, y1 + 0.02, -w(y1)),
        new V3(xAt(y1, f) + e, y1 + 0.02, w(y1)),
      ];
    f ? quad(1, ...v) : quad(1, v[3], v[2], v[1], v[0]);
  }
  const box = (m, x, y, z, a, b, d) => {
    const q = new THREE.BoxGeometry(a, b, d).toNonIndexed().translate(x, y, z);
    P[m].push(...q.attributes.position.array);
    N[m].push(...q.attributes.normal.array);
  };
  if (k.bed) {
    box(2, -1.98, 1.235, 0, 1.8, 0.03, k.W - 0.24);
    for (const s of [1, -1]) box(0, -1.98, 1.07, s * (k.W / 2 - 0.085), 1.84, 0.4, 0.11);
    box(0, -2.88, 1.06, 0, 0.08, 0.42, k.W - 0.16);
  }
  // door seams, sills, roof rails and tail lights
  for (const s of [1, -1]) {
    for (const x of k.seams) box(2, x, 0.86, s * (k.W / 2 - 0.02), 0.018, 0.62, 0.03);
    box(2, 0, k.r + 0.02, s * (k.W / 2 - 0.06), k.ax[0] - k.ax[1] - 2 * k.r - 0.1, 0.13, 0.1);
    for (const x of k.seams.slice(0, 2)) box(2, x + 0.16, 1.03, s * (k.W / 2 - 0.02), 0.17, 0.03, 0.05);
    if (k.rails) box(2, -0.95, top_ + 0.03, s * (k.W / 2 - 0.3), 2.2, 0.035, 0.04);
  }
  const nose = Math.max(...k.body.map((q) => q[0])),
    tail = Math.min(...k.body.map((q) => q[0]));
  box(2, nose - 0.03, k.r + 0.1, 0, 0.14, 0.2, k.W * 0.92);
  box(2, tail + 0.03, k.r + 0.1, 0, 0.14, 0.18, k.W * 0.92);
  box(2, nose - 0.055, k.r + 0.42, 0, 0.14, 0.24, k.W * 0.56);
  for (const s of [1, -1])
    box(3, tail + 0.04, k.body[1][1] + (k.bed ? 0.18 : 0.0), s * (k.W / 2 - 0.11), 0.12, 0.26, 0.13);
  for (const s of [1, -1]) {
    box(4, nose - 0.1, k.r + 0.47, s * k.W * 0.375, 0.16, 0.13, 0.36);
    box(2, (k.cab.at(-1)[0] + k.cab.at(-2)[0]) / 2 - 0.1, k.cab[0][1] + 0.16, s * (k.W / 2 + 0.06), 0.12, 0.16, 0.2);
  }
  // wheels and the dark arches over them
  for (const x of k.ax)
    for (const s of [1, -1]) {
      const w = new THREE.CylinderGeometry(k.r, k.r, 0.26, 20)
        .toNonIndexed()
        .rotateX(Math.PI / 2)
        .translate(x, k.r, s * (k.W / 2 - 0.15));
      P[2].push(...w.attributes.position.array);
      N[2].push(...w.attributes.normal.array);
      const a = new THREE.CylinderGeometry(k.r + 0.09, k.r + 0.09, 0.05, 22)
        .toNonIndexed()
        .rotateX(Math.PI / 2)
        .translate(x, k.r + 0.03, s * (k.W / 2 - 0.035));
      P[2].push(...a.attributes.position.array);
      N[2].push(...a.attributes.normal.array);
      const h = new THREE.CylinderGeometry(k.r * 0.58, k.r * 0.58, 0.04, 14)
        .toNonIndexed()
        .rotateX(Math.PI / 2)
        .translate(x, k.r, s * (k.W / 2 - 0.005));
      P[4].push(...h.attributes.position.array);
      N[4].push(...h.attributes.normal.array);
    }
  const mats = [
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      side: THREE.DoubleSide,
    }),
    new THREE.MeshStandardMaterial({ color: "#10161a", roughness: 0.12, metalness: 0.1, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: "#191a1b", roughness: 0.8, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: "#7a1712", roughness: 0.3 }),
    new THREE.MeshStandardMaterial({ color: "#a9adb0", roughness: 0.28, metalness: 0.5 }),
  ];
  g.userData.mats = mats;
  if (env) for (const m of mats) m.envMap = env;
  P.forEach((p, i) => {
    const b = new THREE.BufferGeometry();
    b.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    b.setAttribute("normal", new THREE.Float32BufferAttribute(N[i], 3));
    const o = new THREE.Mesh(b, mats[i]);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  });
  return g;
}
