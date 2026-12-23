import * as THREE from "three";

// Terrain with more detail near the camera.
//
// The West is 2,400 km wide and the finest ground is 270 m. One even mesh would need 80 million
// corners. Instead the map is a tree of squares: a square splits into four when the camera is
// close to it. Every square is drawn with the same small patch, so the graphics card gets one
// mesh, a short list of squares and one draw call. landVertex in shaders.js hides the seams.
const PATCH = 64; // cells along one side of the patch
const MOST = 1400;
// small: width of the smallest square in km, so a cell is 135 m. The largest is 8.64 * 2^8 = 2,212 km wide.
// low and high: how far the ground reaches below and above zero in the scene, in km.
const WEST = { small: 8.64, levels: 9, low: -7, high: 14 };

export function terrain(material, frame, { small, levels, low, high } = WEST) {
  const side = PATCH + 1;
  const corners = new Float32Array(side * side * 3);
  for (let i = 0; i < side * side; i++) corners.set([i % side, Math.floor(i / side), 0], i * 3);
  const index = new Uint16Array(PATCH * PATCH * 6);
  for (let y = 0, k = 0; y < PATCH; y++) {
    for (let x = 0; x < PATCH; x++, k += 6) {
      const a = y * side + x;
      index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const nodes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  nodes.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aNode", nodes);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // choose() below does this for each square

  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  const [left, top, width, height] = frame;

  // reach is how many of its own widths away a square may be before it is drawn at half detail.
  mesh.choose = (camera, raise, reach) => {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    const { x: cx, y: cy, z: cz } = camera.position;
    let count = 0;
    function visit(x, z, size, level) {
      if (x > left + width || z > top + height || x + size < left || z + size < top) return;
      box.min.set(x, raise + low, z);
      box.max.set(x + size, raise + high, z + size);
      if (!frustum.intersectsBox(box)) return;
      const range = size * reach;
      if (level) {
        // Distance from the camera to the nearest point of the square.
        const dx = Math.max(x - cx, 0, cx - x - size), dz = Math.max(z - cz, 0, cz - z - size);
        if (Math.hypot(dx, cy, dz) < range / 2) {
          const half = size / 2;
          visit(x, z, half, level - 1);
          visit(x + half, z, half, level - 1);
          visit(x, z + half, half, level - 1);
          visit(x + half, z + half, half, level - 1);
          return;
        }
      }
      if (count < MOST) nodes.array.set([x, z, size, range], 4 * count++);
    }
    const large = small * 2 ** (levels - 1);
    for (const x of [-large, 0]) for (const z of [-large, 0]) visit(x, z, large, levels - 1);
    nodes.clearUpdateRanges();
    nodes.addUpdateRange(0, count * 4);
    nodes.needsUpdate = true;
    geometry.instanceCount = count;
    return count;
  };
  return mesh;
}
