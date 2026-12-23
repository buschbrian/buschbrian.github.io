// Shared sun, noise and stones for the life-size ground. The stones are decoration. They were not surveyed.
import * as THREE from "three";
import { rnd } from "./twigs.js";
const { min, max } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v));
export const SUN = new THREE.Vector3(-0.83, 0.34, 0.3).normalize(); // about 21 degrees up, from the same side as the light in the ground texture

export function rock(seed, detail = 2) {
  const g = new THREE.IcosahedronGeometry(1, detail),
    p = g.attributes.position,
    c = [];
  const cut = Array.from({ length: 11 }, (_, i) => [
      new THREE.Vector3(rnd(i, seed, 1) - 0.5, rnd(i, seed, 2) - 0.4, rnd(i, seed, 3) - 0.5).normalize(),
      0.55 + 0.3 * rnd(i, seed, 4),
    ]),
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cut) {
      const e = v.dot(n) - d;
      if (e > 0) v.addScaledVector(n, -e);
    }
    v.set(v.x * 0.17, v.y * 0.1 + 0.025, v.z * 0.13);
    p.setXYZ(i, v.x, v.y, v.z);
    const k = 0.45 + 0.65 * cl(v.y / 0.09);
    c.push(k, k, k);
  }
  g.computeVertexNormals(); // the shape is not indexed, so every face keeps its own direction
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  g.attributes.uv.array.fill(0.0005); // the solid corner of the twig sheet
  return g;
}
