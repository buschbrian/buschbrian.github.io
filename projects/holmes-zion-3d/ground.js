import * as THREE from "three";
import { data2d, heights } from "/projects/lake-bonneville/grids.js";

const PATCH = 64, MOST = 1600;

// Two textures for each grid: heights above or below the eye, and slopes.
export function textures(model) {
  return model.grids.map(g => {
    const { values: v, cols, rows, cell } = g, slope = new Uint8Array(cols * rows * 2);
    // Slopes keep their sign and the root of their size, so gentle ground still has fine steps in one byte.
    const code = s => Math.round(128 + 127 * Math.sign(s) * Math.sqrt(Math.min(1, Math.abs(s) / 4)));
    for (let r = 0, i = 0; r < rows; r++) {
      const n = r ? cols : 0, s = r < rows - 1 ? cols : 0;
      for (let c = 0; c < cols; c++, i++) {
        const w = c ? 1 : 0, e = c < cols - 1 ? 1 : 0;
        slope[2 * i] = code((v[i + e] - v[i - w]) / ((e + w) * cell));
        slope[2 * i + 1] = code((v[i + s] - v[i - n]) / ((s + n) / cols * cell));
      }
    }
    const normal = data2d(slope, cols, rows, THREE.RGFormat, THREE.UnsignedByteType);
    Object.assign(normal, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    return { height: heights(v, cols, rows, m => m - model.eye), normal, box: new THREE.Vector4(g.x, g.y, cols * cell, rows * cell), cell };
  });
}

// Terrain with more detail near the camera: a tree of squares, all drawn with one small patch.
// The same idea as in lake-bonneville/terrain.js, but the camera here can bend a wide view flat.
export function terrain(material, far, [low, high] = [-1300, 1500]) {
  const side = PATCH + 1, corners = new Float32Array(side * side * 3), index = [];
  for (let i = 0; i < side * side; i++) corners.set([i % side, Math.floor(i / side), 0], i * 3);
  for (let y = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++) {
    const a = y * side + x;
    index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
  geometry.setIndex(index);
  const nodes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aNode", nodes);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const box = new THREE.Box3(), [left, top, width, height] = far.toArray(), half = Math.max(65536, 2 ** Math.ceil(Math.log2(Math.max(-left, -top, left + width, top + height))));
  mesh.choose = (frustum, eye, above, lift, reach) => {
    let count = 0;
    const found = [];
    (function visit(x, z, size) {
      if (x > left + width || z > top + height || x + size < left || z + size < top) return;
      box.min.set(x, low * lift, z);
      box.max.set(x + size, high * lift, z + size);
      if (!frustum.intersectsBox(box)) return;
      const dx = Math.max(x - eye.x, 0, eye.x - x - size), dz = Math.max(z - eye.z, 0, eye.z - z - size), range = size * reach;
      if (size > 64 && Math.hypot(dx, above, dz) < range / 2) {
        const part = size / 2;
        for (const a of [0, part]) for (const b of [0, part]) visit(x + a, z + b, part);
      } else found.push([Math.hypot(dx, dz), x, z, size, range]);
    })(-half, -half, 2 * half);
    // Nearest first, so that hidden ground costs little.
    found.sort((a, b) => a[0] - b[0]).slice(0, MOST).forEach(([, ...node]) => nodes.array.set(node, 4 * count++));
    nodes.clearUpdateRanges();
    nodes.addUpdateRange(0, count * 4);
    nodes.needsUpdate = true;
    geometry.instanceCount = count;
    return count;
  };
  return mesh;
}
