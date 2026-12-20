import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const shared = `
  uniform sampler2D ground;
  uniform highp sampler3D lift;
  uniform vec3 liftSize;
  uniform vec2 grid;
  uniform float level, stage;
  varying vec2 st;

  vec4 field(vec2 p) {
    return texture2D(ground, (p * (grid - 1.) + .5) / grid);
  }
  float heightM(vec4 data) {
    return dot(data.rg, vec2(6528., 25.5));
  }
  float surface(vec2 p) {
    vec3 uvw = (vec3(p * (liftSize.xy - 1.), stage) + .5) / liftSize;
    return level + dot(texture(lift, uvw).rg, vec2(1305.6, 5.1)) - 4.;
  }
`;

const vertexShader = shared + `
  uniform float exaggeration;
  void main() {
    st = vec2(uv.x, 1. - uv.y);
    vec4 d = field(st);
    float h = heightM(d);
    if (d.b * 255. <= stage + .001) h = surface(st);
    vec3 pos = vec3(position.x, (h - 1278.) * exaggeration / 1000., -position.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
  }
`;

const fragmentShader = shared + `
  uniform bool compare;
  void main() {
    vec4 d = field(st);
    float h = heightM(d);
    float top = surface(st);
    float index = d.b * 255.;
    float shore = stage - index;
    float relief = smoothstep(1300., 2500., h);
    vec3 rock = mix(vec3(.886,.84,.741), vec3(.676,.692,.616), relief);
    rock = mix(rock, vec3(.965,.959,.92), smoothstep(2260., 3100., h));
    rock += (d.a - .54) * vec3(.89,.89,.84);
    float depth = max(0.,top - h);
    vec3 lake = mix(vec3(.33,.76,.77), vec3(.045,.441,.568), smoothstep(0.,85.,depth));
    lake = mix(lake,vec3(.021,.214,.37), smoothstep(55.,305.,depth));
    lake += .026 * (top-level) / 80.;
    float edge = max(.04, fwidth(index));
    float water = smoothstep(-edge*.4,edge*.4,shore + .01);
    if (abs(shore) < .015) water = 1.;
    vec3 color = mix(rock, lake, water);
    if (compare && stage < 71.9) {
      float line = 1. - smoothstep(.1, .98, abs(index-73.)/max(.01,edge));
      color = mix(color, vec3(.69,.285,.117),line*.95);
    }
    vec2 border = min(st, 1.-st);
    float fade = smoothstep(.002,.175,border.x)*smoothstep(.002,.118,border.y);
    gl_FragColor = vec4(mix(vec3(.962,.953,.925), color, fade), 1.);
  }
`;

export function map(root, data) {
  const { info, dem, shade, mask, uplift } = data;
  const { cols, rows, cell, nx, ny, levels } = info;
  const canvas = root.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0xf5f3ec);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = .68;
  controls.maxZoom = 6;
  controls.maxPolarAngle = Math.PI * .39;
  controls.maxTargetRadius = 340;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.zoomSpeed = .7;
  const packed = new Uint8Array(dem.length * 4);
  for (let i = 0; i < dem.length; i++) {
    packed[4 * i] = dem[i] >> 8;
    packed[4 * i + 1] = dem[i] & 255;
    packed[4 * i + 2] = Math.min(mask[i], 74);
    packed[4 * i + 3] = shade[i];
  }
  const ground = new THREE.DataTexture(packed, cols, rows);
  const values = new Uint8Array(uplift.length * 2);
  for (let i = 0; i < uplift.length; i++) {
    const code = Math.round((uplift[i] + 4) * 50);
    values[i * 2] = code >> 8;
    values[i * 2 + 1] = code & 255;
  }
  const lift = new THREE.Data3DTexture(values, nx, ny, levels.length);
  lift.format = THREE.RGFormat;
  for (const tex of [ground, lift]) {
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
  }
  const uniforms = {
    ground: { value: ground }, lift: { value: lift }, grid: { value: [cols, rows] },
    liftSize: { value: [nx, ny, levels.length] }, level: { value: 1553.42 },
    stage: { value: 72 }, compare: { value: true }, exaggeration: { value: 5 }
  };
  const geometry = new THREE.PlaneGeometry((cols - 1) * cell, (rows - 1) * cell, 493, 839);
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const names = { red_rock_pass: "Red Rock Pass", slc: "Salt Lake City", provo: "Provo",
    ogden: "Ogden", gsl: "Great Salt Lake", sevier: "Sevier Lake" };
  const labels = Object.entries(names).map(([key, name]) => {
    const [x, y] = info.places[key];
    const element = document.createElement("span");
    element.textContent = name;
    element.className = "place " + key;
    root.querySelector(".labels").append(element);
    const c = Math.round((x - info.west) / cell - .5);
    const r = Math.round((info.north - y) / cell - .5);
    return { element, x: x - info.west - cols * cell / 2, z: info.north - y - rows * cell / 2,
      h: dem[c + r * cols] / 10 };
  });
  let width, height, flat = false;
  function render() {
    if (!width) return;
    renderer.render(scene, camera);
    const boxes = [];
    for (const { element, x, z, h } of labels) {
      const y = (Math.max(h, uniforms.level.value) - 1278) * uniforms.exaggeration.value / 1000;
      const p = new THREE.Vector3(x, y, z).project(camera);
      const left = (p.x + 1) * width / 2;
      const top = (1 - p.y) * height / 2;
      element.style.left = left + "px";
      element.style.top = top + "px";
      const w = element.offsetWidth;
      const flip = left + w > width - 5 || (element.classList.contains("gsl") && left > w);
      element.classList.toggle("west", flip);
      const a = flip ? left - w : left;
      const skip = a < 1 || a + w > width || top < 10 || top > height - 10 ||
        boxes.some(b => Math.abs(top - b.top) < 20 && a < b.end && a + w > b.a);
      element.style.visibility = skip ? "hidden" : "visible";
      if (!skip) boxes.push({ top, a, end: a + w });
    }
    root.querySelector(".north").style.transform = "rotate(" + controls.getAzimuthalAngle() + "rad)";
  }
  function resize() {
    width = root.clientWidth;
    height = root.clientHeight;
    const span = Math.max(flat ? 596 : 455, 360 * height / width);
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.right = span * width / height / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    render();
  }
  function reset(plan = false) {
    flat = plan;
    controls.enableRotate = !flat;
    controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    controls.target.set(-13, 0, -6);
    camera.position.copy(controls.target).add(flat ? new THREE.Vector3(0, 900, .01) : new THREE.Vector3(158, 675, 655));
    camera.zoom = 1;
    controls.update();
    resize();
  }
  function zoom(by) {
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * by, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
    render();
  }
  canvas.addEventListener("keydown", event => {
    if (event.key === "+" || event.key === "=") zoom(1.25);
    else if (event.key === "-") zoom(.8);
    else if (event.key === "Home") reset(flat);
    else if ((flat || event.shiftKey) && event.key.startsWith("Arrow")) {
      const offset = new THREE.Vector3(
        event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0, 0,
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
      ).multiplyScalar(30 / camera.zoom).applyAxisAngle(camera.up, controls.getAzimuthalAngle());
      controls.target.add(offset);
      camera.position.add(offset);
      controls.update();
    } else if (!flat && event.key.startsWith("Arrow")) {
      const v = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      v.theta += event.key === "ArrowLeft" ? -.12 : event.key === "ArrowRight" ? .12 : 0;
      v.phi += event.key === "ArrowUp" ? -.1 : event.key === "ArrowDown" ? .1 : 0;
      camera.position.setFromSpherical(v).add(controls.target);
      controls.update();
    } else return;
    event.preventDefault();
  });
  controls.addEventListener("change", render);
  new ResizeObserver(resize).observe(root);
  reset();
  return {
    reset, zoom,
    compare(on) { uniforms.compare.value = on; render(); },
    update(s) {
      uniforms.level.value = s.H;
      uniforms.stage.value = s.lo + s.t;
      render();
    }
  };
}
