import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { twigSheet, juniper, shrub } from "../mule-deer-migration/plants.js";
import { plantVertex, plantFragment } from "./shaders.js";

// Trees and shrubs where the lidar survey found them, at the height it measured. Their kinds are drawn.
// Each kind has a full shape for close plants and plainer ones for plants farther off. The farthest trees are small, dark lumps.
const RANGES = { tree: [45, 170, 600, 4200], bush: [22, 90, 1300] };
const LEAF = [0.04, 0.047, 0.025];
const SMALL = 420; // A plant farther off than this many times its height is about two pixels tall. The photograph shows it from there.
const MOST = { tree: [300, 2200, 9000, 42000], bush: [420, 3000, 8000] };

function lump(seed) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(0.55, 0).deleteAttribute("uv").deleteAttribute("normal")), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.8 + 0.4 * ((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453 % 1 + 1) % 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.9 * k + 0.46, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: p.count }, () => LEAF).flat(), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2)); // no leaves from the sheet
  return g;
}

export function createPlants(scene, uniforms, ground) {
  const group = new THREE.Group(), near = { value: new THREE.Vector4(0, 0, 1, 1) };
  scene.add(group);
  let lots = null, list = null;
  const last = new THREE.Vector3(Infinity, 0, 0);

  async function grow() {
    const sheet = await twigSheet();
    sheet.turn.dispose();
    sheet.dirt.dispose();
    const material = new THREE.ShaderMaterial({ vertexShader: plantVertex, fragmentShader: plantFragment, uniforms: { ...uniforms, uTwigs: { value: sheet.map }, uNear: near }, vertexColors: true, side: THREE.DoubleSide });
    const made = {};
    for (const [kind, make] of [["tree", (l, i) => l < 3 ? juniper(l, i) : lump(i)], ["bush", (l, i) => shrub("sage", l, i)]]) {
      for (let level = 0; level < MOST[kind].length; level++) {
        for (let seed = 1; seed <= 2; seed++) {
          const shape = make(level, seed), g = new THREE.InstancedBufferGeometry(), most = MOST[kind][level];
          g.index = shape.index;
          for (const k of ["position", "normal", "color", "uv"]) g.setAttribute(k, shape.attributes[k]);
          const spot = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4), size = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
          g.setAttribute("aSpot", spot);
          g.setAttribute("aSize", size);
          g.instanceCount = 0;
          const mesh = new THREE.Mesh(g, material);
          mesh.frustumCulled = false;
          group.add(mesh);
          made[kind + level + seed] = { g, spot, size, most, n: 0 };
        }
      }
    }
    lots = made;
    last.x = Infinity;
  }

  return {
    group,
    grow,
    set(data, grid) {
      near.value.set(grid.left, grid.top, grid.width, grid.height);
      list = [];
      for (let i = 0; i < data.length; i += 4) {
        const x = grid.left + data[i] / 16, z = grid.top + data[i + 1] / 16, tall = data[i + 2] / 100, r = (i * 0.6180339) % 1;
        list.push({ x, z, y: ground.at(x, z) - 0.05, kind: tall >= 1.7 ? "tree" : "bush", tall, wide: data[i + 3] / 100, turn: r * 6.283, shade: 0.78 + 0.44 * ((i * 0.7548777) % 1), seed: 1 + (i >> 2 & 1) });
      }
    },
    thin(keep) { const all = list.length; list = list.filter(keep); last.x = Infinity; return all - list.length; },
    // Sort the plants by distance again after the camera has moved a few meters.
    update({ position: p }) {
      if (!list || !lots) return;
      const gap = Math.max(3, (p.y - 1700) * 0.05);
      if (p.distanceToSquared(last) < gap * gap) return;
      last.copy(p);
      const all = Object.values(lots);
      for (const lot of all) lot.n = 0;
      for (const t of list) {
        const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z), range = RANGES[t.kind], end = range.at(-1);
        if (d > Math.min(end, t.tall * SMALL) || d < 1.3 + t.wide * 0.4) continue;
        const lot = lots[t.kind + range.findIndex((far) => d <= far) + t.seed], n = lot.n;
        if (n >= lot.most) continue;
        lot.spot.array.set([t.x, t.y, t.z, t.turn], n * 4);
        lot.size.array.set(t.kind === "tree" ? [t.wide, t.tall, t.shade] : [t.wide / 0.7, t.tall, t.shade], n * 3);
        lot.n++;
      }
      for (const lot of all) {
        lot.g.instanceCount = lot.n;
        for (const a of [lot.spot, lot.size]) { a.clearUpdateRanges(); a.addUpdateRange(0, lot.n * a.itemSize); a.needsUpdate = true; }
      }
    },
  };
}
