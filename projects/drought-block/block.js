// The block of weekly maps as three.js meshes. The page and the 30-day explorer both use it.
import * as THREE from "three";
import { COLS, DEEP, INKS, ROWS, WIDE } from "./model.js";
import { blockFragment, blockVertex, coreFragment, coreVertex, flatVertex, floorFragment, plateFragment } from "./shaders.js";

const linear = (hex) => new THREE.Color(hex);
const level = (volume, format, data = volume.data, size = volume.size, linearFilter = true) => {
  const t = new THREE.Data3DTexture(data, ...size);
  t.format = format;
  t.minFilter = t.magFilter = linearFilter ? THREE.LinearFilter : THREE.NearestFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};

// scale: units for each kilometer on the ground. year: units for each year of height. tier: how much work each pixel gets. plain: no noise, for a page that shows single frames.
export function createBlock({ facts, edge, volume, wide, deep }, { scale = 0.1, year = 5.8, tier = "high", paper = "#f4ecdd", plain = false } = {}) {
  const [nx, ny, nz] = volume.size, weeks = nz * deep, week = year * 7 / 365.25;
  const size = new THREE.Vector3(WIDE * scale, weeks * week, DEEP * scale);
  const cover = level(volume, THREE.RGBAFormat, volume.cover, volume.coverSize);
  cover.generateMipmaps = true;
  cover.minFilter = THREE.LinearMipmapLinearFilter;
  const half = new Uint16Array(edge.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(edge[i] * scale);
  const edgeMap = new THREE.DataTexture(half, COLS, ROWS, THREE.RedFormat, THREE.HalfFloatType);
  edgeMap.minFilter = edgeMap.magFilter = THREE.LinearFilter;
  edgeMap.unpackAlignment = 1;
  edgeMap.needsUpdate = true;
  const weekMap = new THREE.DataTexture(new Uint8Array(COLS * ROWS), COLS, ROWS, THREE.RedFormat);
  weekMap.unpackAlignment = 1;
  weekMap.needsUpdate = true;

  const sun = new THREE.Vector3(-0.80, 0.86, 0.30).normalize();
  const uniforms = {
    uVol: { value: level(volume, THREE.RedFormat) }, uCover: { value: cover },
    uBlocks: { value: level(volume, THREE.RedFormat, volume.blocks, volume.blockSize, false) }, uEdge: { value: edgeMap }, uWeek: { value: weekMap },
    uSize: { value: size }, uCell: { value: new THREE.Vector3(size.x / nx, size.y / nz, size.z / ny) },
    uBlockCell: { value: new THREE.Vector3(size.x / nx * 8, size.y / nz * 8, size.z / ny * 8) },
    uGrid: { value: new THREE.Vector2(COLS, ROWS) },
    uIso: { value: 3.5 }, uCut: { value: facts.weeks * week }, uSeed: { value: 0 }, uSoft: { value: 0.19 }, uPick: { value: 0 }, uSheen: { value: 0.042 },
    uSun: { value: sun }, uSunInk: { value: new THREE.Color(1.06, 0.97, 0.84) }, uSkyInk: { value: new THREE.Color(0.38, 0.34, 0.29) }, uBounce: { value: new THREE.Color(0.24, 0.19, 0.14) },
    uInks: { value: INKS.map(linear) }, uLand: { value: linear("#efe6d6") }, uPaper: { value: linear(paper) },
    uYear: { value: year }, uFirst: { value: -3 / 7 * week }, uLine: { value: 1 }, uPixel: { value: 0.001 },
    uBare: { value: 0.78 }, uFaint: { value: 1 }, uReach: { value: 420 },
  };
  const defines = tier === "high" ? { STEPS: 460, SUN_STEPS: 22, SKY_RAYS: 5 } : { STEPS: 280, SUN_STEPS: 11, SKY_RAYS: 2 };
  if (plain) Object.assign(defines, { PLAIN: 1, SKY_RAYS: tier === "high" ? 12 : 5, STEPS: tier === "high" ? 600 : 360 });
  const material = (o) => new THREE.ShaderMaterial({ uniforms, defines, ...o });

  // The box keeps a small margin so a ray never starts on its own surface. Back faces draw, so the eye can go inside.
  const shape = new THREE.BoxGeometry(size.x, size.y, size.z).translate(0, size.y / 2, 0);
  const block = new THREE.Mesh(shape, material({ vertexShader: blockVertex, fragmentShader: blockFragment, side: THREE.BackSide }));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(size.x, size.z).rotateX(-Math.PI / 2), material({ vertexShader: flatVertex, fragmentShader: plateFragment, transparent: true, side: THREE.DoubleSide }));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material({ vertexShader: flatVertex, fragmentShader: floorFragment }));
  block.renderOrder = 2;
  plate.renderOrder = 6;
  block.frustumCulled = plate.frustumCulled = floor.frustumCulled = false;

  const coreMap = new THREE.DataTexture(new Uint8Array(2048), 2048, 1, THREE.RedFormat);
  coreMap.unpackAlignment = 1;
  const coreUniforms = { uCore: { value: coreMap }, uInks: uniforms.uInks, uLand: { value: linear("#fffdf6") }, uCut: uniforms.uCut, uAt: { value: new THREE.Vector3() }, uHalf: { value: 0.9 }, uTop: { value: facts.weeks * week }, uWeeks: { value: facts.weeks } };
  const coreShape = new THREE.BoxGeometry(2, facts.weeks * week, 2).translate(0, facts.weeks * week / 2, 0);
  const core = new THREE.Group();
  for (const [depthFunc, opacity, order] of [[THREE.LessEqualDepth, 1, 4], [THREE.GreaterDepth, 0.5, 5]]) {
    const m = new THREE.Mesh(coreShape, new THREE.ShaderMaterial({ uniforms: coreUniforms, vertexShader: coreVertex, fragmentShader: coreFragment.replace(", 1.0);\n  #include", `, ${opacity.toFixed(2)});\n  #include`), transparent: opacity < 1, depthFunc, depthWrite: opacity === 1 }));
    m.renderOrder = order;
    m.frustumCulled = false;
    core.add(m);
  }
  core.visible = false;

  const place = (x, y) => [x * scale - size.x / 2, y * scale - size.z / 2]; // kilometers from the northwest corner
  return {
    uniforms, block, plate, floor, core, size, week, place,
    kilometers: (x, z) => [(x + size.x / 2) / scale, (z + size.z / 2) / scale],
    heightOf: (w) => w * week,
    setWeek(map, w) { weekMap.image.data.set(map); weekMap.needsUpdate = true; uniforms.uCut.value = (w + 1) * week; plate.position.y = uniforms.uCut.value; },
    setClass(c) { uniforms.uIso.value = c + 0.5; }, // 1 for D1 to 4 for D4
    setCore(list, x, z) { core.visible = Boolean(list); if (!list) return; coreMap.image.data.set(list); coreMap.needsUpdate = true; coreUniforms.uAt.value.set(x, 0, z); },
    segments(lines, y = 0) {
      const out = [];
      for (const line of lines) for (let i = 1; i < line.length; i++) { const [a, b] = place(...line[i - 1]), [c, d] = place(...line[i]); out.push(a, y, b, c, y, d); }
      return out;
    },
  };
}
