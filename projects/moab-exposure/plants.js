import * as THREE from "three";
import { twigSheet, juniper, shrub } from "../mule-deer-migration/plants.js";
import { plantVertex, plantFragment } from "./shaders.js";

// Junipers and shrubs, standing where the aerial photograph shows a plant. pipeline/build.py finds them.
// Each kind has a full shape for close plants and two plain ones for plants farther off.
const RANGES = { tree: [45, 190, 2600], bush: [22, 80, 420] };

export function createPlants(scene, uniforms, ground) {
  const group = new THREE.Group(), near = { value: new THREE.Vector4(0, 0, 1, 1) };
  scene.add(group);
  let lots = null, list = null, last = new THREE.Vector3(Infinity, 0, 0), asked = false;

  async function grow() {
    asked = true;
    const sheet = await twigSheet();
    sheet.turn.dispose();
    sheet.dirt.dispose();
    const material = new THREE.ShaderMaterial({ vertexShader: plantVertex, fragmentShader: plantFragment, uniforms: { ...uniforms, uTwigs: { value: sheet.map }, uNear: near }, vertexColors: true, side: THREE.DoubleSide });
    const made = [];
    for (const [kind, make, most] of [["tree", juniper, [260, 1500, 9000]], ["bush", (l, i) => shrub("sage", l, i), [420, 2500, 14000]]]) {
      for (let level = 0; level < 3; level++) {
        for (let seed = 1; seed <= 2; seed++) {
          const shape = make(level, seed), g = new THREE.InstancedBufferGeometry();
          g.index = shape.index;
          for (const k of ["position", "normal", "color", "uv"]) g.setAttribute(k, shape.attributes[k]);
          const spot = new THREE.InstancedBufferAttribute(new Float32Array(most[level] * 4), 4), size = new THREE.InstancedBufferAttribute(new Float32Array(most[level] * 3), 3);
          g.setAttribute("aSpot", spot);
          g.setAttribute("aSize", size);
          g.instanceCount = 0;
          const mesh = new THREE.Mesh(g, material);
          mesh.frustumCulled = false;
          group.add(mesh);
          made.push({ kind, level, seed, g, spot, size, most: most[level], n: 0 });
        }
      }
    }
    lots = made;
    last.x = Infinity;
  }

  return {
    group,
    get ready() { return Boolean(lots); },
    grow,
    set(data, grid) {
      list = null;
      last.x = Infinity;
      group.visible = Boolean(data);
      if (!data) return;
      near.value.set(grid.left, grid.top, grid.width, grid.height);
      list = [];
      for (let i = 0; i < data.length; i += 3) {
        const x = grid.left + data[i] / 40, z = grid.top + data[i + 1] / 40, wide = data[i + 2] / 100, r = (i * 0.6180339) % 1;
        list.push({ x, z, y: ground.at(x, z) - 0.04, kind: wide >= 1.9 ? "tree" : "bush", wide, turn: r * 6.283, shade: 0.8 + 0.4 * ((i * 0.7548777) % 1), seed: 1 + (i / 3 & 1) });
      }
    },
    // Sort the plants by distance again after the camera has moved a few meters.
    update(camera) {
      if (!list || !lots) return;
      const p = camera.position;
      if (p.distanceToSquared(last) < 9) return;
      last.copy(p);
      for (const lot of lots) lot.n = 0;
      for (const t of list) {
        const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z), range = RANGES[t.kind], level = d < range[0] ? 0 : d < range[1] ? 1 : 2;
        if (d > range[2] || d < 1.1) continue;
        const lot = lots.find((l) => l.kind === t.kind && l.level === level && l.seed === t.seed), n = lot.n;
        if (n >= lot.most) continue;
        lot.spot.array.set([t.x, t.y, t.z, t.turn], n * 4);
        // The photograph gives the width. The height is drawn: junipers here are about as tall as they are wide.
        lot.size.array.set(t.kind === "tree" ? [t.wide, t.wide * (0.82 + 0.3 * t.shade), t.shade] : [t.wide / 0.7, t.wide / 0.8, t.shade], n * 3);
        lot.n++;
      }
      for (const lot of lots) {
        lot.g.instanceCount = lot.n;
        for (const a of [lot.spot, lot.size]) { a.clearUpdateRanges(); a.addUpdateRange(0, lot.n * a.itemSize); a.needsUpdate = true; }
      }
    },
  };
}
