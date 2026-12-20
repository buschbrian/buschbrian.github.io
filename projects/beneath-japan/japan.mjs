import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const canvas = $("#tilt"), day = $("#day"), latitude = $("#latitude");
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 19000);
const orbit = new OrbitControls(camera, canvas);
orbit.enablePan = false;
orbit.minZoom = 0.7;
orbit.maxZoom = 6;
orbit.maxPolarAngle = Math.PI / 2;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const km = 111.195, east = km * Math.cos(37.5 * Math.PI / 180);
const X = lon => (lon - 137.5) * east;
const Z = lat => (37.5 - lat) * km;
const W = X(147), D = Z(29);
const start = Date.UTC(2025, 0, 1), ms = 86400000;
const date = t => new Date(t).toLocaleDateString("en-GB", { timeZone:"UTC", day:"numeric", month:"short", year:"numeric" });
const ramp = ["#ffdb69","#ff9843","#e96462","#c080d8","#9665cc"].map(c => new T.Color(c));
const cities = [["Sapporo",141.35,43.06],["Sendai",140.87,38.27],["Tokyo",139.75,35.69],["Osaka",135.46,34.75],["Fukuoka",130.41,33.59]];
const labels = [];
const point = (e, scale) => new T.Vector3(X(e.lon), -e.depth * scale, Z(e.lat));
let renderer, events, visible, selected, largest, deepest, surface, dots, grid, stems, leader;
let view = "section", story = "section", scale = 1.6, motion, replay, running = false;

const plan = $("#plan");
let atlas, layout, mapEvents = [], hits = [];
const breaks = [70,150,300,450,600];
const category = e => breaks.findIndex(limit => e.depth < limit);
const diameter = e => 5 + (e.mag - 4.5) * 3.2;
const locationName = e => e === largest ? "Off Aomori, Japan" : e.place;
const magnitude = e => e.kind === "mb" ? "mb" : e.kind === "mww" ? "Mww" : "Mwr";

function drawPlan() {
  if (plan.hidden) return;
  const w = plan.clientWidth, h = plan.clientHeight;
  const ratio = Math.min(2,devicePixelRatio);
  if (plan.width !== Math.round(w*ratio) || plan.height !== Math.round(h*ratio)) {
    plan.width = Math.round(w*ratio);
    plan.height = Math.round(h*ratio);
  }
  const ctx = plan.getContext("2d");
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,w,h);
  const narrow = w < 450;
  const left = narrow ? 31 : 47;
  const unit = Math.min((w-left-9)/(2*W),(h-61)/(2*D+600*scale));
  const width = unit*2*W, height = unit*2*D;
  const x0 = Math.max(left,(w-width)/2);
  const y0 = Math.max(3,(h-60-unit*(2*D+600*scale))/2), base = y0 + height + 30;
  const px = lon => x0+(X(lon)+W)*unit;
  const py = lat => y0+(Z(lat)+D)*unit;
  const sy = depth => base+depth*scale*unit;
  const high = py(+latitude.value+2), low = py(+latitude.value-2);
  layout = {high,low,unit};
  hits = [];
  ctx.drawImage(atlas,x0,y0,width,height);
  ctx.fillStyle = "#18232c";
  ctx.fillRect(x0,base,width,sy(600)-base);
  function line(a,b,c,d,color) {
    ctx.beginPath();
    ctx.moveTo(a,b);
    ctx.lineTo(c,d);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function text(value,x,y,align = "center",color = "#c2cccf",font = "11px Inter, sans-serif") {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value,x,y);
  }
  for (const lon of [130,135,140,145]) {
    line(px(lon),y0,px(lon),height+y0,"#18263442");
    line(px(lon),base,px(lon),sy(600),"#3d4e59");
    text(lon+"° E",px(lon),base-15);
  }
  for (const depth of [0,150,300,450,600]) {
    line(x0,sy(depth),x0+width,sy(depth),"#43535c");
    text(depth,x0-6,sy(depth),"right");
  }
  text("km",x0-6,sy(600)+15,"right");
  text("West",x0,sy(600)+15,"left");
  text("East",x0+width,sy(600)+15,"right");
  ctx.fillStyle = "#0e182242";
  ctx.fillRect(x0,y0,width,high-y0);
  ctx.fillRect(x0,low,width,height-low+y0);
  for (const [y,v] of [[high,+latitude.value+2],[low,+latitude.value-2]]) {
    line(x0,y,x0+width,y,"#fff5d6");
    text(v+"°",x0-6,y,"right","#fff5d6");
  }
  if (selected) {
    ctx.setLineDash([3,4]);
    line(px(selected.lon),py(selected.lat),px(selected.lon),sy(selected.depth),"#fff9");
    ctx.setLineDash([]);
  }
  if (x0 > 116) {
    text("Latitude band",x0-15,(high+low)/2-9,"right");
    text(visible.length + " events",x0-15,(high+low)/2+8,"right","#fff");
    text("Depth",x0-31,base,"right");
    if (latitude.value === "38" && +day.value === 365) {
      const split = px(143);
      line(split,base+9,split,base+42,"#f7dc91");
      line(split,base+42,x0+width+7,base+42,"#f7dc91");
      text("97 events",x0+width+10,base+41,"left","#f7dc91");
      text("Median 10 km",x0+width+10,base+57,"left");
    }
  }
  if (!narrow) {
    text("Sea of Japan",px(134.7),py(40.9),"center","#d1dfe1","italic 13px Inter, sans-serif");
    text("Pacific Ocean",px(142.7),py(30.5),"center","#c0d2da","italic 13px Inter, sans-serif");
  }
  function dot(e,x,y,active) {
    const r = diameter(e) * (narrow ? 0.37 : 0.5);
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fillStyle = ramp[category(e)].getStyle();
    ctx.globalAlpha = active ? 0.94 : 0.56;
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = "#161c23";
    ctx.stroke();
    ctx.globalAlpha = 1;
    hits.push({x,y,e});
  }
  for (const e of mapEvents) dot(e,px(e.lon),py(e.lat),visible.includes(e));
  for (const e of visible) dot(e,px(e.lon),sy(e.depth),true);
  for (const [name,lon,lat] of cities) {
    const x = px(lon), y = py(lat);
    if (narrow && !["Osaka","Sapporo"].includes(name)) continue;
    if (selected && Math.hypot(x-px(selected.lon),y-py(selected.lat)) < 37) continue;
    if (Math.min(Math.abs(y-high), Math.abs(y-low)) < 9) continue;
    ctx.fillStyle = "#fff";
    ctx.fillRect(x-1.5,y-1.5,3,3);
    ctx.shadowColor = "#10151b";
    ctx.shadowBlur = 4;
    text(name,x-5,y,"right","#fff");
    ctx.shadowBlur = 0;
  }
  if (selected) {
    const x = px(selected.lon);
    for (const y of [py(selected.lat), ...(visible.includes(selected) ? [sy(selected.depth)] : [])]) {
      ctx.beginPath();
      ctx.arc(x,y,diameter(selected)*0.5+3,0,Math.PI*2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#14202a";
      ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
    if (!narrow) {
      const y = py(selected.lat);
      const side = x > x0+width/2 ? -1 : 1;
      const tx = x+side*50, ty = y<y0+42 ? y+32 : y-32;
      const label = "M "+selected.mag.toFixed(1)+" · "+Math.round(selected.depth)+" km";
      line(x+side*8,y,tx,ty,"#fcf8ed");
      ctx.fillStyle = "#111417";
      ctx.fillRect(tx+(side<0 ? -95 : 0),ty-10,95,20);
      text(label,tx+side*47,ty,"center","#fcf8ed");
    }
  }
}

let drag;
plan.onpointerdown = e => {
  plan.setPointerCapture(e.pointerId);
  drag = { y:e.offsetY, value:+latitude.value, moved:false,
    band:Math.min(Math.abs(e.offsetY-layout.high),Math.abs(e.offsetY-layout.low)) < 15 };
};
plan.onpointermove = e => {
  if (!drag?.band || Math.abs(e.offsetY-drag.y)<3 && !drag.moved) return;
  pause();
  drag.moved = true;
  latitude.value = Math.round((drag.value-(e.offsetY-drag.y)/(km*layout.unit))*2)/2;
  refresh();
};
plan.onpointercancel = () => { drag = null; };
plan.onpointerup = e => {
  if (drag && !drag.moved) {
    const near = hits.map(hit => ({...hit,d:Math.hypot(e.offsetX-hit.x,e.offsetY-hit.y)})).sort((a,b) => a.d-b.d)[0];
    if (near?.d < 12) {
      pause();
      if (!visible.includes(near.e)) latitude.value = Math.max(31,Math.min(44,Math.round(near.e.lat*2)/2));
      selected = near.e;
      refresh();
    }
  }
  drag = null;
};
plan.onkeydown = e => {
  if (e.key === "[" || e.key === "]") step(e.key === "]" ? 1 : -1);
};

function surfaceMap(layers) {
  const image = document.createElement("canvas");
  image.width = 2048;
  image.height = 2304;
  const ctx = image.getContext("2d");
  ctx.fillStyle = "#7795a0";
  ctx.fillRect(0, 0, image.width, image.height);
  const fills = { 1000:"#62818e", 3000:"#506e7c", 5000:"#3b5567", 7000:"#273e52", 9000:"#162536", land:"#e6ddc7" };
  for (const [name, polygons] of Object.entries(layers)) {
    ctx.fillStyle = fills[name];
    ctx.strokeStyle = name === "land" ? "#fbf3de" : "#345669";
    ctx.lineWidth = name === "land" ? 2.4 : 1.6;
    for (const rings of polygons) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach(([lon,lat],i) => {
          const x = (lon - 128) / 19 * image.width, y = (46 - lat) / 17 * image.height;
          if (i) ctx.lineTo(x,y);
          else ctx.moveTo(x,y);
        });
        ctx.closePath();
      }
      ctx.fill("evenodd");
      ctx.stroke();
    }
  }
  atlas = image;
  const map = new T.CanvasTexture(image);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  surface = new T.Mesh(new T.PlaneGeometry(2 * W, 2 * D), new T.MeshBasicMaterial({
    map, transparent:true, depthWrite:false, side:T.DoubleSide
  }));
  surface.rotateX(-Math.PI/2);
  surface.renderOrder = 1;
  scene.add(surface);
}

function lines(color, opacity) {
  const object = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({
    color, transparent:true, opacity, depthWrite:false
  }));
  scene.add(object);
  return object;
}

function setLines(object, coords) {
  object.geometry.dispose();
  object.geometry = new T.BufferGeometry();
  object.geometry.setAttribute("position", new T.Float32BufferAttribute(coords,3));
}

function build() {
  grid = lines(0x81b2c9, 0.31);
  stems = lines(0xb5ceec, 0.25);
  leader = lines(0xffebcc, 0.94);
  leader.renderOrder = 2;
  const geo = new T.BufferGeometry();
  for (const [key,n] of [["position",3],["tint",3],["diameter",1]]) {
    geo.setAttribute(key, new T.BufferAttribute(new Float32Array(events.length*n), n));
  }
  dots = new T.Points(geo, new T.ShaderMaterial({
    uniforms: { pixel:{ value:1 } },
    transparent:true, depthWrite:false,
    vertexShader: `
      attribute vec3 tint;
      attribute float diameter;
      varying vec3 hue;
      uniform float pixel;
      void main(){
        hue = tint;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        gl_PointSize = diameter * pixel;
      }`,
    fragmentShader: `
      varying vec3 hue;
      void main(){
        float r = length(gl_PointCoord - .5);
        if(r > .5) discard;
        float stroke = smoothstep(.5 - fwidth(r),.5,r);
        gl_FragColor = vec4(mix(hue,vec3(.006,.012,.018),stroke),.89);
        #include <colorspace_fragment>
      }`
  }));
  dots.renderOrder = 3;
  dots.frustumCulled = false;
  scene.add(dots);
}

function frame() {
  const coords = [-W,0,D,-W,-600*scale,D];
  for (const d of [0,150,300,450,600]) {
    const y = -d*scale;
    coords.push(-W,y,D,-W+45,y,D);
  }
  setLines(grid,coords);
  surface.material.opacity = 0.77;
  labels.length = 0;
  $("#labels").replaceChildren();
  const add = (text, cls, pos, dx = 0, dy = 0) => {
    const node = document.createElement("span");
    node.className = cls;
    node.textContent = text;
    $("#labels").append(node);
    labels.push({node, pos, dx, dy});
  };
  for (const d of [0,150,300,450,600]) {
    add(d === 600 ? "600 km" : String(d), "tick", new T.Vector3(-W,-d*scale,D), -20);
  }
}

function render() {
  if (view === "section") return drawPlan();
  if (!renderer) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  camera.updateMatrixWorld();
  const m = camera.matrixWorldInverse.elements;
  const depth = 600 * scale;
  const extent = 2 * D;
  const spanX = Math.abs(m[0])*2*W + Math.abs(m[8])*extent;
  const spanY = Math.abs(m[1])*2*W + Math.abs(m[9])*extent + Math.abs(m[5])*depth;
  const fit = Math.max(spanX / (w - (w < 450 ? 48 : 78)), spanY / (h - 54));
  camera.left = -fit*w/2;
  camera.top = fit*h/2;
  camera.right = -camera.left;
  camera.bottom = -camera.top;
  camera.updateProjectionMatrix();
  dots.material.uniforms.pixel.value = renderer.getPixelRatio() * Math.min(1, w/490 + 0.23) * Math.sqrt(camera.zoom);
  const target = $("#target");
  target.hidden = !selected;
  const used = [];
  for (const {node,pos,dx,dy} of [...labels].reverse()) {
    const v = pos.clone().project(camera);
    const pin = node.className === "pin";
    const margin = pin ? 52 : 25;
    const x = Math.max(margin, Math.min(w-margin,(v.x+1)*w/2+dx));
    let y = (1-v.y)*h/2+dy;
    if (pin) {
      target.hidden = Math.abs(v.x)>1 || Math.abs(v.y)>1;
      target.style.left = (v.x+1)*w/2+"px";
      target.style.top = (1-v.y)*h/2+"px";
      if (y < 14) y += 55;
    }
    node.hidden = Math.abs(v.x)>1 || Math.abs(v.y)>1 || (node.className !== "pin" &&
      used.some(([a,b]) => Math.abs(x-a)<57 && Math.abs(y-b)<15));
    if (node.hidden) continue;
    node.style.left = x+"px";
    node.style.top = y+"px";
    used.push([x,y]);
  }
  renderer.render(scene,camera);
}

function aim(animate) {
  cancelAnimationFrame(motion);
  const from = new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
  const target = orbit.target.y;
  const theta = -0.51;
  const phi = 1.04;
  const began = performance.now();
  camera.zoom = 1;
  if (view === "section") {
    orbit.target.set(0,0,0);
    camera.position.set(0,6000,.1);
    return drawPlan();
  }
  function tick(now) {
    const t = animate && !reduced.matches ? Math.min(1,(now-began)/1150) : 1;
    const ease = t*t*(3-2*t);
    orbit.target.y = T.MathUtils.lerp(target,-300 * scale,ease);
    camera.position.setFromSphericalCoords(6000,T.MathUtils.lerp(from.phi,phi,ease),T.MathUtils.lerp(from.theta,theta,ease)).add(orbit.target);
    orbit.update();
    render();
    if (t < 1) motion = requestAnimationFrame(tick);
  }
  tick(began);
}

function choose(event) {
  selected = event;
  const previous = labels.find(l => l.node.className === "pin");
  if (previous) {
    previous.node.remove();
    labels.splice(labels.indexOf(previous), 1);
  }
  const line = [];
  $("time").textContent = event ? date(event.time) : "No event yet";
  $("article h2").textContent = event ? locationName(event) : "Move the timeline forward";
  $("#metrics").textContent = event ? magnitude(event) + " " + event.mag.toFixed(1) + "   ·   " + Math.round(event.depth) + " km deep" : "";
  $("#source").hidden = !event;
  for (const b of all(".arrows button")) b.disabled = visible.length < 2;
  if (event) {
    $("#source").href = "https://earthquake.usgs.gov/earthquakes/eventpage/" + event.id;
    if (view === "section") return drawPlan();
    const pos = point(event, scale);
    line.push(pos.x,0,pos.z,...pos.toArray());
    const node = document.createElement("span");
    node.className = "pin";
    node.textContent = "M " + event.mag.toFixed(1) + " · " + Math.round(event.depth) + " km";
    $("#labels").append(node);
    labels.push({node,pos,dx:0,dy:-30});
  }
  setLines(leader,line);
  render();
}

function refresh(follow = false) {
  const low = +latitude.value - 2, high = low + 4;
  const section = view === "section";
  const pool = events.filter(e => section ? e.lat >= low && e.lat <= high : story !== "deepest" || e.depth >= 300);
  mapEvents = events.filter(e => e.day <= +day.value);
  visible = pool.filter(e => e.day <= +day.value);
  const xyz = [];
  const {position,tint,diameter:sizes} = dots.geometry.attributes;
  visible.forEach((e,i) => {
    const p = point(e,scale);
    position.setXYZ(i,p.x,p.y,p.z);
    ramp[category(e)].toArray(tint.array,i*3);
    sizes.setX(i,diameter(e));
    if (e.depth >= 300 && view === "depth") xyz.push(...p.toArray(),p.x,0,p.z);
  });
  dots.geometry.setDrawRange(0,visible.length);
  position.needsUpdate = tint.needsUpdate = sizes.needsUpdate = true;
  setLines(stems,xyz);
  const through = date(start + (day.value - 1)*ms);
  day.setAttribute("aria-valuetext",through);
  $("#count").textContent = through + " · " + visible.length + " of " + pool.length + (section ? " in band" : "");
  const weeks = Array(53).fill(0);
  for (const e of pool) weeks[Math.floor((e.day-1)/7)]++;
  all("#bars i").forEach((bar,i) => {
    bar.style.height = (weeks[i]/Math.max(...weeks)*100)+"%";
    bar.classList.toggle("future",i*7 >= +day.value);
    bar.title = date(start+i*7*ms) + " · " + weeks[i] + " events";
  });
  $("#strip").hidden = !section;
  plan.hidden = !section;
  canvas.hidden = section;
  $("#labels").hidden = section;
  if (section) $("#target").hidden = true;
  $("label").textContent = low + "–" + high + "° N";
  latitude.setAttribute("aria-valuetext", $("label").textContent);

  $("#scale").textContent = "Vertical ×" + scale;
  $("#scale").setAttribute("aria-pressed",String(scale !== 1));
  $("#hint").textContent = section ? "Drag either band edge" : "Drag to rotate";
  $("#thesis").textContent = section ? (low === 36 ? "Shallow in the east, deep in the west" : "Across " + low + "–" + high + "° N") :
    story === "deepest" ? "All 14 lie west of 140° E" : story === "largest" ? "Off Aomori, December 8" : "Where the earthquakes began";
  all("[data-view]").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.view === view)));
  all("[data-story]").forEach(b => b.setAttribute("aria-pressed",String(section ? low === 36 && b.dataset.story === "section" : b.dataset.story === story)));
  $("#lead").textContent = section && low === 36 ?
    "Of 165 earthquakes in this band, 97 began east of 143° E. Their median depth was 10 km. Look west for deeper events." : section ?
    pool.length + " earthquakes in the full year. " + pool.filter(e => e.depth >= 70).length + " began at least 70 km down. Each point projects onto one plane." :
    story === "deepest" ? "All 14 earthquakes at least 300 km deep began west of 140° E. The deepest was near Slavyanka, Russia." :
    story === "largest" ? "The largest quake reached M 7.6 off Aomori. It began 41 km down. Fourteen smaller quakes began more than 300 km down." :
    "In 2025, 515 earthquakes reached M 4.5 or more in this window. Their depths ranged from 4.5 to 561 km.";
  choose(!follow && visible.includes(selected) ? selected : visible.at(-1));
}

function pause() {
  cancelAnimationFrame(replay);
  running = false;
  $("article").setAttribute("aria-live","polite");
  $("#play").textContent = "Play 2025";
}

function switchView(next, chapter = "") {
  pause();
  if (view === "depth" && next === "section" && !chapter && selected && Math.abs(selected.lat - +latitude.value) > 2) {
    latitude.value = Math.max(31,Math.min(44,Math.round(selected.lat*2)/2));
  }
  view = next;
  story = chapter;
  if (chapter) {
    day.value = 365;
    latitude.value = 38;
    selected = chapter === "largest" ? largest : chapter === "deepest" ? deepest : events.filter(e => e.lat>=36 && e.lat<=40).sort((a,b) => b.depth-a.depth)[0];
  }
  frame();
  refresh();
  if (!canvas.hidden) renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
  aim(true);
}

function step(amount) {
  pause();
  if (visible.length) choose(visible[(visible.indexOf(selected)+amount+visible.length)%visible.length]);
}

function play() {
  if (running) return pause();
  if (+day.value === 365) day.value = 1;
  const initial = +day.value, began = performance.now();
  running = true;
  $("article").setAttribute("aria-live","off");
  $("#play").textContent = "Pause";
  function tick(now) {
    const value = Math.min(365,initial + Math.floor((now-began)/55));
    if (+day.value !== value || now === began) {
      day.value = value;
      refresh(true);
    }
    if (value === 365) pause();
    else replay = requestAnimationFrame(tick);
  }
  tick(began);
}

function bind() {
  for (let i = 0; i < 53; i++) {
    const bar = document.createElement("i");
    bar.style.left = 100*i*7/365 + "%";
    bar.style.width = 100*Math.min(7,365-i*7)/365 + "%";
    $("#bars").append(bar);
  }
  breaks.forEach((end,i) => {
    const row = document.createElement("div");
    const total = events.filter(e => category(e) === i).length;
    row.innerHTML = "<i></i>" + (breaks[i-1] || 0) + "–&lt;" + end + "<span>" + total + "</span>";
    row.firstChild.style.background = ramp[i].getStyle();
    $("#classes").append(row);
  });
  for (const name of "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")) {
    const month = document.createElement("span");
    month.textContent = name;
    month.style.left = (Date.UTC(2025,$("#months").children.length,1)-start)/(365*ms)*100 + "%";
    $("#months").append(month);
  }
  all("[data-story]").forEach(b => b.onclick = () => switchView(b.dataset.story === "section" ? "section" : "depth", b.dataset.story));
  all("[data-view]").forEach(b => b.onclick = () => switchView(b.dataset.view));
  $("#reset").onclick = () => { scale = 1.6; switchView("section","section"); };
  $("#scale").onclick = () => { scale = scale === 1 ? 1.6 : 1; frame(); refresh(); aim(false); };
  $("#prev").onclick = () => step(-1);
  $("#next").onclick = () => step(1);
  day.oninput = () => { pause(); refresh(true); };
  latitude.oninput = () => { pause(); refresh(); };
  $("#year").onclick = () => { pause(); day.value = 365; refresh(); };
  $("#play").onclick = play;
  let down;
  canvas.onpointerdown = e => { down = [e.clientX,e.clientY]; };
  canvas.onclick = e => {
    if (!down || Math.hypot(e.clientX-down[0],e.clientY-down[1])>5) return;
    const rect = canvas.getBoundingClientRect();
    let best, distance = e.pointerType === "touch" ? 20 : 12;
    for (const event of visible) {
      const p = point(event,scale).project(camera);
      const d = Math.hypot((1+p.x)*rect.width/2-e.offsetX,(1-p.y)*rect.height/2-e.offsetY);
      if (d < distance) { best = event; distance = d; }
    }
    if (best) { pause(); choose(best); }
  };
  canvas.onkeydown = e => {
    const s = new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    if (e.key === "[" || e.key === "]") return step(e.key === "]" ? 1 : -1);
    if (e.key === "+" || e.key === "=") camera.zoom = Math.min(6,camera.zoom*1.2);
    else if (e.key === "-") camera.zoom = Math.max(0.7,camera.zoom/1.2);
    else if (view === "depth" && e.key.startsWith("Arrow")) {
      if (e.key === "ArrowLeft") s.theta -= 0.12;
      if (e.key === "ArrowRight") s.theta += 0.12;
      if (e.key === "ArrowUp") s.phi = Math.max(0.01,s.phi-0.1);
      if (e.key === "ArrowDown") s.phi += 0.1;
    } else return;
    e.preventDefault();
    camera.position.setFromSpherical(s).add(orbit.target);
    orbit.update();
    render();
  };
  orbit.addEventListener("change",render);
  orbit.addEventListener("start", () => {
    if (view === "depth") cancelAnimationFrame(motion);
  });
  new ResizeObserver(drawPlan).observe(plan);
  new ResizeObserver(() => {
    if (canvas.hidden) return;
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
    render();
  }).observe(canvas);
}

$("#notes").onclick = () => $("dialog").showModal();
try {
  const data = await (await fetch("japan.json")).json();
  events = data.events;
  for (const e of events) e.day = Math.floor((e.time-start)/ms)+1;
  largest = events.reduce((a,b) => a.mag>b.mag ? a : b);
  deepest = events.reduce((a,b) => a.depth>b.depth ? a : b);
  selected = events.filter(e => e.lat >= 36 && e.lat <= 40).sort((a,b) => b.depth-a.depth)[0];
  renderer = new T.WebGLRenderer({ canvas, alpha:true, antialias:true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
  camera.position.set(0,6000,0.1);
  surfaceMap(data.layers);
  build();
  bind();
  frame();
  refresh();
  if (!canvas.hidden) renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
  aim(true);
  $("#error").textContent = "";
} catch (error) {
  console.error(error);
  $("#error").textContent = "The 3D map could not load. See the original maps below.";
}
