import * as THREE from "three";
import { plantFragment, plantVertex } from "./shaders.js";

// The lidar gives each plant a place, a height and a width. Its shape is drawn: a twisted trunk and
// clumps of foliage, in a few versions near the viewpoint and simpler farther off.
function random(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

function merge(parts) {
  const position = [], normal = [], wood = [], index = [];
  for (const { geometry, isWood } of parts) {
    const base = position.length / 3, p = geometry.attributes.position, n = geometry.attributes.normal;
    for (let i = 0; i < p.count; i++) { position.push(p.getX(i), p.getY(i), p.getZ(i)); normal.push(n.getX(i), n.getY(i), n.getZ(i)); wood.push(isWood); }
    if (geometry.index) for (const i of geometry.index.array) index.push(base + i);
    else for (let i = 0; i < p.count; i++) index.push(base + i);
  }
  return { position, normal, wood, index };
}

function clump(x, y, z, rx, ry, detail, rand) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, phase = rand() * 9;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i), b = p.getY(i), c = p.getZ(i), bump = 1 + (detail > 1 ? .2 : .08) * (Math.sin(a * 5 + phase) + Math.sin(b * 6 + phase * 2) + Math.sin(c * 5 - phase));
    p.setXYZ(i, x + a * rx * bump, y + b * ry * bump * (b < 0 ? .6 : 1), z + c * rx * bump);
  }
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3((p.getX(i) - x) / rx, (p.getY(i) - y) / ry, (p.getZ(i) - z) / rx).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return { geometry: g, isWood: 0 };
}

// Small sprays of foliage that stand out from a clump. The shade of each one is kept in the wood value.
function sprays(x, y, z, rx, ry, count, rand) {
  const parts = [], v = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const up = 1 - 1.75 * (i + .5) / count, a = i * 2.39996 + rand(), r = Math.sqrt(1 - up * up);
    v.set(Math.cos(a) * r, up, Math.sin(a) * r);
    out.set(v.x + (rand() - .5) * 1.6, v.y * .8 + .2 + (rand() - .5) * 1.1, v.z + (rand() - .5) * 1.6).normalize();
    side.set(rand() - .5, rand() - .5, rand() - .5).cross(out).normalize();
    const long = .024 + .034 * rand(), wide = .009 + .008 * rand(), at = [x + v.x * rx * .93, y + v.y * ry * (v.y < 0 ? .58 : .93), z + v.z * rx * .93], point = (l, w) => at.map((c, k) => c + out.getComponent(k) * l + side.getComponent(k) * w);
    const g = new THREE.BufferGeometry(), n = [v.x, v.y, v.z];
    g.setAttribute("position", new THREE.Float32BufferAttribute([...point(-.01, -wide * .5), ...point(-.01, wide * .5), ...point(long * .7, wide), ...point(long, wide * .2), ...point(long * .8, -wide * .9)], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([...n, ...n, ...n, ...n, ...n], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]);
    parts.push({ geometry: g, isWood: .1 + .3 * rand() });
  }
  return parts;
}

// Unit plant: 1 high and about 1 in radius.
function juniper(seed, clumps, detail, trunk) {
  const rand = random(seed), parts = [];
  if (trunk) {
    const limb = (from, to, wide, sides = 7) => {
      const mid = from.clone().lerp(to, .5).add(new THREE.Vector3(rand() - .5, 0, rand() - .5).multiplyScalar(.22));
      const curve = new THREE.QuadraticBezierCurve3(from, mid, to), g = new THREE.TubeGeometry(curve, 8, wide, sides), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = Math.floor(i / (sides + 1)) / 8, c = curve.getPoint(t), k = 1.25 - t * .85;
        p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k);
      }
      parts.push({ geometry: g, isWood: 1 });
    };
    const fork = new THREE.Vector3((rand() - .5) * .3, .3, (rand() - .5) * .3);
    limb(new THREE.Vector3(0, -.12, 0), fork, .085);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + rand(); limb(fork, new THREE.Vector3(Math.cos(a) * .5, .5 + rand() * .3, Math.sin(a) * .5), .045); }
  }
  for (let i = 0; i < clumps; i++) {
    const y = clumps === 1 ? .52 : .24 + .62 * (i + .5) / clumps, ring = clumps === 1 ? 0 : Math.sqrt(1 - ((y - .42) / .62) ** 2) * (clumps > 20 ? .45 + .42 * rand() : .35 + .42 * rand()), a = i * 2.39996 + rand() * .7;
    const size = clumps === 1 ? .95 : (clumps > 20 ? .12 + .14 * rand() : .30 + .20 * rand()) * (1.15 - .35 * y);
    const at = [Math.cos(a) * ring, y, Math.sin(a) * ring, size, clumps === 1 ? .5 : size * (clumps > 20 ? .5 + .2 * rand() : .55)];
    parts.push(clump(...at, detail, rand));
    if (trunk) parts.push(...sprays(...at, Math.round(5200 * size * size), rand));
  }
  return merge(parts);
}

// The plants stand in square plots. Each plot is drawn with a shape that suits its distance, and from
// far off only some of its plants are drawn, or they would blacken the page.
export function plants(model, uniforms, small, defines) {
  const group = new THREE.Group(), plots = new Map(), CLOSE = 45, WIDE = 240;
  const shapes = [juniper(11, 52, 2, true), juniper(29, 52, 2, true), juniper(5, 7, 1, false), juniper(3, 1, 1, false), juniper(4, 1, 0, false)].map((shape, i) => ({
    position: new THREE.Float32BufferAttribute(shape.position, 3), normal: new THREE.Float32BufferAttribute(shape.normal, 3), wood: new THREE.Float32BufferAttribute(shape.wood, 1), index: new THREE.Uint32BufferAttribute(shape.index, 1), fine: i < 3 ? 1 : 0
  }));
  const materials = shapes.map(({ fine }, i) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, defines, uniforms: { ...uniforms, uFine: { value: fine } }, vertexShader: plantVertex, fragmentShader: plantFragment, side: i < 2 ? THREE.DoubleSide : THREE.FrontSide }));
  for (const p of model.plants) {
    const near = Math.abs(p.x) < WIDE && Math.abs(p.y) < WIDE, size = near ? CLOSE : WIDE, c = Math.floor(p.x / size), r = Math.floor(p.y / size), key = [near, c, r].join();
    if (!plots.has(key)) plots.set(key, { near, list: [], box: new THREE.Box3(new THREE.Vector3(c * size, 0, r * size), new THREE.Vector3((c + 1) * size, 0, (r + 1) * size)) });
    plots.get(key).list.push({ ...p, z: model.heightAt(p.x, p.y) - model.eye, rank: Math.abs(Math.sin(p.x * 12.9898 + p.y * 78.233) * 43.7585) % 1 });
  }
  let which = 0;
  for (const plot of plots.values()) {
    const list = plot.list.sort((a, b) => a.rank - b.rank), place = new Float32Array(list.length * 4), size = new Float32Array(list.length * 4);
    list.forEach((p, i) => { place.set([p.x, p.z, p.y, 0], i * 4); size.set([p.h, Math.max(.5, p.r * 1.1), p.rank, 0], i * 4); });
    plot.low = Math.min(...list.map(p => p.z)); plot.high = Math.max(...list.map(p => p.z + p.h));
    plot.ranks = list.map(p => p.rank);
    const a = new THREE.InstancedBufferAttribute(place, 4), b = new THREE.InstancedBufferAttribute(size, 4);
    plot.kinds = shapes.map(s => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute("position", s.position); g.setAttribute("normal", s.normal); g.setAttribute("aWood", s.wood); g.setIndex(s.index);
      g.setAttribute("aPlace", a); g.setAttribute("aSize", b);
      return g;
    });
    plot.kind = which++ % 2;
    plot.mesh = new THREE.Mesh(plot.kinds[4], materials[4]);
    plot.mesh.frustumCulled = false;
    group.add(plot.mesh);
  }
  group.choose = (frustum, eye, lift) => {
    for (const plot of plots.values()) {
      const { box, mesh } = plot;
      box.min.y = plot.low * lift - 1; box.max.y = plot.high * lift + 20;
      const d = box.distanceToPoint(eye);
      mesh.visible = d < 40000 && frustum.intersectsBox(box);
      if (!mesh.visible) continue;
      const k = plot.near && d < (small ? 20 : 48) ? plot.kind : d < (small ? 120 : 330) ? 2 : d < 900 ? 3 : 4, most = Math.min(1, (small ? 900 : 2600) / Math.max(d, 1));
      mesh.geometry = plot.kinds[k]; mesh.material = materials[k];
      let n = plot.ranks.length;
      if (most < 1) { n = plot.ranks.findIndex(r => r > most); if (n < 0) n = plot.ranks.length; }
      mesh.geometry.instanceCount = n;
      mesh.visible = n > 0;
      mesh.renderOrder = -1;
    }
  };
  return group;
}
