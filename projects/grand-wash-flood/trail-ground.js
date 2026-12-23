// The ground, rock and plants along the whole trail.
import * as THREE from "three";
export async function makeTrailGround({ S, T }) {
  // stand-in: the bare lidar surface in one flat color
  const m = new THREE.MeshStandardMaterial({ color: 0x9a5a44, roughness: 0.95 }),
    n = T.G,
    I = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i;
      I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
  const index = new THREE.BufferAttribute(new Uint16Array(I), 1);
  T.J.tiles.forEach(([a, b], t) => {
    const P = new Float32Array(n * n * 3);
    for (let k = 0; k < n * n; k++) P.set([T.X0 + a * T.T + (k % n), T.Z[t * n * n + k], -(T.Y1 - b * T.T - Math.floor(k / n))], 3 * k);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    S.add(new THREE.Mesh(g, m));
  });
  return { set() {}, step() {} };
}
