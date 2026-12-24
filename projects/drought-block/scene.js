import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { createBlock } from "./block.js";
import { inflate, player, readBasins, readLines, readShares } from "./model.js";
import { blendFragment, quadVertex, showFragment } from "./shaders.js";

const DATA = new URL("./data/", import.meta.url).href;

export async function load(onStep, tier) {
  const reply = await fetch(`${DATA}facts.json`);
  if (!reply.ok) throw new Error("The scene did not load. Check the connection and try again.");
  const facts = await reply.json(), wide = tier === "high" ? 3 : 4, deep = tier === "high" ? 2 : 4;
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  const [built, shares, basins, lines] = await Promise.all([
    new Promise((done, fail) => {
      worker.onmessage = ({ data }) => {
        if (data.step) { onStep(data.step); return; }
        if (data.error) fail(new Error(data.error)); else done(data);
      };
      worker.onerror = () => { fail(new Error("The scene did not load. Check the connection and try again.")); };
      worker.postMessage({ facts, wide, deep });
    }),
    inflate(`${DATA}shares.gz`), inflate(`${DATA}basins.gz`), inflate(`${DATA}lines.gz`),
  ]).finally(() => worker.terminate());
  return { facts, ...built, wide, deep, play: player(built.weeks), shares: readShares(shares, facts), basinAt: readBasins(basins), lines: readLines(lines, facts) };
}

export function createScene(canvas, data, tier) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  if (renderer.capabilities.max3DTextureSize < data.volume.size[2]) throw new Error("This graphics card cannot open the scene.");
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  const kit = createBlock(data, { tier }), { uniforms: U, size } = kit;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(27, 1, 5, 4000);
  kit.floor.geometry.scale(1400, 1, 1400);
  scene.background = U.uPaper.value;
  scene.add(kit.floor, kit.block, kit.plate, kit.core);

  // Lines on the floor and on the cut, and one outline of the block every five years.
  const pens = [];
  const pen = (points, color, wide, opacity, order) => {
    const geometry = new LineSegmentsGeometry().setPositions(points), material = new LineMaterial({ color, linewidth: wide, transparent: true, opacity, depthWrite: false });
    const line = new LineSegments2(geometry, material);
    line.renderOrder = order;
    line.frustumCulled = false;
    pens.push([material, wide]);
    scene.add(line);
    return line;
  };
  const { basins, states, edge, ring: smooth } = data.lines, atCut = [];
  pen(kit.segments(basins, 0.05), 0x5b4a36, 0.8, 0.34, 1);
  pen(kit.segments(states, 0.06), 0x3a2c1e, 1.3, 0.5, 1);
  pen(kit.segments(edge, 0.05), 0x3a2c1e, 1.2, 0.6, 1);
  atCut.push(pen(kit.segments(basins, 0.06), 0x2b1d12, 0.8, 0.42, 7), pen(kit.segments(states, 0.07), 0x1d120a, 1.4, 0.72, 7), pen(kit.segments(edge, 0.05), 0x2b1d12, 1.3, 0.8, 7));
  const rings = [];
  for (let y = 2005; y <= 2025; y += 5) { const w = (Date.UTC(y, 0, 1) - Date.parse(data.facts.first)) / 604800000, ring = pen(kit.segments(smooth, kit.heightOf(w)), 0x4a3826, 1, 0.42, 3); ring.week = w; rings.push(ring); }

  // While nothing moves, frames with small shifts are averaged. That smooths the edges and the soft shadows.
  const target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const fresh = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let sum = target(), spare = target(), count = 0;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene().add(quad);
  quad.frustumCulled = false;
  const blend = new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader: blendFragment, uniforms: { uNew: { value: null }, uOld: { value: null }, uShare: { value: 1 } }, depthTest: false, depthWrite: false });
  const showing = new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader: showFragment, uniforms: { uPicture: { value: null } }, depthTest: false, depthWrite: false });
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const view = { x: 0, y: 0 };
  function resize(width, height, ratio) {
    const w = Math.max(4, Math.round(width * ratio)), h = Math.max(4, Math.round(height * ratio));
    if (fresh.width === w && fresh.height === h) return;
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    for (const t of [fresh, sum, spare]) t.setSize(w, h);
    for (const [m, wide] of pens) m.linewidth = wide * ratio;
    count = 0;
  }
  function draw() {
    const w = fresh.width, h = fresh.height, i = count + 1;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, view.x * w + (count ? halton(i, 2) - 0.5 : 0), view.y * h + (count ? halton(i, 3) - 0.5 : 0), w, h);
    U.uSeed.value = count % 64;
    U.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / h;
    for (const line of atCut) line.position.y = U.uCut.value;
    for (const ring of rings) ring.visible = kit.heightOf(ring.week) < U.uCut.value - 0.5;
    renderer.setRenderTarget(fresh);
    renderer.clear();
    renderer.render(scene, camera);
    blend.uniforms.uNew.value = fresh.texture;
    blend.uniforms.uOld.value = sum.texture;
    blend.uniforms.uShare.value = 1 / (count + 1);
    quad.material = blend;
    renderer.setRenderTarget(spare);
    renderer.render(stage, flat);
    [sum, spare] = [spare, sum];
    count++;
    showing.uniforms.uPicture.value = sum.texture;
    quad.material = showing;
    renderer.setRenderTarget(null);
    renderer.render(stage, flat);
  }

  // Draws the one pixel under the pointer, with positions in place of colors.
  const spot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), got = new Float32Array(4);
  function pick(x, y) {
    const w = canvas.clientWidth, h = canvas.clientHeight, hidden = scene.children.filter((o) => o.visible && ![kit.floor, kit.block, kit.plate].includes(o)), paper = scene.background;
    for (const o of hidden) o.visible = false;
    scene.background = null;
    U.uPick.value = 1;
    kit.plate.material.transparent = false;
    camera.setViewOffset(w, h, view.x * w + x - 0.5, view.y * h + y - 0.5, 1, 1);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(spot);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(spot, 0, 0, 1, 1, got);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0, alpha);
    camera.setViewOffset(w, h, view.x * w, view.y * h, w, h);
    kit.plate.material.transparent = true;
    U.uPick.value = 0;
    scene.background = paper;
    for (const o of hidden) o.visible = true;
    if (got[3] < 0.5) return null;
    return new THREE.Vector3(got[0], got[1], got[2]);
  }
  return { renderer, scene, camera, kit, size, view, resize, draw, pick, reset() { count = 0; }, get count() { return count; } };
}
