import * as THREE from "three";
import { lineFragment, lineVertex } from "./shaders.js";

// Lines on the ground. set() takes pieces { run, thick, points: [[x, y, z], ...], look: i => [r, g, b, a] } with y north and z up.
export function lines(shared, { width = 2, ground = 0, lift = 5, dash = false, order = 1, dim = .25, depth = true, under = null, picks = false } = {}) {
  const quad = new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]);
  const own = { uWidth: { value: width }, uGround: { value: ground }, uLift: { value: lift }, uFade: { value: 1 }, uDash: { value: dash ? 1 : 0 }, uDim: { value: dim }, uPad: { value: 0 }, uCase: { value: new THREE.Vector4(0, 0, 0, 0) }, ...(picks ? {} : { uPick: { value: -1 }, uHover: { value: -1 } }) };
  const material = extra => new THREE.ShaderMaterial({ vertexShader: lineVertex, fragmentShader: lineFragment, transparent: true, depthWrite: false, depthTest: depth, side: THREE.DoubleSide, uniforms: { ...shared, ...own, ...extra } });
  const group = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BufferGeometry(), material());
  const all = [mesh];
  // A pale or dark edge keeps a line readable on snow and on trees.
  if (under) all.unshift(new THREE.Mesh(mesh.geometry, material({ uPad: { value: under.pad }, uCase: { value: new THREE.Vector4(...under.color, 1) } })));
  all.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = order + i * .1; group.add(m); });
  group.visible = false;

  function set(pieces) {
    const count = pieces.reduce((n, p) => n + Math.max(0, p.points.length - 1), 0);
    const from = new Float32Array(count * 3), to = new Float32Array(count * 3), a = new Float32Array(count * 4), b = new Float32Array(count * 4), run = new Float32Array(count * 2);
    let k = 0;
    for (const { points, look, run: id = -2, thick = 1 } of pieces) for (let i = 1; i < points.length; i++, k++) {
      const p = points[i - 1], q = points[i];
      from.set([p[0], p[2], -p[1]], k * 3);
      to.set([q[0], q[2], -q[1]], k * 3);
      a.set(look(i - 1), k * 4);
      b.set(look(i), k * 4);
      run.set([id, thick], k * 2);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(quad, 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    for (const [name, values, size] of [["aFrom", from, 3], ["aTo", to, 3], ["aFromLook", a, 4], ["aToLook", b, 4], ["aRun", run, 2]]) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(values, size));
    geometry.instanceCount = count;
    const old = mesh.geometry;
    for (const m of all) m.geometry = geometry;
    old.dispose();
    group.visible = count > 0;
  }
  return { group, set, uniforms: own, clear: () => set([]) };
}
