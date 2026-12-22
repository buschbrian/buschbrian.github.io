import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

const plants = [
  ["Tamarisk", "Fragrant flowers.", "tamarisk", "#B76C98"],
  ["Blackbrush", "Aromatic leaves.", "blackbrush", "#C6844F"],
  ["Shadscale and sand sage", "Crushed shadscale leaves can smell fishy. Sand sage has a pungent scent.", "shadscale-sandsage", "#F2E3BE"],
  ["Rabbitbrush", "Some people smell pineapple. Others smell rubber.", "rabbitbrush", "#E8D353"],
  ["Fremont cottonwood", "The buds have a fragrant resin.", "cottonwood", "#95C46D"],
  ["Bare rock", "Rain on dry ground brings the smell of wet soil.", "desert-rain", "#D9AD9E"],
  ["Pinyon and juniper", "Pinyon has an aromatic scent. The study found no reliable description for Utah juniper.", "pinyon-juniper", "#656F47"],
  ["Sagebrush", "Big sagebrush smells spicy and bitter.", "sagebrush", "#74B3B2"],
  ["Bigtooth maple and Gambel oak", "The study found no published scent description for either plant.", "maple-oak", "#E78674"],
  ["Ponderosa pine", "The bark smells of vanilla.", "ponderosa", "#4E8662"],
  ["Douglas-fir and white fir", "The needles smell of citrus when you break them.", "fir", "#609BB2"],
  ["Bristlecone and limber pine", "Freshly cut limber pine smells of turpentine. This describes the cut wood only.", "bristlecone", "#B9A0D7"],
  ["Other cover", "This group includes land outside the twelve classes on the poster.", null, "#424853"]
];
const $ = s => document.querySelector(s);
const canvas = $("#terrain"), chart = $("#profile"), depth = $("#depth");
const w = 797, h = 250, stride = 2390;
const x = i => (i - 398) * 0.12;
const z = j => (124.5 - j) * 0.12;
const y = ft => (ft - 6500) * 0.0003048 * 4;
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-60, 60, 30, -30, 1, 500);
const orbit = new OrbitControls(camera, canvas);
orbit.enablePan = false;
orbit.maxPolarAngle = 1.51;
orbit.minZoom = 0.6;
orbit.maxZoom = 7;
const groups = plants.map(() => []);
const colors = plants.map(p => new T.Color(p[3]));
let heights, cover, ground, walls, renderer, texture, selected = 9, focus = false;
const kind = (i, j) => cover[j * 3 * stride + i * 3];
const elevation = (i, j) => heights[j * w + i];

const keys = ["river", "blackbrush", "saltsand", "rabbitbrush", "cottonwood", "slickrock", "pj", "sage", "mapleoak", "ponderosa", "fir", "bristlecone", "other"];
const uniforms = {
  palette: { value: colors }, contours: { value: false }, chosen: { value: -1 }, band: { value: -1 }
};
const fmt = v => v.toLocaleString("en-US");
const level = $("#level");
const labels = [];
let probe = 398;
let inspecting = false;
const views = document.querySelectorAll(".views button");
let geo, boundary, climbing = false, animation;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const bins = new Map();
function mapPoint(col, row) {
  const i = Math.min(w - 2, Math.floor(col / 3)), j = Math.min(h - 2, Math.floor(row / 3));
  const a = col / 3 - i, b = row / 3 - j;
  const ft = T.MathUtils.lerp(
    T.MathUtils.lerp(elevation(i,j), elevation(i+1,j), a),
    T.MathUtils.lerp(elevation(i,j+1), elevation(i+1,j+1), a), b);
  return new T.Vector3(x(col / 3), y(ft) + 0.17, z(row / 3));
}

function locate() {
  const vertices = [];
  for (const ring of geo.rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
      for (let q = 0; q < count; q++) {
        for (const t of [q / count, (q + 1) / count]) {
          vertices.push(...mapPoint(T.MathUtils.lerp(a[0], b[0], t), T.MathUtils.lerp(a[1], b[1], t)).toArray());
        }
      }
    }
  }
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(vertices);
  boundary = new T.Plane(new T.Vector3(0, 0, -1), z(+depth.value));
  for (const [color, linewidth, order] of [[0xffffff,4,1],[0x102f28,1.8,2]]) {
    const material = new LineMaterial({ color, linewidth, clippingPlanes:[boundary], depthWrite:false });
    material.clipping = true;
    const line = new LineSegments2(geometry, material);
    line.renderOrder = order;
    scene.add(line);
  }
  for (const name of ["Kanab","Bryce Canyon City","Pink Cliffs","Elkheart Cliffs","Rainbow Point","Meeks Cliffs","Sunset Cliffs"]) {
    const [i,j] = geo.places[name] || geo.cliffs[name];
    const el = document.createElement("span");
    el.textContent = name;
    if (geo.cliffs[name]) el.className = "cliff";
    $("#labels").append(el);
    const leader = document.createElementNS("http://www.w3.org/2000/svg", "path");
    $("#leaders").append(leader);
    labels.push({ el, leader, point:mapPoint(i,j), row:j });
  }
}

function positionLabels() {
  const used = [];
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const pin = new T.Vector3(x(probe), y(elevation(probe,+depth.value)), z(+depth.value));
  pin.multiply(scene.scale).project(camera);
  $("#pin").hidden = !inspecting || Math.abs(pin.x) > 1 || Math.abs(pin.y) > 1;
  $("#pin").style.left = (1 + pin.x) * width / 2 + "px";
  $("#pin").style.top = (1 - pin.y) * height / 2 + "px";
  const outline = [[0,+depth.value],[w-1,+depth.value],[w-1,h-1],[0,h-1]].map(([i,j]) => {
    const p = new T.Vector3(x(i),0,z(j)).project(camera);
    return [(1+p.x)*width/2,(1-p.y)*height/2];
  });
  for (const { el, leader, point, row } of labels) {
    const p = point.clone().multiply(scene.scale).project(camera);
    const x = (1+p.x)*width/2, y = (1-p.y)*height/2;
    el.hidden = true;
    leader.setAttribute("d","");
    if (row < +depth.value*3 || Math.abs(p.x)>1 || Math.abs(p.y)>1) continue;
    const margin = el.textContent.length * 3.5 + 7;

    const edges = [];
    outline.forEach(([a,b],i) => {
      const [c,d] = outline[(i+1)%4];
      if (a !== c && (x-a)*(x-c) <= 0) edges.push(b+(d-b)*(x-a)/(c-a));
    });
    const above = Math.min(y,...edges)-height*0.085-20;
    const below = Math.max(y,...edges)+height*0.085+20;
    const preferTop = el.className === "cliff" && above > 13 && y-above < height*.46;
    const sign = preferTop || y-above < below-y ? -1 : 1;
    const outer = sign < 0 ? above : below;
    const near = used.find(([a,b,m]) => Math.abs(a-x)<m+margin && (b-y)*sign>0);
    const offset = near && width > 480 ? near[0]+(x >= near[0] ? 1 : -1)*(near[2]+margin)-x : 0;
    const left = T.MathUtils.clamp(x+offset,margin,width-margin);
    for (const delta of [outer-y,outer-y+25*sign,48*sign,-48*sign,78*sign]) {
      if (Math.abs(delta)>height*.46) continue;
      const top = y+delta;
      if (top < 13 || top > height-12 || (left > width-86 && top<64)) continue;
      if (used.some(([a,b,m]) => Math.abs(a-left)<m+margin && Math.abs(b-top)<23)) continue;
      used.push([left,top,margin]);
      el.hidden = false;
      el.style.left = left+"px";
      el.style.top = top+"px";
      leader.setAttribute("d","M"+left+","+top+" L"+x+","+y+" m-2,0 a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0");
      break;
    }
  }
  const n = new T.Vector3(geo.north[0],0,-geo.north[1]).transformDirection(camera.matrixWorldInverse);
  $("#north i").style.transform = "rotate(" + Math.atan2(n.x,n.y) + "rad)";
}

const rows = [];
const percent = ft => (ft-3700)/60 + "%";
const order = [];
const shortNames = ["Tamarisk","Blackbrush","Shadscale & sand sage","Rabbitbrush","Fremont cottonwood","Bare rock","Pinyon & juniper","Sagebrush","Maple & oak","Ponderosa pine","Douglas-fir & white fir","Bristlecone & limber pine","Other cover"];

function buildLadder() {
  for (const ft of [4000,6000,8000]) {
    const tick = document.createElement("i");
    tick.textContent = fmt(ft);
    tick.style.left = percent(ft);
    $("#axis div").append(tick);
  }
  order.push(...plants.slice(0,12).map((_,i) => i).sort((a,b) => geo.means[keys[b]]-geo.means[keys[a]]),12);
  for (const i of order) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = "<span></span><span class='track'></span><small></small>";
    b.firstChild.textContent = shortNames[i];
    b.onclick = () => select(i);
    b.title = plants[i][0];
    if (i === 12) b.className = "other";
    else {
      const [lo,hi] = geo.ranges[keys[i]];
      const mean = Math.round(geo.means[keys[i]]);
      b.title += " · " + fmt(lo) + "–" + fmt(hi) + " ft · Mean " + fmt(mean) + " ft";
      const track = b.querySelector(".track");
      track.style.setProperty("--swatch",plants[i][3]);
      track.innerHTML = "<i></i><b></b>";
      track.firstChild.style.left = percent(lo);
      track.firstChild.style.width = (hi-lo)/60 + "%";
      track.lastChild.style.left = percent(mean);
    }
    rows[i] = b;
    $("#ladder").append(b);
  }
}

function showBand(value) {
  const active = value > 0;
  if (active) level.value = value;
  uniforms.band.value = value;
  const counts = active ? bins.get(value) : groups.map(g => g.length);
  const total = counts.reduce((a,b) => a+b,0);
  const small = total < 30;
  const ranked = counts.map((n,i) => ({n,i})).filter(r => r.n).sort((a,b) => b.n-a.n);
  const share = n => small ? String(n) : n === 0 ? "0%" : n*100 < total ? "<1%" : (100*n/total).toFixed(1)+"%";
  $("#band").textContent = active ? fmt(value-100)+"–"+fmt(value+100)+" ft" : "Full block";
  $("#all").setAttribute("aria-pressed",String(!active));
  level.classList.toggle("idle",!active);
  level.setAttribute("aria-valuetext",$("#band").textContent);
  $("#ladder").classList.toggle("band",active);
  $("#ladder").style.setProperty("--low",percent(value-100));
  $("#column").textContent = small ? "Count" : active ? "Band" : "Block";
  $("#key").textContent = small ? "Only "+total+" samples in this band. The column shows counts." :
    active ? "The red line marks the band. The last column shows each group’s share of this band on the block." :
    "The last column shows each group’s share of the whole block. Select a row to see its plate.";
  for (const [i,b] of rows.entries()) {
    b.lastChild.textContent = share(counts[i]);
    b.setAttribute("aria-label",b.title+" · "+share(counts[i])+(small ? " samples" : " of "+(active ? "band" : "block")));
  }
  const mix = $("#mix");
  mix.replaceChildren();
  for (const {n,i} of ranked.slice(0,3)) {
    const b = document.createElement("button");
    b.type = "button";
    const dot = document.createElement("i");
    dot.style.background = plants[i][3];
    b.append(dot,shortNames[i]+" "+share(n)+(small ? " samples" : ""));
    b.onclick = () => select(i);
    mix.append(b);
  }
  $("#sample").textContent = fmt(total)+" samples · About "+fmt(Math.round(total*0.0144*10)/10)+" km² · "+(small ? "Too few samples for shares" : active ? "Full band before cutting" : "Full block before cutting");
  select(focus || !active ? selected : ranked[0].i);
}

function stop() {
  cancelAnimationFrame(animation);
  if (climbing) $("#announcement").textContent = $("#band").textContent + " · " + plants[selected][0];
  climbing = false;
  $("#play").textContent = "Play climb";
}

function climb() {
  if (climbing) return stop();
  climbing = true;
  $("#play").textContent = "Pause";
  depth.value = 0;
  cut();
  const start = performance.now();
  const steps = [5000,6000,7000,8000,9000];
  function tick(now) {
    const t = Math.min(1, (now - start) / 11000);
    const value = reduced.matches ? steps[Math.min(4, Math.floor(t * 5))] : 5000 + 100 * Math.round(40 * t);
    if (!reduced.matches) {
      const a = -1.28 + 1.02 * t;
      camera.position.set(135 * Math.sin(a), 65 + 12 * t, 135 * Math.cos(a));
      orbit.update();
    }
    if (value !== uniforms.band.value) showBand(value);
    if (t < 1) animation = requestAnimationFrame(tick);
    else stop();
  }
  tick(start);
}

function draw() {
  // Fit the whole block at the base zoom, including end-on views.
  camera.updateMatrixWorld();
  const m = camera.matrixWorldInverse.elements;
  const height = 96 * Math.abs(m[1]) + 10 * scene.scale.y * Math.abs(m[5]) + 30 * Math.abs(m[9]);
  const scale = Math.max(102 / canvas.clientWidth, (height + 3) / canvas.clientHeight);
  camera.left = -canvas.clientWidth * scale / 2;
  camera.right = -camera.left;
  camera.top = canvas.clientHeight * scale / 2;
  camera.bottom = -camera.top;
  camera.updateProjectionMatrix();
  positionLabels();
  renderer.render(scene, camera);
}

function select(index) {
  selected = index;
  const [name, description, file] = plants[index];
  $("#number").textContent = file ? "Plate " + String(order.indexOf(index) + 1).padStart(2, "0") + " / 12" : "Map key";
  $("#plate").hidden = !file;
  if (file && $("#plate").getAttribute("src") !== "plates/" + file + ".webp") {
    $("#plate").src = "plates/" + file + ".webp";
    $("#plate").alt = "Illustration of " + name;
  }
  $("aside h2").textContent = name;
  $("#scent").textContent = description;
  const samples = groups[index];
  const limit = p => 100 * Math.floor(samples[Math.ceil(samples.length*p)-1] / 100);
  const region = geo.ranges[keys[index]].map(fmt).join("–");
  const local = samples.length < 30 ? "Too few samples" : fmt(limit(.1)) + "–" + fmt(limit(.9)+100) + " ft";
  $("#range").textContent = "Middle 80% · Five parks " + region + " ft\nSmoothed block · " + local + " (" + fmt(samples.length) + " samples)";
  rows.forEach((b, i) => b.setAttribute("aria-pressed",String(i===index)));
  const empty = focus && uniforms.band.value > 0 && !bins.get(uniforms.band.value)[index];
  $("#focus").textContent = focus ? "Show all communities" : "Isolate this community";
  $("#focus").classList.toggle("active",focus);
  $("#absence").textContent = empty ? "No samples of this group in this band." : "";
  if (!climbing) $("#announcement").textContent = name + ". " + description + " " + $("#absence").textContent;
  uniforms.chosen.value = focus ? index : -1;
  profile();
  draw();
}

function profile() {
  const j = +depth.value;
  const width = chart.clientWidth, height = chart.clientHeight;
  chart.width = width * 2;
  chart.height = height * 2;
  const ctx = chart.getContext("2d");
  ctx.scale(2, 2);
  const level = ft => (10000 - ft) / 6000 * (height - 12) + 4;
  const step = (width - 52) / w;
  for (let i = 0; i < w; i++) {
    const k = kind(i, j);
    ctx.fillStyle = (focus && k !== selected) || (uniforms.band.value > 0 && (elevation(i,j) < uniforms.band.value - 100 || elevation(i,j) >= uniforms.band.value + 100)) ? "#dedacb" : plants[k][3];
    const top = level(elevation(i, j));
    ctx.fillRect(52 + i * step, top, step + 0.4, height - top - 3);
  }
  const ft = elevation(probe,j);
  const reading = (probe*0.12).toFixed(1)+" km · "+fmt(ft)+" ft · "+shortNames[kind(probe,j)];
  chart.setAttribute("aria-valuenow",probe);
  chart.setAttribute("aria-valuetext",reading);
  $(".hint").textContent = inspecting ? reading : "Drag to rotate · Select a patch or the cut face";
  $("#reading").textContent = inspecting ? reading : "Trace the profile to find a point on the cut face.";
  if (inspecting) {
    const px = 52 + probe * (width-52)/(w-1);
    ctx.fillStyle = "#173f34";
    ctx.fillRect(px,0,1.5,height);
    ctx.beginPath();
    ctx.arc(px,level(ft),4,0,Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (uniforms.band.value > 0) {
    ctx.fillStyle = "#b44925";
    ctx.fillRect(52, level(uniforms.band.value), width, 2);
  }
  ctx.font = "12px Inter, sans-serif";
  for (const ft of [5000, 7000, 9000]) {
    ctx.fillStyle = "#455d50";
    ctx.fillText(ft / 1000 + ",000 ft", 0, level(ft) + 3);
    ctx.fillStyle = "#24453833";
    ctx.fillRect(52, level(ft), width, 1);
  }
}

function cut() {
  const j = +depth.value;
  $("#distance").textContent = (j * 0.12).toFixed(1) + " km from southeast";
  boundary.constant = z(j);
  ground.geometry.setDrawRange(j * (w - 1) * 6, (h - 1 - j) * (w - 1) * 6);
  const vertices = [], shades = [], rim = [], tones = [];
  const bottom = y(3000);
  function edge(i, r, u, v, front) {
    const a = elevation(i, r), b = elevation(u, v);
    const add = (col, row, level) => {
      vertices.push(x(col), level, z(row));
      const c = front ? 0x986849 : 0x73513e;
      shades.push(...new T.Color(c).lerp(new T.Color(0xecd2a7), (level - bottom) / 10).toArray());
    };
    add(i, r, bottom); add(i, r, y(a)); add(u, v, y(b));
    add(i, r, bottom); add(u, v, y(b)); add(u, v, bottom);
  }
  for (let i = 0; i < w - 1; i++) {
    edge(i, j, i + 1, j, true);
    for (const [col, offset] of [[i,0],[i,0.42],[i+1,0],[i+1,0],[i,0.42],[i+1,0.42]]) {
      rim.push(x(col), y(elevation(col,j)) - offset, z(j) + 0.015);
      tones.push(...colors[kind(i,j)].toArray());
    }
    if (j < h - 1) edge(i, h - 1, i + 1, h - 1, false);
  }
  for (let r = j; r < h - 1; r++) {
    edge(0, r, 0, r + 1, false);
    edge(w - 1, r, w - 1, r + 1, false);
  }
  const lip = walls.children[0];
  lip.geometry.dispose();
  lip.geometry = new T.BufferGeometry();
  lip.geometry.setAttribute("position", new T.Float32BufferAttribute(rim, 3));
  lip.geometry.setAttribute("color", new T.Float32BufferAttribute(tones, 3));
  walls.geometry.dispose();
  walls.geometry = new T.BufferGeometry();
  walls.geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  walls.geometry.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  profile();
  draw();
}

// Approximate sky exposure from the highest surrounding slopes at several distances.
function relief() {
  const shades = new Float32Array(w*h*3);
  const directions = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let shade = 0;
      for (const [a,b] of directions) {
        let slope = 0;
        for (let r = 2; r <= 32; r *= 2) {
          const u = i+a*r, v = j+b*r;
          if (u<0 || v<0 || u>=w || v>=h) break;
          slope = Math.max(slope,(elevation(u,v)-elevation(i,j))/r);
        }
        shade += Math.atan(slope * .01016 / (a && b ? Math.SQRT2 : 1));
      }
      const light = Math.exp(-shade*.15);
      shades.set([light,light,Math.sqrt(light)],3*(j*w+i));
    }
  }
  return new T.BufferAttribute(shades,3);
}

function build() {
  const geometry = new T.PlaneGeometry(95.52, 29.88, w - 1, h - 1);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      pos.setXYZ(k, x(i), y(heights[k]), z(j));
      geometry.attributes.uv.setXY(k, (3 * i + 0.5) / stride, (3 * j + 0.5) / 750);
      groups[kind(i, j)].push(heights[k]);
    }
  }
  for (const samples of groups) samples.sort((a, b) => a - b);
  const index = geometry.index.array;
  for (let i = 0; i < index.length; i += 3) {
    [index[i], index[i + 1]] = [index[i + 1], index[i]];
  }
  geometry.computeVertexNormals();
  geometry.setAttribute("color",relief());
  for (let v = 4700; v <= 9500; v += 100) {
    bins.set(v, groups.map(samples => samples.filter(ft => ft >= v - 100 && ft < v + 100).length));
  }
  texture = new T.DataTexture(cover, stride, 750, T.RedFormat);
  texture.needsUpdate = true;
  const material = new T.MeshLambertMaterial({ map: texture, vertexColors: true });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = "varying float feet;\n" + shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n feet = position.y / 0.0012192 + 6500.;");
    shader.fragmentShader = "uniform bool contours; uniform vec3 palette[13]; uniform float chosen, band; varying float feet;\n" +
      shader.fragmentShader.replace("#include <map_fragment>", `
        float key = floor(texture2D(map, vMapUv).r * 255. + .5);
        bool muted = (chosen >= 0. && key != chosen) || (band > 0. && (feet < band - 100. || feet >= band + 100.));
        diffuseColor.rgb = muted ? vec3(.68,.645,.55) : palette[int(key)];
        if (contours) {
          float interval = feet / 1000.;
          float width = max(fwidth(interval), .0001);
          float distanceToLine = abs(fract(interval + .5) - .5) / width;
          float ink = (1. - smoothstep(.15, 1., distanceToLine)) * (1. - smoothstep(.35, 1., width));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.025,.042,.03), .76 * ink);
        }
      `);
  };
  ground = new T.Mesh(geometry, material);
  walls = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: { band: uniforms.band },
    vertexColors: true, side: T.DoubleSide,
    vertexShader: `
      varying vec3 shade;
      varying float level;
      void main() {
        shade = color;
        level = position.y / 1.2192 + 6.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float band;
      varying vec3 shade;
      varying float level;
      void main() {
        float width = max(fwidth(level), .0001);
        float line = abs(fract(level + .5) - .5) / width;
        vec3 face = shade * mix(.42, 1., smoothstep(.0, 1., line));
        float stripe = 1. - smoothstep(.1, .1 + width, abs(level - band / 1000.));
        gl_FragColor = vec4(band > 0. ? mix(face, vec3(.49,.063,.014), stripe) : face, 1.);
        #include <colorspace_fragment>
      }`
  }));
  walls.add(new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })));
  locate();
  const sun = new T.DirectionalLight(0xfff5dd, 4.2);
  sun.position.set(-6, 4, -4);
  scene.add(ground, walls, sun, new T.HemisphereLight(0xe4efff, 0xffdec2, 1.22));
}

function setView(id) {
  if (id === "edge") camera.position.set(0, 8, 150);
  else if (id === "overhead") camera.position.set(0, 150, .01);
  else camera.position.set(canvas.clientWidth < 490 ? -100 : -48, 80, 114);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  orbit.update();
  views.forEach(button => button.setAttribute("aria-pressed",button.id === id));
  draw();
}

function resize() {
  const a = canvas.clientWidth, b = canvas.clientHeight;
  renderer.setSize(a, b, false);
  profile();
  draw();
}

function bind() {
  buildLadder();
  views.forEach(button => button.onclick = () => setView(button.id));
  $("#scale").onchange = () => {
    scene.scale.y = +$("#scale").value / 4;
    draw();
  };
  $("#contours").onclick = () => {
    uniforms.contours.value = !uniforms.contours.value;
    $("#contours").setAttribute("aria-pressed",String(uniforms.contours.value));
    draw();
  };
  $("#places").onclick = () => {
    $("#labels").hidden = !$("#labels").hidden;
    $("#places").setAttribute("aria-pressed",String(!$("#labels").hidden));
  };
  $("#focus").onclick = () => { focus = !focus; select(selected); };
  $("#reset").onclick = () => {
    depth.value = 0;
    level.value = 8000;
    $("#scale").value = "4";
    scene.scale.y = 1;
    uniforms.contours.value = false;
    $("#contours").setAttribute("aria-pressed","false");
    $("#labels").hidden = false;
    $("#places").setAttribute("aria-pressed","true");
    focus = false;
    selected = 9;
    inspecting = false;
    setView("overview");
    cut();
    showBand(-1);
  };
  $("#play").onclick = climb;
  $("#all").onclick = () => showBand(-1);
  level.oninput = () => showBand(+level.value);
  depth.oninput = cut;
  for (const event of ["pointerdown", "keydown", "wheel"]) {
    document.addEventListener(event, e => { if (e.target !== $("#play")) stop(); }, { capture: true, passive: true });
  }
  function inspect(i) {
    probe = T.MathUtils.clamp(i,0,w-1);
    inspecting = true;
    profile();
    positionLabels();
  }
  function trace(e) {
    inspect(Math.round((e.offsetX-52)/(chart.clientWidth-52)*(w-1)));
  }
  chart.onpointermove = trace;
  chart.onpointerleave = () => {
    if (document.activeElement !== chart) clearProbe();
  };
  function clearProbe() {
    inspecting = false;
    profile();
    positionLabels();
  }
  chart.onblur = clearProbe;
  chart.onfocus = () => inspect(probe);
  chart.onclick = e => {
    trace(e);
    select(kind(probe,+depth.value));
  };
  chart.onkeydown = e => {
    switch (e.key) {
      case "ArrowLeft": case "ArrowDown": inspect(probe-1); break;
      case "ArrowRight": case "ArrowUp": inspect(probe+1); break;
      case "Home": inspect(0); break;
      case "End": inspect(w-1); break;
      case "Enter": case " ": select(kind(probe,+depth.value)); break;
      default: return;
    }
    e.preventDefault();
  };
  let down;
  canvas.onpointerdown = e => { down = [e.clientX, e.clientY]; };
  canvas.onclick = e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2 * e.offsetX / canvas.clientWidth - 1, 1 - 2 * e.offsetY / canvas.clientHeight), camera);
    const hit = ray.intersectObjects([ground, walls])[0];
    if (hit?.object === ground) {
      inspecting = false;
      select(cover[Math.floor(hit.uv.y * 750) * stride + Math.floor(hit.uv.x * stride)]);
    } else if (hit && Math.abs(hit.face.normal.z) > .99 && Math.abs(hit.point.z - z(+depth.value)) < .02) {
      inspect(Math.round(hit.point.x / .12 + 398));
      select(kind(probe,+depth.value));
    }
  };
  canvas.onkeydown = e => {
    const s = new T.Spherical().setFromVector3(camera.position);
    switch (e.key) {
      case "ArrowLeft": s.theta -= 0.1; break;
      case "ArrowRight": s.theta += 0.1; break;
      case "ArrowUp": s.phi = Math.max(0.01, s.phi - 0.1); break;
      case "ArrowDown": s.phi += 0.1; break;
      case "+": case "=": camera.zoom = Math.min(7, camera.zoom * 1.2); break;
      case "-": camera.zoom = Math.max(0.6, camera.zoom / 1.2); break;
      default: return;
    }
    e.preventDefault();
    camera.position.setFromSpherical(s);
    camera.updateProjectionMatrix();
    orbit.update();
    draw();
  };
  orbit.addEventListener("change", () => {
    views.forEach(button => button.setAttribute("aria-pressed","false"));
    draw();
  });
  new ResizeObserver(resize).observe(canvas);
}

$("#info").onclick = () => $("dialog").showModal();
try {
  geo = await (await fetch("geography.json")).json();
  const response = await fetch("block.bin");
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  heights = new Uint16Array(bytes, 0, w * h);
  cover = new Uint8Array(bytes, 2 * w * h, stride * 750);
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  build();
  bind();
  resize();
  $("#reset").click();
  $("#message").textContent = "";
} catch (error) {
  console.error(error);
  $("#message").textContent = "Could not load the 3D map. Open the original poster below.";
}
