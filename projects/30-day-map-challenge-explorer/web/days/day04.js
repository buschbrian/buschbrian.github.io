// Day 4: every Utah wildfire start of 1992-2024 with a known cause, over the shared terrain. A start lights up on the
// ground where it was found and rises as time passes, so height is time, as in /projects/wildfire-starts/, whose packed
// records, readers and cause colors this world uses.

const DATA = "/projects/wildfire-starts/data/";
const DECK = 16, TALL = 230;   // km: above the highest peak at 3x, then the rise that 33 years covers
const RATE = 365.25;           // days of record per second of Play
const INK = ["#e8b030", "#e5482f"];
const TOWNS = ["Salt Lake City", "Logan", "Vernal", "Price", "Delta", "Moab", "Cedar City", "St. George"];

// Albers equal-area conic on GRS80, both ways, in meters: Snyder, Map Projections (1987), chapter 14. The records are
// packed in the full scene's own Albers frame, which is not the terrain's, so each one goes back through lon and lat.
export function albers(proj) {
  const P = Object.fromEntries(proj.split(" ").filter((s) => s.includes("=")).map((s) => s.replace("+", "").split("=")));
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2), r = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const q = (p) => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); };
  const p1 = +P.lat_1 * r, p2 = +P.lat_2 * r, p0 = +P.lat_0 * r, l0 = +P.lon_0 * r;
  const n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)), C = m(p1) ** 2 + n * q(p1);
  const rho0 = a * Math.sqrt(C - n * q(p0)) / n;
  return {
    forward(lon, lat) {
      const rho = a * Math.sqrt(C - n * q(lat * r)) / n, th = n * (lon * r - l0);
      return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
    },
    inverse(x, y) {
      const rho = Math.hypot(x, rho0 - y), th = Math.atan2(x, rho0 - y), want = (C - (rho * n / a) ** 2) / n;
      let p = Math.asin(want / 2);
      for (let i = 0; i < 6; i++) p += (want - q(p)) * (1 - e2 * Math.sin(p) ** 2) ** 2 / (2 * (1 - e2) * Math.cos(p));
      return [(l0 + th / n) / r, p / r];
    },
  };
}

// The full scene's 16-bit frame to the terrain's x (east) and z (south), in kilometers.
export function placer(box, fromProj, toProj) {
  const from = albers(fromProj), to = albers(toProj), [x0, y0, x1, y1] = box;
  return (u, v) => {
    const [x, y] = to.forward(...from.inverse(x0 + u / 65535 * (x1 - x0), y1 - v / 65535 * (y1 - y0)));
    return [x / 1000, -y / 1000];
  };
}

export default async function build(ctx) {
  const { THREE, makeWorld, draped, surf, terrain, json, $, fmt, reducedMotion, renderer } = ctx;
  const gz = async (name) => {
    const res = await fetch(DATA + name);
    if (!res.ok) throw new Error(name + " " + res.status);
    return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  };
  const [model, bytes, names, lines, facts, plan] = await Promise.all([
    import("/projects/wildfire-starts/model.js"), gz("starts.gz"), json(DATA + "names.json"), json(DATA + "lines.json"),
    json(DATA + "facts.json"), json("/projects/wildfire-starts/pipeline/plan.json"),
  ]);
  const { LAST, between, dayNumber, say, clock, acresText, readStarts } = model;
  const starts = readStarts(bytes);
  const place = placer(plan.box, plan.crs, terrain.proj);

  const world = makeWorld({ id: 4, sky: "night", tint: [0.40, 0.45, 0.56], sat: 0.3, fog: 0.00022, bloomStrength: 0.55, dof: false });   // the lights write no depth, so depth of field would blur them by the ground behind
  const hv = world.hv;

  // ---- the state line and a few towns, from the full scene's own lines ----
  const path = (s) => { const out = []; for (let i = 0; i < s.length; i += 2) { const [x, z] = place(s[i], s[i + 1]); out.push(x, -z); } return out; };
  draped(world, lines.state.map(path), { color: "#aab8d6", px: 1.5, lift: 0.3, maxStep: 2 });
  const towns = TOWNS.filter((name) => lines.towns[name]).map((name) => {
    const [x, z] = place(...lines.towns[name]);
    return { text: name, prio: 1, p: new THREE.Vector3(x, surf(hv, x, z) + 1, z) };
  });

  // ---- the starts with a known cause, in date order, in one Points object ----
  const known = [];
  for (let i = 0; i < starts.n; i++) if (starts.cause[i] < 2) known.push(i);
  const n = known.length, pos = new Float32Array(n * 3), about = new Float32Array(n * 3);
  known.forEach((i, k) => {
    const [x, z] = place(starts.u[i], starts.v[i]), m = starts.minute[i];
    pos.set([x, surf(hv, x, z), z], k * 3);
    about.set([starts.day[i] + (m === 65535 ? 0.5 : m / 1440), Math.max(0, starts.logAcres(i) + 1), starts.cause[i]], k * 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("about", new THREE.BufferAttribute(about, 3));   // day, size from acres, cause
  const U = { now: { value: LAST }, span: { value: LAST }, shown: { value: new THREE.Vector2(1, 1) }, flare: { value: 70 }, scale: { value: 1000 } };
  // Premultiplied "over" with a low alpha: a pile of one color settles at that color instead of adding up to white.
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec3 about;
      uniform float now, span, flare, scale; uniform vec2 shown;
      varying vec3 vColor; varying float vDim;
      void main() {
        float age = now - about.x, on = age < 0.0 ? 0.0 : (about.z < 0.5 ? shown.x : shown.y);
        if (on <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        float a = age / span, fresh = exp(-age / flare), big = about.y;
        float y = mix(position.y + 0.6, ${DECK.toFixed(1)}, smoothstep(0.0, 0.045, a)) + a * ${TALL.toFixed(1)};
        vec4 mv = modelViewMatrix * vec4(position.x, y, position.z, 1.0);
        gl_Position = projectionMatrix * mv;
        float r = (0.66 + 0.2 * pow(big, 1.3)) * (1.0 + 1.4 * fresh), px = r * scale / -mv.z;
        vDim = on * min(1.0, 0.35 + px / 1.6);
        gl_PointSize = max(px, 1.0) * 3.2;
        vec3 tint = about.z < 0.5 ? vec3(1.0, 0.60, 0.10) : vec3(1.0, 0.115, 0.035);
        vColor = tint * (0.82 + 2.4 * fresh + 0.025 * big * big);
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vDim;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float c = exp(-r * r * 6.0) * smoothstep(1.0, 0.7, r) * vDim;
        gl_FragColor = vec4(vColor * c * 0.85, c * 0.6);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 3;
  world.scene.add(points);
  world.beforeRender = (camera, r, w, h) => { U.scale.value = h * camera.projectionMatrix.elements[5] / 2; };

  // ---- a year scale that rides up with the lights, outside the west side of the state ----
  const [ax, az] = place(...(() => {
    const [x, y] = albers(plan.crs).forward(-114.75, 39.3), [x0, y0, x1, y1] = plan.box;
    return [(x - x0) / (x1 - x0) * 65535, (y1 - y) / (y1 - y0) * 65535];
  })());
  const YEARS = [1992, 2000, 2008, 2016, 2024];
  const rule = new THREE.BufferGeometry();
  rule.setAttribute("position", new THREE.BufferAttribute(new Float32Array((YEARS.length + 1) * 6), 3));
  const ruler = new THREE.LineSegments(rule, new THREE.LineBasicMaterial({ color: "#aab8d6", transparent: true, opacity: 0.45, depthWrite: false }));
  ruler.frustumCulled = false;
  world.scene.add(ruler);
  const ticks = YEARS.map((year) => ({ text: String(year), prio: 0, maxDist: 0, p: new THREE.Vector3(ax - 9, 0, az), from: dayNumber(year) }));
  const foot = surf(hv, ax, az);
  const heightOf = (land, age) => {
    const a = age / LAST, s = Math.min(1, Math.max(0, a / 0.045));
    return land + 0.6 + (DECK - land - 0.6) * s * s * (3 - 2 * s) + a * TALL;
  };
  function scaleTo(day) {
    const at = rule.attributes.position;
    let top = foot;
    ticks.forEach((t, k) => {
      const age = day - t.from, y = age < 0 ? foot : heightOf(foot, age);
      t.p.y = y; t.maxDist = age < 0 ? 0 : 1e5;
      top = Math.max(top, y);
      at.setXYZ(2 * k, ax - (age < 0 ? 0 : 6), y, az); at.setXYZ(2 * k + 1, ax, y, az);
    });
    at.setXYZ(2 * YEARS.length, ax, foot, az); at.setXYZ(2 * YEARS.length + 1, ax, top, az);
    at.needsUpdate = true;
  }
  world.labels = [...ticks, ...towns];
  world.labelRange = 3000;

  // ---- the thread from a hovered start down to where it began ----
  const thread = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3)),
    new THREE.LineBasicMaterial({ color: "#f4efe6", transparent: true, opacity: 0.8, depthWrite: false }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.6, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#f4efe6", transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }));
  thread.frustumCulled = false;
  const unpick = () => { thread.visible = ring.visible = false; };
  unpick();
  ring.renderOrder = 5;
  world.scene.add(thread, ring);
  renderer.domElement.addEventListener("pointerleave", unpick);

  // ---- time and causes ----
  let day = LAST, playing = false, wait = 0;
  const show = [true, true], count = (c) => between(starts, c, 0, day);
  function readout() {
    if (!$("d04-when")) return;
    $("d04-when").textContent = day >= LAST ? "1992–2024" : say(day, { year: "numeric", month: "short", day: "numeric" });
    const slider = $("d04-time");
    if (playing || document.activeElement !== slider) slider.value = Math.floor(day);
    slider.setAttribute("aria-valuetext", say(Math.min(day, LAST - 1)));
    for (let c = 0; c < 2; c++) $("d04-n" + c).textContent = fmt(count(c));
    $("d04-play").textContent = playing ? "Pause" : "Play";
  }
  function setDay(v) {
    day = Math.min(LAST, Math.max(0, v));
    U.now.value = day;
    scaleTo(day);
    world.pickRev++;
    readout();
  }
  function setPlaying(on) { playing = on; wait = 0; readout(); }
  world.pickRev = 0;
  world.enter = () => {
    if (reducedMotion.matches) { playing = false; setDay(LAST); return; }
    setDay(0); setPlaying(true); wait = 0.5;
  };
  world.stop = () => { if (playing) setPlaying(false); };
  world.tour = () => { show.fill(true); world.pickRev++; choose(); };
  world.leave = () => { unpick(); if (playing) { playing = false; setDay(LAST); } };
  world.update = (dt) => {
    for (let c = 0; c < 2; c++) {
      const to = show[c] ? 1 : 0, from = U.shown.value.getComponent(c);
      U.shown.value.setComponent(c, reducedMotion.matches || Math.abs(to - from) < 0.01 ? to : from + (to - from) * Math.min(1, dt * 7));
    }
    if (!playing) return;
    if (reducedMotion.matches && wait > 0) { setPlaying(false); setDay(LAST); return; }
    if (wait > 0) { wait -= dt; return; }
    if (day + dt * RATE >= LAST) playing = false;
    setDay(day + dt * RATE);
  };
  reducedMotion.addEventListener("change", () => { if (reducedMotion.matches && playing) { playing = false; setDay(LAST); } });
  setDay(LAST);

  // ---- the view: fitted to the screen, shifted clear of the panel ----
  const AZ = 12 * Math.PI / 180, PITCH = 0.38;
  Object.defineProperty(world, "view", {
    get() {
      const aspect = innerWidth / innerHeight, phone = innerWidth <= 720, t = Math.tan(34 * Math.PI / 360);
      const dist = phone ? Math.max(1150, 650 / (2 * t * aspect)) : Math.max(1100, 800 / (2 * t * aspect));
      const fwd = new THREE.Vector3(Math.sin(AZ), 0, -Math.cos(AZ)), right = new THREE.Vector3(Math.cos(AZ), 0, Math.sin(AZ));
      const dir = fwd.clone().multiplyScalar(-Math.cos(PITCH)).setY(Math.sin(PITCH));
      const up = new THREE.Vector3().crossVectors(dir, right);
      const [cx, cz] = place(32768, 32768), tall = aspect < 1;   // on a tall window the panel sits below the block, not beside it
      const L = new THREE.Vector3(cx, 88, cz)
        .addScaledVector(right, tall ? -30 : 70 * dist / 1100)
        .addScaledVector(up, tall ? -0.07 * 2 * t * dist : 0);
      return { look: L, pos: L.clone().addScaledVector(dir, dist) };
    },
  });
  world.near = 1; world.far = 14000;
  world.minDist = 30; world.maxDist = 4200;

  // ---- hover: the lit start nearest the pointer's ray ----
  const at = new THREE.Vector3();
  const spot = (k, out) => {
    const age = day - about[k * 3];
    return age < 0 || !show[about[k * 3 + 2]] ? null : out.set(pos[k * 3], heightOf(pos[k * 3 + 1], age), pos[k * 3 + 2]);
  };
  world.pick = (raycaster) => {
    const { origin: o, direction: d } = raycaster.ray, px = 2 * Math.tan(34 * Math.PI / 360) / innerHeight;
    let best = -1, score = 9;   // pixels
    for (let k = 0; k < n; k++) {
      if (!spot(k, at)) continue;
      const x = at.x - o.x, y = at.y - o.y, z = at.z - o.z, along = x * d.x + y * d.y + z * d.z;
      if (along <= 0) continue;
      const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)) / along / px;
      const s = off - 0.6 * about[k * 3 + 1];   // a larger light is easier to catch
      if (off < 9 && s < score) { score = s; best = k; }
    }
    if (best < 0) { unpick(); return null; }
    const i = known[best], land = pos[best * 3 + 1];
    spot(best, at);
    const line = thread.geometry.attributes.position;
    line.setXYZ(0, at.x, land, at.z); line.setXYZ(1, at.x, at.y, at.z); line.needsUpdate = true;
    ring.position.set(at.x, land + 0.6, at.z);
    thread.visible = ring.visible = true;
    const kind = facts.starts.kinds[starts.kind[i]], m = starts.minute[i], a = starts.acres(i);
    const cause = starts.cause[i] === 0 ? "Natural cause" : `People: ${kind.startsWith("Missing") ? "no detail recorded" : kind.toLowerCase()}`;
    const name = names[i] ? `<b>${titled(names[i])}</b><br>` : "";
    return `${name}${say(starts.day[i])}${m === 65535 ? "" : `, ${clock(m)}`}<br><span style="color:${INK[starts.cause[i]]}">${cause}</span><br>${acresText(a)} ${a > 0.95 && a < 1.05 ? "acre" : "acres"}`;
  };

  world.panel = () => `<h4>Wildfire starts, 1992–2024</h4>
    <div class="row" style="justify-content:space-between"><span class="big" id="d04-when" style="font-size:26px"></span><button type="button" id="d04-play">Play</button></div>
    <input id="d04-time" type="range" min="0" max="${LAST}" step="1" value="${Math.floor(day)}" aria-label="Date">
    <div class="row" style="gap:4px" role="group" aria-label="Causes to show">${["both", "natural", "people"].map((k) =>
      `<button type="button" id="d04-${k}">${k}</button>`).join("")}</div>
    ${["Natural causes", "Caused by people"].map((label, c) => `<div class="row"><span class="sw" style="background:${INK[c]}"></span><span style="flex:1">${label}</span><b id="d04-n${c}"></b></div>`).join("")}
    <div class="hint">Height is time: each start lights up where it was found, then rises. Bigger lights are bigger fires.</div>
    <div class="credit">Fires: Karen C. Short, USDA Forest Service (FPA FOD, 7th edition). State line: UGRC. Towns: U.S. Census Bureau. Terrain: USGS 3DEP, 3x vertical.</div>`;
  const choose = () => {
    for (const [k, on] of [["both", show[0] && show[1]], ["natural", show[0] && !show[1]], ["people", !show[0] && show[1]]]) {
      $("d04-" + k)?.classList.toggle("on", on);
      $("d04-" + k)?.setAttribute("aria-pressed", String(on));
    }
    for (let c = 0; c < 2; c++) $("d04-n" + c).parentElement.style.opacity = show[c] ? 1 : 0.4;
  };
  world.bind = () => {
    $("d04-play").onclick = () => {
      if (!playing && day >= LAST) setDay(0);
      setPlaying(!playing);
    };
    $("d04-time").oninput = (e) => { playing = false; setDay(+e.target.value); };
    for (const [k, a, b] of [["both", true, true], ["natural", true, false], ["people", false, true]]) {
      $("d04-" + k).onclick = () => { show[0] = a; show[1] = b; world.pickRev++; unpick(); choose(); };
    }
    choose(); readout();
  };
  return world;
}

const PRETTY = { BRIANHEAD: "Brian Head", "RATTLE COMPLEX (RATTLE)": "Rattle Complex" };
const titled = (t) => PRETTY[t] ?? t.toLowerCase().replace(/(^|[\s(\-/])\w/g, (c) => c.toUpperCase());
