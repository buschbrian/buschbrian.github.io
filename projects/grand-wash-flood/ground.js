// The plants of both close views, and where each kind stands. Their places and heights come from the lidar. Which kind
// stands at each place, and all grass and low scrub, is drawn in.
import * as THREE from "three";
import { ash, bunch, extent, juniper, plantMaterial, portraitMesh, portraits, shrub } from "./plants.js";
import { rnd } from "./twigs.js";
const { min, max, hypot, floor, sin, cos } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  lerp = (a, b, t) => a + (b - a) * t,
  V3 = THREE.Vector3;
// soft random hills between 0 and 1
const hills = (x, y) => {
  const f = (a, b) => rnd(a, b, 3),
    i = floor(x),
    j = floor(y),
    u = x - i,
    v = y - j,
    s = u * u * (3 - 2 * u),
    t = v * v * (3 - 2 * v);
  return lerp(lerp(f(i, j), f(i + 1, j), s), lerp(f(i, j + 1), f(i + 1, j + 1), s), t);
};

// put copies of shapes down, in cells, so what is out of view is not drawn. f names the shape of each
const M = new THREE.Matrix4(),
  qt = new THREE.Quaternion(),
  up_ = new V3(0, 1, 0),
  V = new V3(),
  Z = new V3();
function scatter(S, height, size, forms, mat, list, cast) {
  const cells = new Map();
  for (const v of list) {
    const k = [v.f, floor(v.x / size), floor(v.y / size)].join();
    (cells.get(k) || cells.set(k, []).get(k)).push(v);
  }
  cells.forEach((l, key) => {
    const o = new THREE.InstancedMesh(forms[key.split(",")[0]], mat, l.length);
    l.forEach((v, i) => {
      o.setMatrixAt(i, M.compose(V.set(v.x, height(v.x, v.y) - v.dip, -v.y), qt.setFromAxisAngle(up_, v.r), Z.set(v.s, v.sy, v.s)));
      o.setColorAt(i, v.c);
    });
    o.castShadow = cast;
    o.receiveShadow = true;
    o.computeBoundingSphere();
    o.boundingSphere.radius += 2;
    S.add(o);
  });
}

// The park's plant pages place all of these in canyon bottoms, on slickrock or in mixed desert shrub, and call Apache
// plume "especially abundant in Grand Wash". Fremont cottonwood and pinyon are in the park, but no source puts them here
const TREES = [
    ["juniper", 1],
    ["juniper", 2],
    ["juniper", 3],
    ["juniper", 4],
    ["ash", 1],
    ["ash", 2],
  ],
  SHRUBS = [
    ["sage", 1],
    ["sage", 2],
    ["rabbit", 1],
    ["rabbit", 3],
    ["ephedra", 1],
    ["buffalo", 1],
    ["buffalo", 2],
    ["plume", 1],
    ["plume", 3],
    ["grass", 1],
  ],
  GRASS = 9,
  grown = new Map(),
  // every shape is made one unit tall, so its scale is the height the lidar measured
  grow = ([kind, seed], level) => {
    const k = kind + level + seed;
    if (!grown.has(k)) {
      const g =
          kind === "juniper"
            ? juniper(level, seed)
            : kind === "ash"
              ? ash(level, seed)
              : kind === "grass"
                ? bunch(max(1, level), seed)
                : shrub(kind, level, seed),
        t = 1 / extent(g).top;
      grown.set(k, g.scale(t, t, t));
    }
    return grown.get(k);
  },
  tone = (i, k, a, b, lo, hi) => new THREE.Color(a).lerp(new THREE.Color(b), rnd(i, k, 41)).multiplyScalar(lerp(lo, hi, rnd(i, k + 1, 41))),
  // ash keeps to the bottom of the canyon
  pickTree = (i, x, y, up) => (rnd(i, 1, 43) < (up < 3.2 ? 0.42 : 0.05) * (0.4 + 1.2 * hills(x * 0.05, y * 0.05)) ? 4 + floor(2 * rnd(i, 6, 43)) : floor(4 * rnd(i, 6, 43))),
  // low sandy ground grows sagebrush, rabbitbrush and plume. Rocky ground grows buffaloberry and ephedra. Kinds gather
  pickShrub = (i, x, y, up) => {
    const t = cl(0.62 * rnd(i, 2, 43) + 0.7 * (hills(x * 0.06 + 40, y * 0.06) - 0.5) + 0.19),
      share = up < 2.5 ? [0.27, 0.52, 0.57, 0.66, 1] : [0.26, 0.36, 0.44, 0.66, 1],
      two = rnd(i, 3, 43) < 0.5 ? 0 : 1;
    return [two, 2 + two, 4, 5 + two, 7 + two][share.findIndex((v) => t <= v)];
  },
  // spread is how wide it is against its height, so no two of a kind share an outline
  plant = (i, x, y, h, f, tree) => ({
    x,
    y,
    f,
    r: 6.28 * rnd(i, 4, 51),
    s: h * (tree ? 0.8 + 0.45 * rnd(i, 9, 43) : 0.6 + 0.45 * rnd(i, 9, 43)),
    sy: h,
    dip: tree ? 0.06 : 0.03,
    c: tree
      ? f > 3
        ? tone(i, 5, "#f0e6c8", "#fdf4de", 0.95, 1.25)
        : tone(i, 5, "#eee0b6", "#fff0ca", 1.6, 2.15)
      : f === GRASS
        ? tone(i, 8, "#f8dfb8", "#fff0d6", 1.6, 2.1)
        : tone(i, 8, "#eee0bf", "#fff3d8", 1.05, 1.45),
  }),
  blades = (k, x, y, a, b) => {
    const v = rnd(k, 3, 61);
    return { x, y, r: 6.28 * rnd(k, 4, 61), f: k % 2, s: a + b * v, sy: a + b * v, dip: 0, c: tone(k, 5, "#f8dfb8", "#fff0d6", 1.4, 1.85) };
  },
  stand = (S, height, size, level, mat, kinds, list, cast) => {
    const forms = {};
    for (const v of list) forms[v.f] ??= grow(kinds[v.f], level);
    scatter(S, height, size, forms, mat, list, cast);
  },
  skins = (sheet, wind, leaves, more = {}) => {
    const a = plantMaterial(sheet, { bark: 1, sway: 0.02, wind, ...more }),
      b = plantMaterial(sheet, { near: "1.2, 2.4", sway: 0.1, wind, ...more }),
      c = plantMaterial(sheet, { near: "0.5, 1.3", sway: 0.4, wind, ...more });
    leaves.push(a, b, c);
    return [a, b, c];
  };

// the trailhead. eyes are the viewpoints, reach how near a place looks from the closest of them. Gives back the shade that
// belongs on the ground under each plant: x, y, radius, depth
// flood is for plantMaterial, so that plants in the water lean with it
export function plantLot({ S, R, points, plan, box, sheet, leaves, wind, eyes, reach, hAt, hFar, slope, flood = null }) {
  const [rx0, rx1, ry0, ry1] = box,
    gx = rx1 - rx0,
    gy = ry1 - ry0,
    pic = (() => {
      const c = document.createElement("canvas");
      c.width = gx;
      c.height = gy;
      const q = c.getContext("2d", { willReadFrequently: true });
      q.drawImage(plan.image, 0, 0);
      return q.getImageData(0, 0, gx, gy).data;
    })(),
    at = (x, y, i) => pic[4 * (floor(cl(ry1 - y, 0, gy - 1)) * gx + floor(cl(x - rx0, 0, gx - 1))) + i],
    // height above the wash, no more than 8 m, and how worn the ground is by wheels and feet
    upAt = (x, y) => (x < rx0 ? 8 : at(x, y, 1) / 32),
    worn = (x, y) => (x < rx0 ? 0 : max(at(x, y, 0), at(x, y, 2)) / 255),
    height = (x, y) => (x < rx0 + 3 ? hFar(x, y) : hAt(x, y)),
    [bark, leaf, blade] = skins(sheet, wind, leaves, { flood }),
    trees = [[], [], []],
    low = [[], [], []],
    grass = [[], []],
    shade = [];
  points.forEach(([x, y, h], i) => {
    const d = reach(x, y),
      up = upAt(x, y),
      tree = h > 1.7;
    shade.push([x, y, tree ? h * 0.66 : h * 0.8 + 0.22, tree ? 0.72 : 0.52]);
    // keep the waterfall and the viewpoints clear
    if (
      hypot(x - 249, y - 90) < 9 ||
      hypot(x - 251, y - 107) < 8 ||
      (hypot(x - 246, y - 120) < 7 && h > 1) ||
      d < 1.2 ||
      (h < 1 && d > 175) ||
      (h < 1.6 && d > 260)
    )
      return;
    if (tree) trees[d < 6 ? 0 : d < 15 ? 1 : 2].push(plant(i, x, y, h, pickTree(i, x, y, up), 1));
    else low[d < 9 ? 0 : d < 15 ? 1 : 2].push(plant(i, x, y, h, pickShrub(i, x, y, up)));
  });
  // the lidar points stop at the edge of the detailed ground. On the slope past it, plants are placed by chance
  for (let k = 0; k < 900; k++) {
    const x = rx0 - 62 * rnd(k, 1, 63),
      y = 60 + 130 * rnd(k, 2, 63),
      u = rnd(k, 3, 63);
    if (hypot(x - eyes[0][0], y - eyes[0][1]) < 14 || hills(x * 0.09, y * 0.09) < 0.4) continue;
    if (u > 0.86) trees[2].push(plant(k, x, y, 1.8 + 2 * rnd(k, 4, 63), pickTree(k, x, y, 8), 1));
    else low[2].push(plant(k, x, y, 0.35 + 0.7 * rnd(k, 4, 63), u < 0.4 ? GRASS : pickShrub(k, x, y, 8)));
  }
  // growth too low for the lidar to tell from the ground: mostly bunch grass, with small scrub between
  for (let k = 0, m = 0; k < 170000 && m < 52000; k++) {
    const x = -258 + 603 * rnd(k, 1, 71),
      y = -60 + 380 * rnd(k, 2, 71),
      up = upAt(x, y);
    if (up < 0.9 || worn(x, y) > 0.15 || reach(x, y) < 3) continue;
    const thick = 0.5 + 0.28 * sin(x * 0.11 + 2 * sin(y * 0.07)) + 0.28 * sin(y * 0.13 + 2 * sin(x * 0.05));
    if (rnd(k, 3, 71) > thick * sm(0.7, 2.2, up) || slope(x, y) > 0.75) continue;
    m++;
    const f = rnd(k, 7, 71) < 0.74 ? GRASS : pickShrub(k, x, y, up),
      h = f === GRASS ? 0.3 + 0.45 * rnd(k, 4, 71) : 0.2 + 0.45 * rnd(k, 4, 71) ** 2;
    low[2].push(plant(k, x, y, h, f));
    if (h > 0.3) shade.push([x, y, h * 0.75, 0.32]);
  }
  for (let k = 0; k < 60000; k++) {
    const e = eyes[2],
      rr = 2 + 75 * rnd(k, 1, 61) ** 1.4,
      th = 6.2832 * rnd(k, 2, 61),
      x = e[0] + sin(th) * rr,
      y = e[1] + cos(th) * rr;
    if (slope(x, y) > 0.7 || worn(x, y) > 0.1 || upAt(x, y) < 0.45 || rnd(k, 6, 61) > 0.1 + 0.3 * hills(x * 0.2, y * 0.2)) continue;
    grass[rr < 9 ? 0 : 1].push(blades(k, x, y, 0.45, 0.7));
  }
  for (const l of [0, 1]) {
    stand(S, height, 60, l, bark, TREES, trees[l], true);
    stand(S, height, 60, l, leaf, SHRUBS, low[l], !l);
    scatter(S, height, 60, [bunch(l, 1), bunch(l, 2)], blade, grass[l], false);
  }
  for (const [kinds, bark, size, list] of [
    [TREES, 1, 320, trees[2]],
    [SHRUBS, 0, 160, low[2]],
  ]) {
    const forms = kinds.map((k) => grow(k, 0)),
      o = portraitMesh(
        portraits(R, forms, sheet, { bark, half: 1.02 * max(...forms.map((f) => extent(f).half)), size }),
        list.map((v) => ({ ...v, z: -v.y })),
        (x, z) => height(x, -z),
        { value: 1 },
        { flood, wind },
      );
    o.receiveShadow = false;
    o.renderOrder = 1;
    S.add(o);
  }
  return shade;
}

// inside the wash. eye is where the photo was taken, floorAt the lowest line of the wash near x, highest the peak of the flood.
// The loose grass keeps out of the flood's path, because grass here does not bend with the water
export function plantWash({ S, points, sheet, leaves, wind, eye, hN, slope, floorAt, highest, flood = null }) {
  const [bark, leaf, blade] = skins(sheet, wind, leaves, { flood }),
    upAt = (x, y) => hN(x, y) - floorAt(x)[2],
    trees = [[], [], []],
    low = [[], [], []],
    grass = [[], []];
  points.forEach(([x, y, h], i) => {
    const up = upAt(x, y),
      d = hypot(x - eye[0], y - eye[1]);
    if (up < 0.45 || d < 3.2 || slope(x, y) > 0.9) return;
    if (h > 1.9) {
      if (d < 130 || i % 2) trees[d < 24 ? 0 : d < 90 ? 1 : 2].push(plant(i, x, y, h, pickTree(i, x, y, up - 1), 1));
    } else low[d < 22 ? 0 : d < 80 ? 1 : 2].push(plant(i, x, y, h, pickShrub(i, x, y, up)));
  });
  for (let k = 0; k < 26000; k++) {
    const rr = 2 + 60 * rnd(k, 1, 61) ** 1.3,
      th = eye[3] + (rnd(k, 2, 61) - 0.5) * 2.7,
      x = eye[0] + sin(th) * rr,
      y = eye[1] + cos(th) * rr;
    if (upAt(x, y) < 0.6 || highest(x, y) > hN(x, y) + 0.1 || slope(x, y) > 0.8 || hills(x * 0.19 + 9, y * 0.19) < 0.58 + 0.12 * rnd(k, 6, 61)) continue;
    grass[rr < 11 ? 0 : 1].push(blades(k, x, y, 0.6, 1));
  }
  for (const l of [0, 1, 2]) {
    stand(S, hN, 26 * (1 + l), l, bark, TREES, trees[l], true);
    stand(S, hN, 26 * (1 + l), l, leaf, SHRUBS, low[l], l < 2);
  }
  for (const l of [0, 1]) scatter(S, hN, 26, [bunch(l, 1), bunch(l, 2)], blade, grass[l], false);
}

// the whole trail. Every plant has a picture, drawn from far off, in pieces of ground 128 m wide. The nearest ones are drawn as plants, and the
// set of those changes as the camera moves. land is from trail-land.js. flood is for plantMaterial, so plants in the water lean with it
export function plantTrail({ S, R, T, land, sheet, leaves, wind, flood, outside }) {
  const WITHIN = 24,
    skin = skins(sheet, wind, leaves, { flood, within: WITHIN }),
    kinds = [...TREES, ...SHRUBS],
    size = 128,
    chunks = new Map(),
    put = (v, tree) => {
      // dimmer where the walls hide the sky
      const s = land.skyAt(v.x, v.y);
      v.c.multiplyScalar(0.42 + 0.95 * s ** 0.8);
      // June growth is dull and dusty
      v.c.r *= 1.2;
      v.c.b *= 1.14;
      v.k = tree ? v.f : TREES.length + v.f;
      v.h0 = T.hAt(v.x, v.y);
      const i = floor((v.x - T.X0) / size),
        j = floor((T.Y1 - v.y) / size),
        c = chunks.get(j * 64 + i) || chunks.set(j * 64 + i, { x: T.X0 + (i + 0.5) * size, y: T.Y1 - (j + 0.5) * size, tree: [], low: [], tiles: new Set() }).get(j * 64 + i);
      (tree ? c.tree : c.low).push(v);
      c.tiles.add(T.slot[floor((T.Y1 - v.y) / T.T) * T.NX + floor((v.x - T.X0) / T.T)]);
    },
    way = (x, y) => T.line.near(x, y).off;
  land.plants.forEach(([x, y, h], i) => {
    if (outside(x, y) < 1) return;
    const up = land.upAt(x, y);
    // the flood keeps the bed of the wash clear, and people keep the trail clear
    if (up < 0.35 || (up < 0.8 && rnd(i, 1, 91) < 0.6)) return;
    const off = way(x, y);
    if (off < 1.6 || (h < 0.75 && off > 75) || (h < 1.1 && off > 170)) return;
    if (h > 1.8) put(plant(i, x, y, min(h, 5.6), pickTree(i, x, y, up), 1), 1);
    else put(plant(i, x, y, h, pickShrub(i, x, y, up)), 0);
  });
  // growth too low for the lidar to tell from the ground, mostly bunch grass, is placed by chance near the trail
  const L = T.J.line;
  for (let k = 0; k < 34000; k++) {
    const q = L[floor(rnd(k, 1, 93) * L.length)],
      r = 3 + 42 * rnd(k, 2, 93) ** 1.3,
      a = 6.2832 * rnd(k, 3, 93),
      x = q[0] + cos(a) * r,
      y = q[1] + sin(a) * r;
    if (outside(x, y) < 1) continue;
    const up = land.upAt(x, y);
    if (up < 0.5 || up > 12 || T.slopeAt(x, y) > 0.62 || rnd(k, 4, 93) > sm(0.4, 0.62, hills(x * 0.11, y * 0.11)) * sm(0.4, 1.4, up)) continue;
    const f = rnd(k, 5, 93) < 0.72 ? GRASS : pickShrub(k, x, y, up);
    put(plant(k, x, y, f === GRASS ? 0.3 + 0.4 * rnd(k, 6, 93) : 0.25 + 0.45 * rnd(k, 6, 93) ** 2, f), 0);
  }
  const height = (x, z) => T.hAt(x, -z),
    show = { value: 1 },
    looks = [
      [TREES, 1, 256, "tree"],
      [SHRUBS, 0, 160, "low"],
    ].map(([kinds, bark, px, name]) => {
      const forms = kinds.map((k) => grow(k, 0));
      return { name, skin: null, pics: portraits(R, forms, sheet, { bark, half: 1.02 * max(...forms.map((f) => extent(f).half)), size: px }) };
    });
  for (const c of chunks.values()) {
    c.all = [...c.tree, ...c.low];
    c.meshes = [];
    for (const l of looks) {
      const list = c[l.name];
      if (!list.length) continue;
      const o = portraitMesh(l.pics, list.map((v) => ({ ...v, z: -v.y })), height, show, { flood, wind, beyond: WITHIN, skin: l.skin });
      l.skin = o.material;
      o.renderOrder = 1;
      o.computeBoundingSphere();
      o.boundingSphere.radius += 6;
      o.frustumCulled = true;
      S.add(o);
      c.meshes.push(o);
    }
  }
  // room for the near ones, by kind and by how finely they are drawn
  const near = [0, 1].map((level) =>
    kinds.map((k, i) => {
      const o = new THREE.InstancedMesh(grow(k, level), i < TREES.length ? skin[0] : i === kinds.length - 1 ? skin[2] : skin[1], level ? 90 : 16);
      o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(o.count * 3), 3);
      o.room = o.count;
      o.count = 0;
      o.frustumCulled = false;
      S.add(o);
      return o;
    }),
  );
  let lx = 1e9,
    ly = 0,
    lz = 0;
  return {
    count: [...chunks.values()].reduce((n, c) => n + c.all.length, 0),
    // seen: which ground tiles show. high: the camera is off the trail, so all do
    step(cam, seen) {
      const x = cam.position.x,
        y = -cam.position.z,
        z = cam.position.y;
      for (const c of chunks.values()) {
        const d = hypot(max(0, Math.abs(c.x - x) - size / 2), max(0, Math.abs(c.y - y) - size / 2));
        c.d = d;
        let on = d < 60;
        if (!on && d < 1500) for (const t of c.tiles) if (seen(t)) { on = true; break; }
        for (const o of c.meshes) o.visible = on;
      }
      if (hypot(x - lx, y - ly, z - lz) < 0.7) return;
      lx = x;
      ly = y;
      lz = z;
      for (const l of near) for (const o of l) o.count = 0;
      for (const c of chunks.values()) {
        if (c.d > WITHIN + 2) continue;
        for (const v of c.all) {
          const d = hypot(v.x - x, v.y - y, v.h0 - z);
          if (d > WITHIN + 1.5) continue;
          let o = near[d < 9 ? 0 : 1][v.k];
          if (o.count >= o.room) o = near[1][v.k];
          if (o.count >= o.room) continue;
          o.setMatrixAt(o.count, M.compose(V.set(v.x, v.h0 - v.dip, -v.y), qt.setFromAxisAngle(up_, v.r), Z.set(v.s, v.sy, v.s)));
          o.setColorAt(o.count, v.c);
          o.count++;
        }
      }
      for (const l of near)
        for (const o of l)
          if (o.count) {
            o.instanceMatrix.needsUpdate = true;
            o.instanceColor.needsUpdate = true;
          }
    },
  };
}
