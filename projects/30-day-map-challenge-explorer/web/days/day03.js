// Day 3: every weekly drought map since 2000, stacked into a block with time as height. The data, the ray-marched
// solid and its light come from the full scene, /projects/drought-block/, on a coarser grid. One unit is 10 km.
const SCENE = "/projects/drought-block/";
const PAPER = "#ece7da";   // the horizon of the explorer's paper sky, so the floor runs into it

export default async function build(ctx) {
  const { THREE, $ } = ctx;
  const [{ load }, { createBlock }, M] = await Promise.all([import(`${SCENE}scene.js`), import(`${SCENE}block.js`), import(`${SCENE}model.js`)]);
  const data = await load(() => {}, "low"), { facts, shares, play } = data, LAST = facts.weeks - 1;
  const kit = createBlock(data, { tier: matchMedia("(pointer: coarse)").matches ? "low" : "high", paper: PAPER, plain: true }), { uniforms: U, size, week: tall } = kit;

  const none = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(9, 3));
  none.userData.hv = () => 0;
  const world = ctx.makeWorld({ id: 3, sky: "paper", hudTone: "paper", labelTone: "day", geo: none, fog: 0.00001, dof: false, bloomStrength: 0 });
  for (const mesh of world.scene.children) if (mesh !== world.sky) mesh.visible = false;
  kit.floor.geometry.scale(1400, 1, 1400);
  world.scene.add(kit.floor, kit.block, kit.plate);

  const pen = (points, color, px, opacity, order) => {
    const m = new ctx.LineMaterial({ color, linewidth: px, transparent: true, opacity, depthWrite: false, fog: false });
    const line = new ctx.LineSegments2(new ctx.LineSegmentsGeometry().setPositions(points), m);
    line.frustumCulled = false;
    line.renderOrder = order;
    world.scene.add(line);
    world.lineMats.push(m);
    return line;
  };
  const { basins, states, edge, ring } = data.lines;
  pen(kit.segments(basins, 0.05), 0x5b4a36, 1, 0.34, 1);
  pen(kit.segments(states, 0.06), 0x3a2c1e, 1.6, 0.5, 1);
  pen(kit.segments(edge, 0.05), 0x3a2c1e, 1.4, 0.6, 1);
  const atCut = [pen(kit.segments(basins, 0.06), 0x2b1d12, 1, 0.42, 7), pen(kit.segments(states, 0.07), 0x1d120a, 1.8, 0.72, 7), pen(kit.segments(edge, 0.05), 0x2b1d12, 1.6, 0.8, 7)];
  const weekOfYear = (y) => (Date.UTC(y, 0, 1) - Date.parse(facts.first)) / 604800000;
  const rings = [2005, 2010, 2015, 2020, 2025].map((y) => ({ w: weekOfYear(y), line: pen(kit.segments(ring, kit.heightOf(weekOfYear(y))), 0x4a3826, 1.2, 0.42, 3) }));

  // Years stand beside whichever side of the block is leftmost.
  const hull = ring.flat().filter((_, i) => i % 4 === 0).map((p) => kit.place(...p));
  const years = [2000, 2005, 2010, 2015, 2020, 2025].map((y) => ({ text: String(y), p: new THREE.Vector3(), w: Math.max(0, weekOfYear(y)), prio: 1 }));
  const cities = ["Seattle", "Portland", "Boise", "Salt Lake City", "Reno", "Los Angeles", "Phoenix"].map((n) => { const [x, z] = kit.place(...facts.cities[n]); return { text: n, p: new THREE.Vector3(x, 0, z), prio: 2 }; });
  world.labels = [...years, ...cities];
  world.labelRange = 3000;

  let cls = 2, shown = 2, week = LAST, drawn = -1, playing = false, fresh = true;
  const pct = (n) => `${n > 0 && n < 0.95 ? n.toFixed(1) : Math.round(n)}%`, name = () => `${M.CLASSES[cls]}${cls < 4 ? " or worse" : ""}`;
  function setWeek(w) {
    week = Math.max(0, Math.min(LAST, w));
    const n = Math.round(week);
    if (n === drawn) return;
    drawn = n;
    kit.setWeek(play.seek(n), n);
    for (const line of atCut) line.position.y = U.uCut.value;
    for (const r of rings) r.line.visible = r.w < n;
    for (const l of cities) l.p.y = U.uCut.value;
    read();
  }
  function read() {
    if (!$("d03-when")) return;
    const share = shares.west(cls, drawn);
    $("d03-when").textContent = M.say(facts, drawn);
    $("d03-share").textContent = `${pct(share)} of the land at ${name()}`;
    $("d03-time").value = drawn;
    $("d03-time").setAttribute("aria-valuetext", `${M.say(facts, drawn)}, ${pct(share)} of the land at ${name()}`);
    $("d03-needle").setAttribute("transform", `translate(${(drawn / LAST * 266).toFixed(1)} 0)`);
    $("d03-play").textContent = playing ? "Pause" : "Play";
  }
  const chart = () => {
    let html = "";
    for (let c = cls; c < 5; c++) {
      let d = "M0 40";
      for (let w = 0; w <= LAST; w += 5) d += `L${(w / LAST * 266).toFixed(1)} ${(40 - shares.west(c, w) * 0.4).toFixed(1)}`;
      html += `<path d="${d}L266 40Z" fill="${M.INKS[c]}"/>`;
    }
    return html;
  };

  world.panel = () => `<div class="row" style="justify-content:space-between"><b id="d03-when"></b><button id="d03-play" type="button"></button></div>
    <div id="d03-share"></div>
    <svg viewBox="0 0 266 41" width="100%" style="display:block;margin-top:6px" aria-hidden="true"><g id="d03-chart">${chart()}</g><path id="d03-needle" d="M0 0V41" stroke="currentColor" stroke-width="1.5"/></svg>
    <input id="d03-time" type="range" min="0" max="${LAST}" step="1" aria-label="Week at the top of the block">
    <h4>Solid at</h4>
    <div class="row" role="group" aria-label="Show drought at this class or worse">${[1, 2, 3, 4].map((c) => `<button type="button" data-d03="${c}" class="${c === cls ? "on" : ""}" aria-pressed="${c === cls}" aria-label="${M.CLASSES[c]}, ${M.WORDS[c]} drought${c < 4 ? ", or worse" : ""}" style="flex:1;padding:6px 2px"><span style="display:block;height:9px;margin:0 4px 4px;border-radius:2px;background:linear-gradient(90deg,${M.INKS.slice(c).map((ink, i, l) => `${ink} ${i / l.length * 100}% ${(i + 1) / l.length * 100}%`).join(",")})"></span>${M.CLASSES[c]}${c < 4 ? "+" : ""}</button>`).join("")}</div>
    <div class="hint">One thin layer for each week, the oldest at the floor.</div>
    <div class="credit">U.S. Drought Monitor: National Drought Mitigation Center (NDMC) at the University of Nebraska-Lincoln, USDA, NOAA and NASA. Data courtesy of NDMC. Basins: USGS. Lines and cities: U.S. Census Bureau.</div>`;
  world.bind = () => {
    $("d03-time").oninput = (e) => { playing = false; setWeek(Number(e.target.value)); read(); };
    $("d03-play").onclick = () => { playing = !playing; if (playing && week >= LAST) setWeek(0); read(); };
    for (const b of document.querySelectorAll("[data-d03]")) b.onclick = () => {
      cls = Number(b.dataset.d03);
      if (ctx.reducedMotion.matches) kit.setClass(shown = cls);
      for (const o of document.querySelectorAll("[data-d03]")) { o.classList.toggle("on", o === b); o.setAttribute("aria-pressed", String(o === b)); }
      $("d03-chart").innerHTML = chart();
      read();
    };
    read();
  };

  // The block builds from the floor up on the first visit.
  world.enter = () => { if (!fresh) return; fresh = false; if (!ctx.reducedMotion.matches) { setWeek(0); playing = true; } read(); };
  world.leave = () => { playing = false; setWeek(LAST); for (const l of world.labels) l._x = undefined; };
  world.update = (dt) => {
    if (playing) { setWeek(week + dt * 170); if (week >= LAST) { playing = false; read(); } }
    if (shown !== cls) { shown = Math.abs(cls - shown) < 0.01 ? cls : shown + (cls - shown) * (1 - Math.exp(-dt * 7)); kit.setClass(shown); }
  };
  const right = new THREE.Vector3();
  world.beforeRender = (camera, renderer, w, h) => {
    U.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / h;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    let best = null, least = Infinity;
    for (const [x, z] of hull) { const s = x * right.x + z * right.z; if (s < least) { least = s; best = [x, z]; } }
    for (const l of years) l.p.set(best[0] - right.x * 9, l.w <= drawn ? kit.heightOf(l.w) - 1 : -9999, best[1] - right.z * 9);
  };

  // The class under the pointer: on the cut, or on the solid below it.
  const { data: V, size: [nx, ny] } = data.volume;
  world.pick = (ray) => {
    const { origin: o, direction: d } = ray.ray, top = U.uCut.value, near = Math.max(0, d.y < 0 && o.y > top ? (top - o.y) / d.y : 0);
    for (let t = near, end = near + 420; t < end; t += t === near ? 0.01 : 0.6) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < 0) return null;
      if (y > top + 0.01) continue;
      const [kx, ky] = kit.kilometers(x, z), cx = Math.floor(kx / 2), cy = Math.floor(ky / 2);
      if (cx < 0 || cy < 0 || cx >= M.COLS || cy >= M.ROWS || !(data.edge[cy * M.COLS + cx] > 0)) continue;
      const face = y > top - 0.05, w = face ? drawn : Math.min(drawn, Math.floor(y / tall));
      if (!face && V[(Math.floor(w / data.deep) * ny + Math.floor(cy / data.wide)) * nx + Math.floor(cx / data.wide)] < (cls + 0.5) * 51) continue;
      const v = M.core(data.weeks, cx, cy)[w], b = data.basinAt(cx, cy) - 1;
      return `<b>${M.say(facts, w)}</b><br>${v ? `${M.CLASSES[v - 1]}, ${M.WORDS[v - 1]}` : "no drought or dryness"}${b < 0 ? "" : `<br>${facts.basins[b].name}: ${pct(shares.basin(b, cls, w))} of the basin at ${name()}`}`;
    }
    return null;
  };

  // On a narrow screen the block starts farther back, in the space between the title and the panel.
  const turn = 207 * Math.PI / 180, up = 20 * Math.PI / 180;
  Object.defineProperty(world, "view", { get() {
    const narrow = innerWidth < 0.8 * innerHeight;
    let far = narrow ? 900 : 430, y = size.y * (narrow ? 0.36 : 0.40);
    if (innerWidth <= 720) {
      // the button rows end at 183 px once the world is open, which a direct link has not measured yet
      const top = 183 + 64, bottom = innerHeight * 0.64 - 20;
      const tall = size.y * Math.cos(up) + size.z * Math.sin(up), px = Math.max(90, bottom - top);
      far = Math.max(900, tall * innerHeight / px / (2 * Math.tan(17 * Math.PI / 180)));
      y = size.y / 2 - (innerHeight - top - bottom) / 2 * tall / px / Math.cos(up);
    }
    return { look: new THREE.Vector3(0, y, 0), pos: new THREE.Vector3(Math.sin(turn) * Math.cos(up) * far, y + Math.sin(up) * far, -Math.cos(turn) * Math.cos(up) * far) };
  } });
  Object.assign(world, { near: 0.5, far: 20000, minDist: 20, maxDist: 2000 });
  kit.setClass(cls);
  setWeek(LAST);
  return world;
}
