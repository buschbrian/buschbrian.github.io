import * as THREE from "three";

// The colored surface of one run, the trees beside it and the balls that roll on it. Points are [x, y, z], z up.
const lift = `
  // Moving a point toward the eye keeps its place on the screen and lifts it off the ground.
  vec4 eye = viewMatrix * vec4(position, 1.0);
  eye.xyz *= 1.0 - uLift / max(length(eye.xyz), uLift * 2.0);`;

export function ribbon() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uLift: { value: 5 }, uFade: { value: .88 } },
    vertexShader: `attribute vec3 aColor; attribute vec3 aAt; uniform float uLift; varying vec3 vColor; varying vec3 vAt;
      void main() { ${lift} vColor = aColor; vAt = aAt; gl_Position = projectionMatrix * eye; }`,
    fragmentShader: `precision highp float; uniform float uFade; varying vec3 vColor; varying vec3 vAt;
      void main() {
        // The edge line is broken where no tree edge was found.
        float side = abs(vAt.x), edge = smoothstep(.95, .975, side) * max(step(.5, vAt.z), step(.5, fract(vAt.y * .25)) * .75);
        gl_FragColor = vec4(mix(vColor, vec3(.09, .14, .23), edge), mix(uFade, 1.0, edge) * (1.0 - smoothstep(.99, 1.0, side)));
      }`
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  // rows: each has the same number of { x, y, z, color }. sure: how well the edges are known at each row, 0 to 1.
  function set(rows, sure) {
    const n = rows[0].length, spots = [], colors = [], at = [], index = [];
    rows.forEach((row, i) => row.forEach((p, j) => {
      spots.push(p.x, p.z, -p.y); colors.push(...p.color); at.push(j / (n - 1) * 2 - 1, i, sure[i]);
      if (i && j) { const a = i * n + j; index.push(a - n - 1, a - 1, a - n, a - n, a - 1, a); }
    }));
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    for (const [name, values, size] of [["position", spots, 3], ["aColor", colors, 3], ["aAt", at, 3]]) mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    mesh.geometry.setIndex(index);
  }
  return { mesh, set };
}

export function forest(sun) {
  const cone = new THREE.ConeGeometry(1, 1, 7, 1, true).translate(0, .5, 0);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uSun: { value: sun } },
    vertexShader: `varying vec3 vUp; varying float vTop, vTone; void main() {
      vec4 spot = instanceMatrix * vec4(position, 1.0); vUp = normalize(vec3(normal.x, .35, normal.z)); vTop = position.y; vTone = fract(instanceMatrix[3].x * .37 + instanceMatrix[3].z * .71);
      gl_Position = projectionMatrix * viewMatrix * spot; }`,
    fragmentShader: `precision highp float; uniform vec3 uSun; varying vec3 vUp; varying float vTop, vTone; void main() {
      float light = clamp(dot(normalize(vUp), uSun) * .5 + .5, 0.0, 1.0);
      vec3 c = mix(vec3(.10, .19, .19), vec3(.27, .40, .34), light) * (.85 + .3 * vTone);
      gl_FragColor = vec4(mix(c, vec3(.86, .90, .95), smoothstep(.35, 1.0, vTop) * .42 * light), 1.0); }`
  });
  const group = new THREE.Group(), move = new THREE.Matrix4();
  // trees: { x, y, z, tall }
  function set(trees) {
    group.children[0]?.dispose();
    group.clear();
    const mesh = new THREE.InstancedMesh(cone, material, trees.length);
    trees.forEach(({ x, y, z, tall }, i) => { const wide = Math.min(3.4, .9 + tall * .11); mesh.setMatrixAt(i, move.makeScale(wide, tall, wide).setPosition(x, z - .5, -y)); });
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, set };
}

export function marbles() {
  const material = new THREE.ShaderMaterial({
    transparent: true, uniforms: { uLift: { value: 9 }, uScale: { value: 1 } },
    vertexShader: `attribute vec3 aColor; uniform float uLift, uScale; varying vec3 vColor; void main() { ${lift}
      vColor = aColor; gl_Position = projectionMatrix * eye; gl_PointSize = clamp(uScale * 3.4 / -eye.z, 9.0, 26.0); }`,
    fragmentShader: `precision highp float; varying vec3 vColor; void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0; float d = length(p); if (d > 1.0) discard;
      vec3 c = vColor * (.72 + .5 * clamp(dot(normalize(vec3(p.x, -p.y, sqrt(1.0 - min(d * d, 1.0)))), normalize(vec3(-.5, .7, .6))), 0.0, 1.0));
      gl_FragColor = vec4(mix(c, vec3(1.0), smoothstep(.74, .84, d)), 1.0); }`
  });
  const points = new THREE.Points(new THREE.BufferGeometry(), material);
  points.frustumCulled = false;
  points.renderOrder = 7;
  points.visible = false;
  function start(colors) {
    points.geometry.dispose();
    points.geometry = new THREE.BufferGeometry();
    points.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(colors.length * 3), 3));
    points.geometry.setAttribute("aColor", new THREE.Float32BufferAttribute(colors.flat(), 3));
    points.visible = true;
  }
  function move(spots) {
    const { position } = points.geometry.attributes;
    spots.forEach(([x, y, z], i) => position.setXYZ(i, x, z, -y));
    position.needsUpdate = true;
  }
  return { points, start, move, hide: () => { points.visible = false; } };
}
