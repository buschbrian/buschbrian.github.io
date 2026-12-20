import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { sculpture, westTerrain } from "./deep.js";

const shared = `
  uniform sampler2D ground, threshold;
  uniform highp sampler3D lift;
  uniform vec3 liftSize;
  uniform vec2 grid;
  uniform float level, stage, rise;
  varying vec2 st;

  vec4 field(vec2 p) {
    return texture2D(ground, (p * (grid - 1.) + .5) / grid);
  }
  float heightM(vec4 data) {
    return dot(data.rg, vec2(6528., 25.5));
  }
  float connectionM(vec2 p) {
    return 1270.+dot(texture2D(threshold,(p*(grid-1.)+.5)/grid).rg,vec2(1305.6,5.1));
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
    if (rise < .01 && connectionM(st) <= level) h = surface(st);
    vec3 pos = vec3(position.x, (h - 1278.) * exaggeration / 1000., -position.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
  }
`;

const fragmentShader = shared + `
  uniform bool compare, section;
  uniform float cut, slice;
  uniform vec2 sizeKm;
  uniform sampler2D history;
  void main() {
    vec4 d = field(st);
    float h = heightM(d);
    float top = surface(st);
    float index = d.b * 255.;
    float shore = level - connectionM(st);
    float relief = smoothstep(1300., 2500., h);
    vec3 rock = mix(vec3(.886,.84,.741), vec3(.676,.692,.616), relief);
    rock = mix(rock, vec3(.965,.959,.92), smoothstep(2260., 3100., h));
    rock += (d.a - .54) * vec3(.89,.89,.84);
    float depth = max(0.,top - h);
    vec3 lake = mix(vec3(.33,.76,.77), vec3(.045,.441,.568), smoothstep(0.,85.,depth));
    lake = mix(lake,vec3(.021,.214,.37), smoothstep(55.,305.,depth));
    lake += .026 * (top-level) / 80.;
    float edge = max(.04, fwidth(index));
    float ramp = max(.01,min(1.2,fwidth(shore)*.28));
    float water = smoothstep(-ramp,ramp,shore + .01);
    vec3 color = mix(rock, lake, water * (1.-smoothstep(0.,.05,rise)));
    if (rise>.01) {
      float shadow=0.;
      for(int i=0;i<9;i++){
        float u=float(i)*.12;
        if(u>cut) break;
        vec2 p=st+vec2(-.69,.44)*378.*rise*u/sizeKm;
        if (section && (p.y-.5)*sizeKm.y>slice) continue;
        float value=1270.+dot(texture2D(threshold,p).rg,vec2(1305.6,5.1));
        float H=1270.+dot(texture2D(history,vec2(u,.5)).rg,vec2(1305.6,5.1));
        if (value<=H) shadow=max(shadow,.25-.12*u);
      }
      color*=1.-shadow*smoothstep(.0,.5,rise);
    }
    if (compare && stage < 71.9 && rise < .01) {
      float line = 1. - smoothstep(.1, 1.15, abs(index-73.)/max(.01,edge));
      color = mix(color, vec3(.69,.285,.117),line*.95);
    }
    vec2 border = min(st, 1.-st);
    float fade = smoothstep(.002,.175,border.x)*smoothstep(.002,.118,border.y);
    gl_FragColor = vec4(color, fade);
  }
`;

export function map(root, data, inspect, interrupt) {
  const { info, dem, shade, mask, uplift } = data;
  const { cols, rows, cell, nx, ny, levels } = info;
  const canvas = root.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0xf5f3ec);
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(.55), 1, 1, 6000);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 105;
  controls.maxDistance = 2000;
  controls.maxPolarAngle = Math.PI * .445;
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
    stage: { value: 72 }, compare: { value: true }, exaggeration: { value: 3 },
    rise: { value: 0 }, surround: { value: 0 }
  };
  const solid = sculpture(data, uniforms);
  const west = westTerrain(data, uniforms);
  scene.add(solid, west);
  const geometry = new THREE.PlaneGeometry((cols - 1) * cell, (rows - 1) * cell, 493, 839);
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader,
    transparent: true, side: THREE.FrontSide });
  solid.material.transparent = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const labels = root.querySelector(".labels");
  const pin = root.querySelector("#pin");
  const outlet = root.querySelector("#route");
  const rails = root.querySelector("#rail");
  const points = Object.entries(info.sites).map(([name, [x, y]]) => {
    const element = document.createElement("span");
    element.textContent = name;
    element.className = "place";
    if (name === "Red Rock Pass") element.classList.add("red_rock_pass");
    if (name === "Great Salt Lake") element.classList.add("gsl");
    labels.append(element);
    return { element, name, x, y };
  });
  let width, height, flat = false, selected, age, moving = false;
  let updating = false, settle = 0, manual = false;
  const target = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const size = new THREE.Vector2();
  const projection = new THREE.Vector3();
  const originX = (cols - 1) / 2, originY = (rows - 1) / 2;

  function project(x, y, altitude = 0) {
    const index = (rows - 1 - y) * cols + x;
    const h = Math.max(dem[index] / 10, uniforms.level.value);
    projection.set((x - originX) * cell, (h - 1278) * .003 + altitude, (originY - y) * cell).project(camera);
    return [(projection.x + 1) * width / 2, (1 - projection.y) * height / 2];
  }
  const markers = [18200, 15000, 11600].map((years, i) => {
    const outline = [];
    const H = data.at(years)[1];
    for (let y = 0; y < rows; y += 8) {
      let first = -1, last = -1;
      for (let x = 0; x < cols; x += 8) {
        const value = data.connection[(rows - 1 - y) * cols + x];
        if (value && value <= H) {
          if (first === -1) first = x;
          last = x;
        }
      }
      if (first !== -1) outline.push([first,y], [last,y]);
    }
    return { years, outline, node: root.querySelectorAll(".terrace")[i] };
  });
  function annotate() {
    const high = uniforms.rise.value > .01;
    const flowing = age <= 18200 && age >= 18199;
    const boxes = [];
    labels.hidden = high;
    rails.hidden = !high;
    rails.style.setProperty("--cut", (100 - uniforms.cut.value * 100) + "%");
    for (const { years, outline, node } of markers) {
      node.hidden = !high || years < age || uniforms.rise.value < .88 || uniforms.section.value || width < 480;
      if (node.hidden) continue;
      const dy = uniforms.timeHeight.value * (35000 - years) / 35076;
      let left = 0, top = 0;
      for (const [x, y] of outline) {
        const p = project(x, y, dy);
        if (p[0] > left) [left, top] = p;
      }
      top += years === 18200 ? 13 : years === 11600 ? -14 : 0;
      node.hidden = left > width - 185 || top < 60 || top > height - 40;
      node.style.left = left + "px";
      node.style.top = top + "px";
    }
    outlet.style.display = high || !flowing ? "none" : "block";
    if (!high && flowing) {
      const route = [[954,2144],[905,2255],[832,2357],[710,2320]].map(([x,y]) => project(x,y).join(",")).join(" ");
      for (const line of outlet.querySelectorAll("polyline")) line.setAttribute("points", route);
      outlet.lastElementChild.style.strokeDashoffset = -320 * (18200 - age);
    }
    pin.hidden = !selected || high;
    if (!pin.hidden) {
      const [x,y] = project(selected.x, selected.y);
      pin.style.left = x + "px";
      pin.style.top = y + "px";
    }
    if (!high && !root.classList.contains("unlabeled")) {
      const close = camera.position.distanceTo(controls.target) < 710;
      for (const { x, y, name, element } of points) {
        const [left, top] = project(x,y);
        const w = element.offsetWidth;
        const flip = left + w > width - 5 || (x < 950 && left > w);
        const a = flip ? left - w : left;
        const skip = a < 2 || a + w > width - 2 || top < 12 || top > height - 26 ||
          (top < 66 && left > width - 225) || (y > 2200 && !flowing && !close) ||
          (!close && ["Millcreek","Oquirrh Mountains","Antelope Island","Wasatch Range","Utah Lake"].includes(name)) ||
          boxes.some(b => Math.abs(top - b.top) < 19 && a < b.end && a + w > b.a);
        element.style.visibility = skip ? "hidden" : "visible";
        if (!skip) {
          element.classList.toggle("west", flip);
          element.style.left = left + "px";
          element.style.top = top + "px";
          boxes.push({ top, a, end: a + w });
        }
      }
    }
    root.querySelector(".north").style.transform = "rotate(" + controls.getAzimuthalAngle() + "rad)";
  }
  function render() {
    if (!width || updating) return;
    const rise = uniforms.rise.value;
    solid.visible = rise > .01 && uniforms.cut.value > 0;
    west.visible = uniforms.surround.value > .001;
    if (solid.visible) {
      const h = uniforms.timeHeight.value * uniforms.cut.value;
      solid.scale.y = h + 4;
      solid.position.y = h / 2 + 1;
    }
    const fast = moving || manual;
    const ratio = Math.min(devicePixelRatio, fast ? (solid.visible ? .8 : 1) : 1.6);
    renderer.getDrawingBufferSize(size);
    if (size.x !== Math.floor(width * ratio) || size.y !== Math.floor(height * ratio)) {
      renderer.setSize(Math.floor(width * ratio), Math.floor(height * ratio), false);
    }
    uniforms.stride.value = fast ? 1.65 : .63;
    renderer.render(scene, camera);
    annotate();
  }
  function resize() {
    const previous = camera.aspect;
    width = root.clientWidth;
    height = root.clientHeight;
    camera.aspect = width / height;
    if (age !== undefined) {
      const fit = .78 + uniforms.rise.value * .21;
      const ratio = Math.max(1, fit / camera.aspect) / Math.max(1, fit / previous);
      camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
    }
    camera.updateProjectionMatrix();
    render();
  }
  function pose({ yaw, pitch, dist, dx, dy, lift, surround = lift }) {
    const az = (180 - yaw) * Math.PI / 180;
    const angle = pitch * Math.PI / 180;
    const radius = 1134 * dist * Math.max(1, (.78 + lift * .21) / camera.aspect);
    controls.target.set(dx * cell, 1.2 + lift * 378 * .42, -dy * cell);
    camera.position.set(Math.sin(az) * Math.cos(angle), Math.sin(angle), Math.cos(az) * Math.cos(angle));
    camera.position.multiplyScalar(radius).add(controls.target);
    uniforms.rise.value = lift;
    uniforms.timeHeight.value = Math.max(.01, lift * 378);
    uniforms.surround.value = surround;
    updating = true;
    controls.update();
    updating = false;
  }
  function mode(plan) {
    flat = plan;
    controls.enableRotate = !flat;
    controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }
  function currentPose() {
    return { yaw: 180 - controls.getAzimuthalAngle() * 180 / Math.PI, pitch: 90 - controls.getPolarAngle() * 180 / Math.PI,
      dist: camera.position.distanceTo(controls.target) / 1134 / Math.max(1, (.78 + uniforms.rise.value * .21) / camera.aspect),
      dx: controls.target.x / cell, dy: -controls.target.z / cell, lift: uniforms.rise.value, surround: uniforms.surround.value };
  }
  function zoom(by) {
    interrupt();
    camera.position.sub(controls.target).multiplyScalar(1 / by).add(controls.target);
    controls.update();
  }
  function pick(clientX, clientY) {
    if (uniforms.rise.value > .01) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: 2 * (clientX - rect.left) / width - 1, y: 1 - 2 * (clientY - rect.top) / height }, camera);
    const { origin, direction } = ray.ray;
    if (direction.y >= 0) return;
    const limit = (-5 - origin.y) / direction.y;
    for (let t = Math.max(0, (13 - origin.y) / direction.y); t <= limit; t += cell / 3) {
      ray.ray.at(t, target);
      const x = Math.round(target.x / cell + originX), y = Math.round(originY - target.z / cell);
      if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
      const h = dem[(rows - 1 - y) * cols + x] / 10;
      if (target.y <= (h - 1278) * .003) {
        inspect(x, y);
        return;
      }
    }
  }
  let down;
  canvas.addEventListener("pointerdown", e => {
    down = e.isPrimary && e.button === 0 ? [e.clientX,e.clientY] : null;
  });
  canvas.addEventListener("pointerup", e => {
    if (down && Math.hypot(down[0] - e.clientX, down[1] - e.clientY) < 4) pick(e.clientX,e.clientY);
    down = null;
  });
  canvas.addEventListener("keydown", event => {
    const key = event.key;
    if (!["+", "=", "-", "Home", "Enter"].includes(key) && !key.startsWith("Arrow")) return;
    event.preventDefault();
    interrupt();
    if (key === "+" || key === "=") zoom(1.25);
    else if (key === "-") zoom(.8);
    else if (key === "Home") root.querySelector("#reset").click();
    else if (key === "Enter") {
      const rect = canvas.getBoundingClientRect();
      pick(rect.left + width / 2, rect.top + height / 2);
    } else if (flat || event.shiftKey) {
      const offset = new THREE.Vector3(key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0,
        0, key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0);
      offset.multiplyScalar(camera.position.distanceTo(controls.target) / 38).applyAxisAngle(camera.up, controls.getAzimuthalAngle());
      controls.target.add(offset);
      camera.position.add(offset);
      controls.update();
    } else {
      const v = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      v.theta += key === "ArrowLeft" ? -.12 : key === "ArrowRight" ? .12 : 0;
      v.phi = Math.max(.01, v.phi + (key === "ArrowUp" ? -.1 : key === "ArrowDown" ? .1 : 0));
      camera.position.setFromSpherical(v).add(controls.target);
      controls.update();
    }
  });
  controls.addEventListener("start", () => { interrupt(); manual = true; clearTimeout(settle); });
  controls.addEventListener("end", () => {
    clearTimeout(settle);
    settle = setTimeout(() => { manual = false; render(); }, 120);
  });
  controls.addEventListener("change", render);
  new ResizeObserver(resize).observe(root);
  resize();
  return {
    mode, zoom, currentPose,
    finish() { moving = false; render(); },
    select(point) { selected = point; annotate(); },
    compare(on) { uniforms.compare.value = on; render(); },
    cut(on, row) {
      uniforms.section.value = on;
      uniforms.slice.value = (originY - row) * cell;
      render();
    },
    update(s, years, shot, fast = false) {
      moving = fast;
      age = years;
      if (shot) pose(shot);
      uniforms.cut.value = (35000 - years) / 35076;
      uniforms.level.value = s.H;
      uniforms.stage.value = s.lo + s.t;
      render();
    }
  };
}
