// Trees and shrubs along the river and Pine Creek. pipeline/plants.py finds their places, heights and widths in the lidar and guesses the
// kind. The plants themselves are the ones grown for the Grand Wash and mule deer scenes: cottonwood and willow from the first, juniper,
// ponderosa pine, Gambel oak, sagebrush and rabbitbrush from the second. Which of them stands where, and every leaf, is drawn in.
import * as THREE from "three";
import { extent, plantMaterial as bankSkin, portraitMesh, portraits, seal } from "../grand-wash-flood/plants.js";
import { clump, cottonwood, riverSheet } from "../grand-wash-flood/trail-mouth-plants.js";
import { rnd } from "../grand-wash-flood/twigs.js";
import { juniper, oak, pine, plantMaterial as slopeSkin, shrub, twigSheet } from "../mule-deer-migration/plants.js";

const NEAR = 45, // meters within which a plant is drawn whole. Farther off it is a picture of itself
  ROOM = 160, // whole plants of one shape
  up = new THREE.Vector3(0, 1, 0);

const color = (i, a, b, lo, hi) =>
  new THREE.Color(a).lerp(new THREE.Color(b), rnd(i, 5, 41)).multiplyScalar(lo + (hi - lo) * rnd(i, 6, 41));
// every shape is made one unit tall, so its scale is the height the lidar measured
const unit = (g) => {
  const t = 1 / extent(g).top;
  return g.scale(t, t, t);
};

// in the order of KINDS in pipeline/plants.py. reach: how far off the kind is drawn, in meters. wide: its least width against its height
function families({ river, twig, leaf, wind }) {
  const slope = (sheet, bark) => slopeSkin(sheet, { bark, near: "0.5, 1.0", sway: 0.02, wind }),
    bank = (sway) => bankSkin(river, { bark: 1, near: "0.5, 1.0", sway, wind });
  return [
    {
      sheet: river,
      bark: 1,
      forms: [3, 8].map((s) => cottonwood(1, s)),
      skin: bank(0.012),
      size: 256,
      reach: 3200,
      wide: 0.62,
      make: bankSkin,
      tone: ["#e9efd6", "#fff8dc", 0.95, 1.3],
    },
    {
      sheet: river,
      bark: 0,
      forms: [1, 4].map((s) => clump("willow", 1, s)),
      skin: bank(0.05),
      size: 128,
      reach: 900,
      wide: 0.7,
      make: bankSkin,
      tone: ["#e4ead0", "#fbf4d8", 0.8, 1.1],
    },
    {
      sheet: leaf,
      bark: 1,
      forms: [1, 2].map((s) => oak(1, s)),
      skin: slope(leaf, 1),
      size: 160,
      reach: 1800,
      wide: 0.75,
      make: slopeSkin,
      tone: ["#e6e8cc", "#fff6dc", 0.9, 1.25],
    },
    {
      sheet: twig,
      bark: 1,
      forms: [1, 4].map((s) => juniper(1, s)),
      skin: slope(twig, 1),
      size: 160,
      reach: 1800,
      wide: 0.65,
      make: slopeSkin,
      tone: ["#eee0b6", "#fff0ca", 1.3, 1.75],
    },
    {
      sheet: twig,
      bark: 2,
      forms: [1, 2].map((s) => pine(1, s)),
      skin: slope(twig, 2),
      size: 256,
      reach: 3200,
      wide: 0.36,
      make: slopeSkin,
      tone: ["#eee8d2", "#fff6e2", 1.0, 1.35],
    },
    {
      sheet: twig,
      bark: 0,
      forms: ["sage", "rabbit"].map((k) => shrub(k, 1, 1)),
      skin: slope(twig, 0),
      size: 96,
      reach: 420,
      wide: 0.9,
      make: slopeSkin,
      tone: ["#eee0bf", "#fff3d8", 1.05, 1.45],
    },
  ];
}

// height(x, y) is the ground in meters above the scene's zero, x and y in meters from the south-west corner
// tallPx is the height of the canvas in pixels, as a uniform
export async function makePlants({ scene, renderer, meta, file, height, small, wind, tallPx }) {
  const { width: W, height: H, tile: T, tiles } = meta,
    [bytes, twig, leaf] = await Promise.all([
      fetch(file).then(async (r) => {
        if (!r.ok) throw new Error("plants " + r.status);
        return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
      }),
      twigSheet(),
      twigSheet("oak"),
    ]);
  twig.dirt.dispose();
  const count = new Uint16Array(bytes.buffer, 0, tiles.length),
    total = count.reduce((a, b) => a + b, 0),
    at = (k, i) => bytes[2 * tiles.length + k * total + i],
    kinds = families({ river: riverSheet(), twig, leaf, wind });
  for (const k of kinds) {
    k.forms = k.forms.map(unit);
    k.spread = k.forms.map((g) => extent(g).half);
    k.pics = portraits(renderer, k.forms, k.sheet, { bark: k.bark, half: 1.02 * Math.max(...k.spread), size: k.size, skin: k.make });
    k.near = k.forms.map((g) => {
      const o = new THREE.InstancedMesh(g, k.skin, ROOM);
      o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3);
      o.frustumCulled = false;
      o.count = 0;
      scene.add(o);
      return o;
    });
  }
  scene.add(seal());

  const chunks = [];
  let first = 0;
  tiles.forEach(([c, r], n) => {
    chunks.push({ x: (c + 0.5) * T - W / 2, z: (r + 0.5) * T - H / 2, c, r, first, count: count[n], sets: null });
    first += count[n];
  });
  // The lidar tiles stop in straight lines. Over the last part of an outer tile the plants thin out, so the edge does not show
  const has = new Set(tiles.map(([c, r]) => c + "," + r)),
    thin = ({ c, r }, x, y) => {
      let d = Infinity;
      for (const [a, b] of [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b])))
        if (!has.has(c + a + "," + (r + b))) d = Math.min(d, Math.hypot(a && (a < 0 ? x : T - x), b && (b < 0 ? y : T - y)));
      return Math.min(1, d / (0.7 * T));
    };
  const show = { value: 1 },
    ground = (x, z) => height(x + W / 2, H / 2 - z);
  function plant(chunk) {
    const lists = kinds.map(() => []);
    for (let i = chunk.first; i < chunk.first + chunk.count; i++) {
      const tall = at(2, i) / 8,
        k = kinds[at(4, i)],
        f = rnd(i, 7, 43) < 0.5 ? 0 : 1;
      if ((small && tall < 2.5) || rnd(i, 4, 43) > thin(chunk, at(0, i), at(1, i))) continue;
      const x = chunk.c * T + at(0, i) + rnd(i, 1, 43) - W / 2,
        z = chunk.r * T + at(1, i) + rnd(i, 2, 43) - H / 2,
        // the picture's edge is its longest twig, so the crown the lidar saw is a little narrower
        s = Math.min(Math.max(at(3, i) / 10, k.wide * tall), 1.5 * tall + 1) / (1.7 * k.spread[f]);
      lists[at(4, i)].push({
        x,
        z,
        f,
        r: 6.283 * rnd(i, 3, 43),
        s,
        sy: tall,
        dip: Math.min(0.4, 0.05 + 0.025 * tall),
        c: color(i, ...k.tone),
      });
    }
    chunk.sets = lists.map((list, n) => {
      if (!list.length) return null;
      const k = kinds[n],
        o = portraitMesh(k.pics, list, ground, show, { beyond: NEAR, wind, skin: k.card, tallPx });
      k.card = o.material;
      o.renderOrder = 1;
      o.computeBoundingSphere();
      o.boundingSphere.radius += 12;
      o.frustumCulled = true;
      scene.add(o);
      return { o, list };
    });
  }

  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    P = new THREE.Vector3(),
    Z = new THREE.Vector3(),
    last = new THREE.Vector3(Infinity, 0, 0);
  return {
    total,
    // Plants the nearest bare piece of ground. True while there is more to do
    grow(camera) {
      const p = camera.position,
        left = chunks.filter((c) => !c.sets).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (left.length) plant(left[0]);
      last.x = Infinity;
      return left.length > 1;
    },
    step(camera) {
      const p = camera.position;
      if (p.distanceTo(last) < 2) return;
      last.copy(p);
      for (const k of kinds) for (const o of k.near) o.count = 0;
      for (const c of chunks) {
        if (!c.sets) continue;
        const d = Math.hypot(Math.max(0, Math.abs(c.x - p.x) - T / 2), Math.max(0, Math.abs(c.z - p.z) - T / 2));
        c.sets.forEach((set, n) => {
          if (!set) return;
          const k = kinds[n];
          set.o.visible = d < k.reach * (small ? 0.6 : 1);
          if (d > NEAR + 1) return;
          for (const v of set.list) {
            if (Math.hypot(v.x - p.x, v.z - p.z) > NEAR + 2) continue;
            const y = ground(v.x, v.z) - v.dip,
              o = k.near[v.f];
            if (Math.hypot(v.x - p.x, v.z - p.z, y - p.y) > NEAR + 2 || o.count >= ROOM) continue;
            o.setMatrixAt(o.count, M.compose(P.set(v.x, y, v.z), Q.setFromAxisAngle(up, v.r), Z.set(v.s, v.sy, v.s)));
            o.setColorAt(o.count++, v.c);
          }
        });
      }
      for (const k of kinds)
        for (const o of k.near) {
          o.visible = o.count > 0;
          o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true;
        }
    },
  };
}
