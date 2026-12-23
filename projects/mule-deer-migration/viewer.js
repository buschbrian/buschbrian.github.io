// The deer on a turntable, in five stages: skeleton, body parts, one surface, coat and fur.
import * as THREE from "three";
import { BONES, FR, J, V, coatTextures, deerMaterial, furMesh, grow, herdMesh, motion } from "./deer.js";

const DATA = "/projects/mule-deer-migration/data/";
const HAIRS = 150000;
const up = new THREE.Vector3(0, 1, 0);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (u) => u * u * (3 - 2 * u);

function merge(geos) {
  const position = [],
    normal = [],
    index = [];
  for (const g of geos) {
    const start = position.length / 3;
    for (const v of g.attributes.position.array) position.push(v);
    for (const v of g.attributes.normal.array) normal.push(v);
    for (const i of g.index.array) index.push(start + i);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  out.setIndex(index);
  return out;
}

// a tapered rod with round ends, squashed sideways like the volume it stands for
function rod(a, c, ra, rb, squash = 1) {
  const from = new THREE.Vector3(a[0], a[1], 0);
  const to = new THREE.Vector3(c[0], c[1], (c[2] - a[2]) / squash);
  const axis = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(up, axis.clone().normalize());
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const parts = [
    new THREE.SphereGeometry(ra, 20, 14).translate(...from),
    new THREE.SphereGeometry(rb, 20, 14).translate(...to),
    new THREE.CylinderGeometry(rb, ra, axis.length(), 20, 1, true).applyQuaternion(turn).translate(...mid),
  ];
  return merge(parts).scale(1, 1, squash).translate(0, 0, a[2]);
}

function skeleton() {
  const out = new Map(BONES.map((name) => [name, []]));
  const add = (bone, a, c, ra = 0.013, rb = 0.009, k = 1.5) => out.get(bone).push(rod(a, c, ra * k, rb * k));
  const flat = ([x, y]) => [x, y, 0];
  add("pelvis", flat(J.tail), [-0.34, 0.84, 0]);
  add("pelvis", [-0.34, 0.84, 0], [-0.04, 0.85, 0]);
  add("chest", [-0.04, 0.85, 0], flat(J.neck1), 0.013, 0.013);
  add("neck1", flat(J.neck1), flat(J.neck2), 0.015, 0.011);
  add("neck2", flat(J.neck2), flat(J.neck3), 0.013, 0.01);
  add("neck3", flat(J.neck3), flat(J.head), 0.013, 0.01);
  add("head", flat(J.head), [0.79, 1.0, 0], 0.024, 0.009);
  add("tail", flat(J.tail), [-0.555, 0.65, 0], 0.01, 0.005);
  for (const s of [1, -1]) {
    add("chest", flat(J.neck1), [...J.F[0], 0.074 * s], 0.009, 0.013);
    add("pelvis", [-0.34, 0.84, 0], [...J.H[0], 0.07 * s], 0.009, 0.013);
    add("head", flat(J.head), [...J.ear, 0.04 * s], 0.012, 0.008);
    add(s > 0 ? "earL" : "earR", [...J.ear, 0.04 * s], [0.525, 1.326, 0.185 * s], 0.008, 0.004);
    for (const [end, joints] of [
      ["F", J.F],
      ["H", J.H],
    ]) {
      for (let i = 0; i < 4; i++)
        add(
          end + (s > 0 ? "L" : "R") + (i + 1),
          [...joints[i], 0.078 * s],
          [...joints[i + 1], 0.078 * s],
          0.015 - i * 0.0015,
          0.011 - i * 0.001,
        );
    }
  }
  return out;
}

export async function viewer(host) {
  const load = (u) => new THREE.TextureLoader().loadAsync(u);
  const rig = motion();
  const coat = await coatTextures(load, DATA + "hair.png", DATA + "coat.jpg");
  const { shape: mesh, hair } = await grow(coat, { count: HAIRS });

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#84748a");
  const cam = new THREE.PerspectiveCamera(16, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight("#fff0de", "#8a7690", 2.7));
  const sun = new THREE.DirectionalLight("#ffd8ac", 3.6);
  scene.add(sun);
  const spot = document.createElement("canvas");
  spot.width = spot.height = 256;
  const ink = spot.getContext("2d");
  const fade = ink.createRadialGradient(128, 128, 10, 128, 128, 128);
  fade.addColorStop(0, "rgba(46, 32, 48, .62)");
  fade.addColorStop(1, "rgba(46, 32, 48, 0)");
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 256, 256);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.62).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(spot), transparent: true, depthWrite: false }),
  );
  scene.add(ground);

  // each stage shows only between its own two planes, so the next one can sweep over it from tail to nose
  const planes = Array.from({ length: 5 }, () => [
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), 9),
    new THREE.Plane(new THREE.Vector3(1, 0, 0), 9),
  ]);
  const movers = BONES.map(() => []);
  const jointed = (list, stage, color) => {
    const root = new THREE.Group();
    list.forEach((geos, name) => {
      if (!geos.length) return;
      const b = BONES.indexOf(name);
      const part = new THREE.Mesh(
        merge(geos),
        new THREE.MeshStandardMaterial({ color: color(b), roughness: 0.7, clippingPlanes: planes[stage] }),
      );
      part.matrixAutoUpdate = false;
      movers[b].push(part);
      root.add(part);
    });
    scene.add(root);
    return root;
  };
  const volumes = new Map(BONES.map((name) => [name, []]));
  for (const v of V) volumes.get(BONES[v.b]).push(rod(v.a, v.c, v.ra, v.rb, v.zs));
  const hues = [0.07, 0.11, 0.56, 0.02, 0.48, 0.09, 0.6];
  const layers = [
    jointed(skeleton(), 0, () => "#f3e8d2"),
    jointed(volumes, 1, (b) => new THREE.Color().setHSL(hues[b % hues.length], 0.42, 0.62 - (b % 3) * 0.06)),
  ];
  const clayMat = deerMaterial(rig, coat, { rim: "#ffd9b0" });
  const compile = clayMat.onBeforeCompile;
  clayMat.onBeforeCompile = (s) => {
    compile(s);
    s.fragmentShader = s.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      "#include <roughnessmap_fragment>\ndiffuseColor.rgb=vec3(.50,.43,.38)*mix(.55,1.,vA);",
    );
  };
  clayMat.customProgramCacheKey = () => "clay";
  const skins = [
    [clayMat, 2],
    [deerMaterial(rig, coat), 3],
  ].map(([mat, stage]) => {
    mat.clippingPlanes = planes[stage];
    const m = herdMesh(mesh, mat, 1);
    m.setMatrixAt(0, new THREE.Matrix4());
    scene.add(m);
    return m;
  });
  const fur = furMesh(hair, rig);
  fur.material.clippingPlanes = planes[4];
  scene.add(fur);
  layers.push(...skins, fur);

  const size = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  const at = new THREE.Matrix4();
  // stage runs from 0 to 4, phase is the point in the walk, and turn is the camera angle in radians.
  // cuts, four places from tail to nose, shows every stage at once
  function draw(stage, phase, turn, walking = 1, cuts = null) {
    layers.forEach((layer, i) => {
      let front = i ? -0.75 + 1.75 * ease(clamp(stage - i + 1)) : 9;
      let back = i < 3 ? -0.75 + 1.75 * ease(clamp(stage - i)) : -9;
      if (cuts) {
        front = i < 3 ? cuts[i] : 9;
        back = i ? cuts[Math.min(i, 4) - 1] : -9;
      }
      planes[i][0].constant = front;
      planes[i][1].constant = -back;
      layer.visible = !!cuts || (stage > i - 1 && (i === 3 || stage < i + 1));
    });
    const f = (((phase % 1) + 1) % 1) * FR,
      a = Math.floor(f) % FR,
      k = f - Math.floor(f),
      row = walking ? 0 : FR,
      data = rig.image.data,
      w = rig.image.width * 4;
    movers.forEach((parts, b) => {
      const p = (row + a) * w + b * 8,
        q = (row + ((a + 1) % FR)) * w + b * 8,
        m = (i) => data[p + i] * (1 - k) + data[q + i] * k;
      const [c, s, x, y, z] = [m(0), m(1), m(2), m(3), m(4)];
      at.set(c, -s, 0, x, s, c, 0, y, 0, 0, 1, z, 0, 0, 0, 1);
      for (const part of parts) part.matrix.copy(at);
    });
    for (const m of skins) {
      const anim = m.geometry.attributes.anim,
        clip = walking ? 0 : 1;
      anim.setXYZW(0, phase, clip, clip, 0);
      anim.needsUpdate = true;
    }
    const half = Math.tan((cam.fov * Math.PI) / 360),
      d = Math.max(0.8 / half, 0.98 / half / cam.aspect),
      lift = 0.12;
    cam.position.set(0.12 + d * Math.cos(turn) * Math.cos(lift), 0.68 + d * Math.sin(lift), d * Math.sin(turn) * Math.cos(lift));
    cam.lookAt(0.12, 0.66, 0);
    sun.position.set(Math.cos(turn - 0.9), 0.75, Math.sin(turn - 0.9)).multiplyScalar(90);
    const view = (2 * half) / renderer.domElement.height;
    fur.pose(phase, walking ? 0 : 1, walking ? 0 : 1, 0, 1 / (view * d), view);
    renderer.render(scene, cam);
  }
  size();
  return {
    draw,
    size,
    el: renderer.domElement,
    counts: { bones: BONES.length, parts: V.length, triangles: mesh.index.count / 3, hairs: HAIRS },
  };
}
