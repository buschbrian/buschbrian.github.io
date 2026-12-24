// Day 26, water: the four rivers from /projects/four-rivers/, each valley on its own ground with every height
// measured from the river. Kilometers, x east, z south, heights above the river 14x. The grids, the packed format,
// the tree of squares and the vertex shader are the standalone scene's; the lighting and the water are drawn here.

const IDLE = .1; // m of water that fills the channel before any rise, as on the standalone page
const SHORT = { sevier: "Sevier", musselshell: "Musselshell", sacramento: "Sacramento", snake: "Little Snake" };
const RAD = Math.PI / 180;

const FRAGMENT = `
uniform sampler2D uRamp;
uniform vec3 uBack, uSun;
uniform float uTime, uHaze;
varying vec3 vWorld;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
vec3 ramp(float t) { return texture2D(uRamp, vec2(clamp(t, .002, .998), .5)).rgb; }
// Slope of one train of ripples, faded out before it gets finer than the screen can show.
vec2 ripple(vec2 p, vec2 way, float length, float speed, float pixel) {
  float k = 6.2832 / length;
  float warp = noise(p / (length * 2.3)) * 5.;
  return way * cos(dot(p, way) * k - uTime * speed + warp) * (1. - smoothstep(length * .07, length * .24, pixel));
}
void main() {
  vec2 xz = vWorld.xz, uv = frameUv(xz);
  vec2 across = dFdx(xz), down = dFdy(xz);
  float pixel = max(length(across), length(down));
  span = max(sqrt(abs(across.x * down.y - across.y * down.x)), 1e-5);
  float h = aboveM(uv);
  float gap = max(.0065, pixel), wide = gap * 2.4;
  vec2 dx = vec2(gap / uFrame.z, 0.), dz = vec2(0., gap / uFrame.w);
  vec2 fall = vec2(aboveM(uv + dx) - aboveM(uv - dx), aboveM(uv + dz) - aboveM(uv - dz)) / (2. * gap)
    + vec2(aboveM(uv + dx * 2.4) - aboveM(uv - dx * 2.4), aboveM(uv + dz * 2.4) - aboveM(uv - dz * 2.4)) / (2. * wide);
  fall *= .5 * mix(1., 220. / 700., smoothstep(30., 90., h));
  vec3 up = normalize(vec3(-fall.x * .014 * .62, 1., -fall.y * .014 * .62));
  vec3 ray = normalize(vWorld - cameraPosition);
  float light = max(dot(up, normalize(vec3(-.62, .62, -.48))), 0.) / .62;

  // The poster's key, lit. Past its dark end the hills keep a faint violet edge so they still read as ground.
  float t = sqrt(max(h, 0.) / 9.144);
  vec3 color = ramp(t) * mix(.3, 1.3, clamp(light, 0., 1.35) / 1.2);
  color += vec3(.0065, .0032, .016) * smoothstep(.55, 1.1, t) * pow(clamp(light, 0., 1.4), 3.);

  float over = uWater - h, edge = max(fwidth(h), .004);
  if (joined(uv)) {
    float cover = smoothstep(-.6, .6, over / edge);
    // wet sand: a soft warm glow just outside the waterline
    color += ramp(.02) * (1. - cover) * exp(min(over, 0.) / .22) * .22 * smoothstep(.2, .5, uWater);
    if (cover > 0.) {
      float depth = max(over, 0.);
      vec2 g = vec2(riverM(xz + vec2(.2, 0.)) - riverM(xz - vec2(.2, 0.)), riverM(xz + vec2(0., .2)) - riverM(xz - vec2(0., .2)));
      vec2 way = dot(g, g) > 1e-9 ? -normalize(g) : vec2(-1., 0.);
      // Ripples run in every direction, bent by noise so no pattern repeats across a pond.
      vec2 bent = xz + vec2(noise(xz / .09), noise(xz / .09 + 19.7)) * .045 + vec2(noise(xz / .5 + 7.1), noise(xz / .5 + 3.3)) * .22;
      vec2 slope = ripple(bent, vec2(.82, .57), .071, 1.7, pixel) * .07 + ripple(bent, vec2(-.33, .94), .043, 2.2, pixel) * .06
        + ripple(bent, vec2(.99, -.12), .026, 2.9, pixel) * .045 + ripple(bent, vec2(-.71, -.71), .109, 1.1, pixel) * .045;
      vec2 drift = vec2(dot(bent, way) - uTime * .012, dot(bent, vec2(-way.y, way.x)) * 3.);
      float streak = mix(noise(drift / .08), .5, smoothstep(.008, .03, pixel));
      vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
      vec3 mirror = reflect(ray, n);
      float facing = pow(1. - max(dot(n, -ray), 0.), 3.);
      vec3 sky = mix(vec3(.66, .4, .55), vec3(.09, .24, .62), smoothstep(.22, .75, mirror.y));
      sky += vec3(1., .66, .32) * pow(max(dot(mirror, uSun), 0.), 24.) * .22;
      // Clear and gold over the shallows, then rose, then indigo, so the old channels still show under deep water.
      vec3 water = mix(ramp(.02) * .8, ramp(.42) * .42, 1. - exp(-depth / .35));
      water = mix(water, vec3(.008, .022, .085), 1. - exp(-depth / 1.5));
      water *= (.86 + .28 * streak) * mix(.75, 1.15, clamp(light, 0., 1.3) / 1.3);
      // broad wind lanes, which still show when the ripples are too fine to draw
      float lane = noise(vec2(dot(xz, vec2(.8, .6)) - uTime * .02, dot(xz, vec2(-.6, .8)) * 3.) / .45);
      water = mix(water, sky, clamp(.12 + .14 * lane + .55 * facing + dot(slope, vec2(-.8, .7)) * 1.5, 0., .8));
      water += vec3(1., .86, .6) * pow(max(dot(mirror, uSun), 0.), 320.) * 1.6 * (.4 + .6 * streak);
      color = mix(color, water, cover);
    }
    // the shoreline: a bright thread where the surface meets the ground, with a thin rim of shallows inside it
    float shore = 1. - smoothstep(.4, 2.2, abs(over) / edge);
    float shallows = exp(-max(over, 0.) / .09) * step(0., over);
    float show = smoothstep(.2, .5, uWater) * (1. - smoothstep(.012, .06, pixel) * .55);
    color = mix(color, vec3(1.45, 1.18, .72), max(shore * .82, shallows * .32) * show);
  }
  float km = distance(vWorld, cameraPosition);
  color = mix(uBack, color, within(uv, mix(.55, 3., smoothstep(8., 30., h))) * exp(-max(km - uHaze, 0.) * .035));
  gl_FragColor = vec4(max(color, 0.), 1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 255.;
}`;

export default async function build(ctx) {
  const { THREE, makeWorld, marchHeight, $, fmt } = ctx;
  const [model, shaders, { terrain }, { data2d, halves, heights }, { rivers }] = await Promise.all([
    import("/projects/four-rivers/model.js"),
    import("/projects/four-rivers/shaders.js"),
    import("/projects/lake-bonneville/terrain.js"),
    import("/projects/lake-bonneville/grids.js"),
    import("/projects/four-rivers/rivers.js"),
  ]);
  const { FT, acresAt, toKey, fromKey } = model;
  const facts = await model.list();

  const world = makeWorld({ id: 26, sky: "night", fog: 0 });
  // Only the sky stays from the shared West: each river stands on its own ground.
  for (const child of world.scene.children.slice()) if (child !== world.sky) world.scene.remove(child);

  const uniforms = {
    uAbove: { value: null }, uRiver: { value: null }, uJoin: { value: null }, uRamp: { value: null },
    uFrame: { value: new THREE.Vector4() }, uCoarse: { value: new THREE.Vector4() }, uCells: { value: new THREE.Vector2() },
    uBack: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) },
    uWater: { value: IDLE }, uTilt: { value: 0 }, uTime: { value: 0 }, uHaze: { value: 14 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: shaders.landVertex, fragmentShader: shaders.shared + FRAGMENT });

  let name = "sevier", data, info, land, feet = 0, rise = null, asked = 0, loading = "", inside = false, opened = false;

  // Scene x and z from map meters east and south of the northwest corner, and back.
  const sceneX = (x) => x / 1000 + uniforms.uFrame.value.x, sceneZ = (y) => y / 1000 + uniforms.uFrame.value.y;
  const mapX = (x) => (x - uniforms.uFrame.value.x) * 1000, mapY = (z) => (z - uniforms.uFrame.value.y) * 1000;
  const reachFoot = () => Math.max(1, Math.ceil(uniforms.uWater.value / FT - .001));
  function topAt(x, z) {
    const spot = data.probe(mapX(x), mapY(z));
    if (!spot) return 0;
    const water = uniforms.uWater.value;
    return shaders.press(spot.join <= reachFoot() ? Math.max(spot.above, water) : spot.above) * shaders.LIFT;
  }

  // The opening view turns the river until it fills the part of the window that the title and panel leave free.
  function frame() {
    const W = innerWidth, H = innerHeight, phone = W <= 720, style = rivers[name];
    const free = phone ? { left: 16, right: W - 16, top: 225, bottom: H * .64 - 34 } : { left: W > 1100 ? 320 : 40, right: W - 345, top: 95, bottom: H - 130 };
    const eye = new THREE.PerspectiveCamera(34, W / H, .01, 500), point = new THREE.Vector3();
    const spots = data.info.path.filter((_, i) => i % 6 === 0).map(([x, y]) => [sceneX(x), sceneZ(y)]);
    const fit = (turn) => {
      const v = { target: new THREE.Vector3(), dist: 16 }, a = turn * RAD, pitch = style.pitch * RAD;
      const back = new THREE.Vector3(-Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch));
      for (let round = 0; round < 8; round++) {
        eye.position.copy(v.target).addScaledVector(back, v.dist);
        eye.lookAt(v.target);
        eye.updateMatrixWorld();
        let left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
        for (const [x, z] of spots) {
          point.set(x, 0, z).project(eye);
          const px = (point.x + 1) * W / 2, py = (1 - point.y) * H / 2;
          left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
        }
        const scale = 2 * v.dist * Math.tan(eye.fov / 2 * RAD) / H;
        const side = ((left + right) / 2 - (free.left + free.right) / 2) * scale;
        const ahead = -((top + bottom) / 2 - (free.top + free.bottom) / 2) * scale / Math.sin(pitch);
        v.target.x += Math.cos(a) * side + Math.sin(a) * ahead;
        v.target.z += Math.sin(a) * side - Math.cos(a) * ahead;
        v.dist = Math.min(68, Math.max(3, v.dist * Math.max((right - left) / (free.right - free.left), (bottom - top) / (free.bottom - free.top))));
      }
      return { turn, dist: v.dist, view: { look: v.target, pos: v.target.clone().addScaledVector(back, v.dist) } };
    };
    const turns = free.right - free.left > free.bottom - free.top ? [style.turn] : [0, 30, 60, 90, 270, 300, 330];
    const best = turns.map(fit).reduce((a, b) => b.dist < a.dist ? b : a);
    uniforms.uSun.value.set(Math.sin(best.turn * RAD) * .77, .64, -Math.cos(best.turn * RAD) * .77).normalize();
    world.view = best.view;
  }

  function show(next, key) {
    for (const k of ["uAbove", "uRiver", "uJoin", "uRamp"]) uniforms[k].value?.dispose();
    name = key;
    data = next;
    info = data.info;
    const w = info.cols * info.cell / 1000, h = info.rows * info.cell / 1000, style = rivers[name];
    uniforms.uFrame.value.set(-w / 2, -h / 2, w, h);
    uniforms.uCoarse.value.set(info.gridCols, info.gridRows, info.grid / 1000, 0);
    uniforms.uCells.value.set(info.cols, info.rows);
    uniforms.uAbove.value = heights(data.above, info.cols, info.rows, (m) => m);
    uniforms.uAbove.value.anisotropy = 4;
    uniforms.uRiver.value = data2d(halves(data.river.slice()), info.gridCols, info.gridRows, THREE.RedFormat, THREE.HalfFloatType);
    // A shoreline runs between a wet cell and a dry one, so let water reach one cell further.
    const { join } = data, reach = join.slice(), across = info.cols;
    for (let i = across + 1; i < join.length - across - 1; i++) {
      const a = Math.min(join[i - 1], join[i + 1]), b = Math.min(join[i - across], join[i + across]), m = a < b ? a : b;
      if (m < reach[i]) reach[i] = m;
    }
    const joined = data2d(reach, info.cols, info.rows, THREE.RedFormat, THREE.UnsignedByteType);
    joined.minFilter = joined.magFilter = THREE.NearestFilter;
    uniforms.uJoin.value = joined;
    const stops = style.ramp.split(" ").map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))), key256 = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const t = i / 255 * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t));
      key256.set([...stops[k].map((v, j) => Math.round(v + (stops[k + 1][j] - v) * (t - k))), 255], i * 4);
    }
    const ramp = data2d(key256, 256, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    ramp.colorSpace = THREE.SRGBColorSpace;
    uniforms.uRamp.value = ramp;
    uniforms.uBack.value.setStyle("#" + style.ramp.split(" ").at(-1));
    const sky = world.sky.material.uniforms;
    sky.horizon.value.copy(uniforms.uBack.value);
    sky.low.value.copy(uniforms.uBack.value);
    sky.high.value.set("#0d0920");
    sky.zen.value.set("#04030b");
    sky.starsOn.value = .55;
    if (land) {
      world.scene.remove(land);
      land.geometry.dispose();
    }
    land = terrain(material, uniforms.uFrame.value.toArray(), { small: .32, levels: 7, low: -.4, high: 2.2 });
    world.scene.add(land);
    frame();
    tags();
    setWater(feet);
  }

  // Towns as the standalone page places them; river miles count from where the river enters, as on the posters.
  function tags() {
    const list = rivers[name].towns.map(([text, x, y]) => ({ text, x, y, prio: 0 }));
    for (let mile = 5; mile <= Math.floor(info.miles); mile += 5) {
      const [x, y] = info.path[Math.min(info.path.length - 1, Math.round(mile * 1609.344 / 50))];
      list.push({ text: (mile === 5 ? "Mile " : "") + mile, x, y, prio: 1 });
    }
    for (const l of list) l.p = new THREE.Vector3(sceneX(l.x), 0, sceneZ(l.y));
    world.labels.length = 0;
    world.labels.push(...list);
    if (inside) {
      $("labels").replaceChildren(...list.map((l) => (l.el = Object.assign(document.createElement("div"), { className: "label", textContent: l.text }))));
    }
  }

  const shownFeet = () => feet < 10 ? Math.round(feet * 10) / 10 : Math.round(feet);
  function areaText() {
    const more = acresAt(info, Math.max(1, shownFeet())) - acresAt(info, 1);
    return feet <= 1 ? "None yet" : fmt(more < 1000 ? Math.round(more / 10) * 10 : Math.round(more / 100) * 100) + " acres";
  }
  const riseText = () => shownFeet() ? "+" + shownFeet() + " ft" : "River level";

  function setWater(value, fromSlider) {
    feet = Math.min(30, Math.max(0, value));
    uniforms.uWater.value = Math.max(IDLE, feet * FT);
    for (const l of world.labels) l.p.y = topAt(l.p.x, l.p.z) + .03;
    world.pickRev = (world.pickRev ?? 0) + 1;
    if (!$("d26-water")) return;
    if (!fromSlider) $("d26-water").value = Math.round(toKey(feet) * 1000);
    $("d26-water").setAttribute("aria-valuetext", shownFeet() ? shownFeet() + " feet above the river" : "River level");
    $("d26-rise").textContent = riseText();
    $("d26-area").textContent = areaText();
  }

  // The water climbs evenly along the color key, so the low feet, where the old channels are, pass slowly.
  function climb(to, seconds) {
    if (ctx.reducedMotion.matches) return setWater(to);
    rise = { from: toKey(feet), to: toKey(to), t: 0, seconds };
    label();
  }
  function halt() {
    rise = null;
    label();
  }
  function label() {
    if (!$("d26-raise")) return;
    $("d26-raise").textContent = rise ? "Stop" : "Raise";
    $("d26-raise").setAttribute("aria-label", rise ? "Stop raising the water" : "Raise the water");
  }

  async function open(key) {
    const mine = ++asked;
    halt();
    if (key === name) { loading = ""; return status(); }
    loading = key;
    status();
    try {
      const next = await model.load(key, facts[key]);
      if (mine !== asked) return;
      loading = "";
      show(next, key);
      if (inside) {
        ctx.renderPanel();
        ctx.flyTo(world.view, 1.6);
      }
    } catch (error) {
      if (mine !== asked) return;
      loading = "";
      console.error(error);
      status("That river could not load.");
    }
  }
  function status(problem) {
    const line = $("d26-status");
    if (line) line.textContent = problem ?? (loading ? `Loading the ${rivers[loading].name}…` : rivers[name].where);
    for (const b of document.querySelectorAll("[data-d26]")) {
      const on = b.dataset.d26 === (loading || name);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }

  show(await model.load(name, facts[name]), name);
  if (ctx.reducedMotion.matches) setWater(5);

  const helper = new THREE.PerspectiveCamera();
  Object.assign(world, {
    near: .01, far: 200, minDist: .35, maxDist: 70, labelRange: 90, dof: false, bloomStrength: .3, labelTone: "",
    beforeRender(camera, renderer, w, h) {
      // A portal view bends the near plane, which would skew the culling, so the squares are chosen with a plain copy.
      camera.updateMatrixWorld();
      helper.copy(camera, false);
      helper.updateProjectionMatrix();
      land.choose(helper, 0, Math.min(2.2, Math.max(1.3, h / 430)));
      uniforms.uHaze.value = Math.max(8, camera.position.length() * 1.15);
    },
    update(dt) {
      if (!ctx.reducedMotion.matches) uniforms.uTime.value += dt;
      if (!rise) return;
      rise.t = Math.min(1, rise.t + dt / rise.seconds);
      setWater(fromKey(rise.from + (rise.to - rise.from) * rise.t));
      if (rise.t === 1) halt();
    },
    enter() {
      inside = true;
      if (!opened && !ctx.reducedMotion.matches && feet === 0) climb(5, 5);
      opened = true;
      // the portal from the West is aimed at the first river's frame
      if (name !== "sevier") ctx.flyTo(world.view, 1.2);
    },
    async tour() {
      if (rise && name === "sevier") return;
      await open("sevier");
      setWater(0);
      climb(5, 5);
    },
    leave() {
      inside = false;
      halt();
      // the explorer keeps a label's last screen spot, and would not place its next element if the view matched
      for (const l of world.labels) l._x = l._y = undefined;
    },
    pick(raycaster) {
      const hit = marchHeight(raycaster, topAt, 200, .008);
      const spot = hit && data.probe(mapX(hit.x), mapY(hit.z));
      if (!spot) return null;
      const up = spot.above / FT, reach = spot.join;
      const height = up < .5 ? "At river level" : fmt(up < 30 ? Math.round(up) : Math.round(up / 5) * 5) + " ft above the river";
      const water = reach === 255 ? "Beyond the reach of a 40 ft rise"
        : up < feet && reach > Math.max(1, Math.ceil(feet)) ? "Low, but cut off from the river until +" + reach + " ft"
          : reach <= 1 ? "In or beside the channel" : "Water arrives at about +" + reach + " ft";
      return `<b>${height}</b><br>${water}<br>Ground at ${fmt(Math.round((spot.river + spot.above) / FT))} ft`;
    },
    panel() {
      const stops = rivers[name].ramp.split(" ").map((c) => "#" + c).join(", ");
      const buttons = Object.keys(SHORT).map((k) =>
        `<button type="button" data-d26="${k}" id="d26-${k}" style="padding:4px 0;font-size:11px;letter-spacing:0;font-stretch:70%">${SHORT[k]}</button>`).join("");
      const ticks = [["River", 0], ["1", 1], ["5", 5], ["10", 10], ["20", 20], ["30 ft", 30]].map(([text, at]) =>
        `<span style="position:absolute;left:${(toKey(at) * 100).toFixed(1)}%;white-space:nowrap;transform:translateX(-${(toKey(at) * 100).toFixed(1)}%)">${text}</span>`).join("");
      return `<h4>Water above the river</h4>
        <div role="group" aria-label="River" style="display:grid;grid-template-columns:repeat(4,auto);gap:4px">${buttons}</div>
        <div id="d26-status" role="status" style="margin-top:5px;font-size:12px;opacity:.72"></div>
        <div class="row" style="margin-top:8px"><span class="big" id="d26-rise" style="min-width:112px">${riseText()}</span><span><b id="d26-area">${areaText()}</b><br>of new ground reached</span></div>
        <div aria-hidden="true" style="height:9px;border-radius:5px;margin-top:6px;border:1px solid rgba(244,239,230,.25);background:linear-gradient(90deg, ${stops})"></div>
        <input id="d26-water" type="range" min="0" max="1000" aria-label="Water level above the river" style="display:block;margin:2px 0 0">
        <div aria-hidden="true" style="position:relative;height:15px;font-size:10.5px;opacity:.7">${ticks}</div>
        <div class="row" style="margin-top:6px"><button type="button" id="d26-raise" aria-label="Raise the water" style="flex:none;min-width:92px">Raise</button><span class="hint" style="margin:0;font-size:11.5px">Height above the river, not a flood forecast.</span></div>
        <div class="credit">USGS 3DEP 1 m lidar at 5 m; USGS National Hydrography Dataset channel lines. Heights 14x, hills over 100 ft pressed down.</div>`;
    },
    bind() {
      for (const b of document.querySelectorAll("[data-d26]")) b.onclick = () => open(b.dataset.d26);
      $("d26-water").oninput = (e) => { halt(); setWater(fromKey(e.target.value / 1000), true); };
      $("d26-raise").onclick = () => {
        if (rise) return halt();
        if (feet > 29.5) setWater(0);
        climb(30, 11 * (1 - toKey(feet)) + 1);
      };
      status();
      label();
      setWater(feet);
    },
  });
  return world;
}
