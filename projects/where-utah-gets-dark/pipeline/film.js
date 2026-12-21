// The film "Where Utah gets dark". It draws each frame by time, so a frame is always the same.
// Open film.html on the local server. Call film.show(seconds) to look, or film.record() to save every frame.
import * as THREE from "three";
import { skyMatrix } from "/projects/where-utah-gets-dark/astro.js";
import { createGround, createState, loadPlace, loadScene } from "/projects/where-utah-gets-dark/scene.js";

const [W, H, FPS, LENGTH] = [3840, 2160, 30, 76];
const FILM = "/film/data/";
const NIGHT = Date.parse("2024-06-08T05:37:32Z"); // 11:37 p.m. in Utah on June 7, 2024, the base frame of the photo
const PHOTO = { heading: 153, pitch: 13.2, wide: 66 }; // the same camera as film_data.py
const RAD = Math.PI / 180;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const step = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
const window_ = (t, a, b, soft = 0.7) => step(a, a + soft, t) * (1 - step(b - soft, b, t));
const upright = (wide) => 2 * Math.atan(Math.tan(wide * RAD / 2) * H / W) / RAD;

// Smooth path through keys [time, ...values]. It starts and stops gently.
function path(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const [a, b] = [keys[i], keys[i + 1]], d = b[0] - a[0], u = (t - a[0]) / d;
  const rate = (j, k) => (keys[j + 1][k] - keys[j][k]) / (keys[j + 1][0] - keys[j][0]);
  const slope = (j, k) => {
    if (j === 0 || j === n - 1) return 0;
    const [p, q] = [rate(j - 1, k), rate(j, k)];
    return p * q <= 0 ? 0 : 2 * p * q / (p + q); // never goes past a key
  };
  return a.slice(1).map((v, q) => {
    const k = q + 1, m0 = slope(i, k) * d, m1 = slope(i + 1, k) * d;
    return (2 * u ** 3 - 3 * u ** 2 + 1) * v + (u ** 3 - 2 * u ** 2 + u) * m0 + (3 * u ** 2 - 2 * u ** 3) * b[k] + (u ** 3 - u ** 2) * m1;
  });
}

const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

async function main() {
  await new FontFace("Inter", "url(/assets/fonts/inter-latin-var.woff2)", { weight: "100 900" }).load().then((f) => document.fonts.add(f));
  const [data, bryce, photo, old] = await Promise.all([loadScene(() => {}, FILM), loadPlace("bryce-canyon-film", FILM), image(FILM + "photo.jpg"), image("/assets/images/utah-dark-sky-points.jpg")]);
  const gl = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const state = createState(renderer, data), ground = createGround(renderer, data);
  state.camera.aspect = ground.camera.aspect = W / H;
  state.camera.updateProjectionMatrix();
  ground.setPlace(bryce);
  ground.uniforms.uScale.value = 3.3;
  const out = document.getElementById("film"), c = out.getContext("2d");
  out.width = W;
  out.height = H;
  const place = Object.fromEntries(state.places.map((p) => [p.id, p]));
  const b = place["bryce-canyon"];
  ground.setSky(skyMatrix(NIGHT, b.lat, b.lon));

  // Fit the 2024 map to the scene. Both use UTM zone 12 north, so only a scale and a shift are needed.
  const marks = { "north-fork": [345, 177], "goosenecks": [605, 888], "antelope-island": [297, 227], "torrey": [401, 696], "helper": [478, 459], "steinaker": [647, 304], "fremont-indian": [278, 648], "goblin-valley": [497, 650] };
  const ids = Object.keys(marks), mean = (f) => ids.reduce((s, i) => s + f(i), 0) / ids.length;
  const [mx, my, wx, wz] = [mean((i) => marks[i][0]), mean((i) => marks[i][1]), mean((i) => place[i].at.x), mean((i) => place[i].at.z)];
  const kmPerPixel = mean((i) => (marks[i][0] - mx) * (place[i].at.x - wx) + (marks[i][1] - my) * (place[i].at.z - wz)) / mean((i) => (marks[i][0] - mx) ** 2 + (marks[i][1] - my) ** 2);
  const miss = ids.map((i) => Math.hypot(wx + (marks[i][0] - mx) * kmPerPixel - place[i].at.x, wz + (marks[i][1] - my) * kmPerPixel - place[i].at.z));

  const v = new THREE.Vector3();
  const spot = (camera, at) => { v.copy(at).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H, v.z < 1]; };
  function text(words, x, y, size, alpha, { weight = 500, align = "left", color = "#f4efe6", italic = false, blur = 26 } = {}) {
    if (alpha <= 0.003) return;
    c.save();
    c.globalAlpha = alpha;
    c.font = (italic ? "italic " : "") + weight + " " + size + "px Inter";
    c.textAlign = align;
    c.textBaseline = "alphabetic";
    c.shadowColor = "rgba(5, 7, 15, 0.95)";
    c.shadowBlur = blur;
    c.fillStyle = color;
    words.split("\n").forEach((line, i) => { c.fillText(line, x, y + i * size * 1.3); c.fillText(line, x, y + i * size * 1.3); });
    c.restore();
  }
  const caption = (words, t, a, z) => text(words, 170, H - 170 - (words.split("\n").length - 1) * 88 * 1.3, 88, window_(t, a, z), { weight: 500 });

  const left = wx - 215, middle = wz + (old.naturalHeight / 2 - my) * kmPerPixel; // the map stands to the right of the words
  const over = [[0, left, 1090, middle + 6, left, 0, middle], [9.5, left, 1090, middle + 6, left, 0, middle], [16, left - 10, 860, wz + 340, left - 10, 0, wz + 10], [22.5, -70, 500, 560, -70, 0, 70], [30, -190, 310, 480, -50, 0, 60]];
  const along = [[28, -70, 165, -470, -28, 0, -190], [35, -78, 112, -165, -60, 0, 40], [43.5, b.at.x + 4, 34, b.at.z - 62, b.at.x, 4, b.at.z + 6]];

  function drawState(t, keys) {
    const [x, y, z, a, d, e] = path(keys, t);
    state.camera.position.set(x, y, z);
    state.camera.lookAt(a, d, e);
    state.camera.updateMatrixWorld();
    state.uniforms.uTowns.value = step(11.5, 16, t);
    const grow = step(19, 22.5, t);
    state.places.forEach((p, i) => p.group.scale.setScalar(Math.max(0.0001, clamp(grow * 1.6 - i / 28 * 0.6))));
    state.roses.visible = grow > 0;
    state.render();
    c.drawImage(gl, 0, 0);
  }
  const first = ["antelope-island", "timpanogos-cave", "dinosaur", "helper", "goblin-valley", "capitol-reef", "castle-valley", "canyonlands", "natural-bridges", "hovenweep", "rainbow-bridge", "bryce-canyon", "zion", "fremont-indian"];
  const second = ["antelope-island", "timpanogos-cave", "dinosaur", "helper", "goblin-valley", "torrey", "arches", "canyonlands", "natural-bridges", "bryce-canyon", "zion", "snow-canyon", "fremont-indian"];
  function drawNames(alpha, named) {
    for (const id of named) {
      const p = place[id], [x, y, ok] = spot(state.camera, p.at);
      if (!ok || x < 40 || x > W - 420 || y < 60 || y > H - 60) continue;
      const near = state.camera.position.distanceTo(p.at), r = 8.4 * H / (2 * Math.tan(state.camera.fov * RAD / 2) * near);
      const edge = step(40, 200, x) * step(60, 200, y) * (1 - step(H - 330, H - 230, y) * (x < 2300 ? 1 : 0));
      text(p.name.replace(/ (National Park|National Monument|State Park)$/, ""), x + r + 18, y + 15, 44, alpha * edge, { weight: 600, blur: 18 });
    }
  }
  function drawDots(alpha) {
    if (alpha <= 0) return;
    c.save();
    c.fillStyle = "#ffffff";
    c.globalAlpha = alpha;
    for (const p of state.places) { const [x, y] = spot(state.camera, p.at); c.beginPath(); c.arc(x, y, 11, 0, 7); c.fill(); }
    c.restore();
  }
  function drawOld(alpha) {
    if (alpha <= 0) return;
    const at = (x, y) => spot(state.camera, new THREE.Vector3(wx + (x - mx) * kmPerPixel, 8, wz + (y - my) * kmPerPixel));
    const [x0, y0] = at(0, 0), [x1, y1] = at(old.naturalWidth, old.naturalHeight);
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = "#fdfdfc";
    c.fillRect(0, 0, W, H);
    c.imageSmoothingQuality = "high";
    c.drawImage(old, 3, 3, old.naturalWidth - 6, old.naturalHeight - 6, x0, y0, x1 - x0, y1 - y0);
    c.restore();
  }

  // On the ground: turn from north to the south, then hold the camera of the photo.
  const look = [[41, 14, 12.5, 66], [52.6, 14, 12.5, 66], [63.8, PHOTO.heading, PHOTO.pitch, PHOTO.wide]];
  const names = [["Bryce Canyon City", 9, 3.4, "4 miles"], ["Tropic", 89.6, 3.4, "4 miles"], ["Cannonville", 99.1, 8.2, "5 miles"], ["Page, Arizona", 141.7, 4.4, "62 miles"]];
  function drawGround(t) {
    const [heading, pitch, wide] = path(look, t);
    Object.assign(ground.view, { heading, pitch, roll: 0 });
    ground.camera.fov = upright(wide);
    ground.uniforms.uTowns.value = 1 - step(48, 49.2, t) * (1 - step(51.6, 52.8, t));
    ground.render();
    c.drawImage(gl, 0, 0);
  }
  function drawGlowNames(alpha, only) {
    for (const [name, bearing, altitude, far] of names) {
      if (only && name !== only) continue;
      const d = ground.direction(bearing, altitude, new THREE.Vector3());
      if (d.dot(ground.camera.getWorldDirection(new THREE.Vector3())) < 0.5) continue;
      const [x, y] = spot(ground.camera, d.multiplyScalar(5));
      const edge = alpha * step(-100, 300, x) * (1 - step(W - 300, W + 100, x));
      text(name, x, y - 104, 58, edge, { weight: 600, align: "center" });
      text(far, x, y - 44, 44, edge * 0.85, { align: "center" });
      c.save();
      c.globalAlpha = edge;
      const line = c.createLinearGradient(0, y - 24, 0, y + 56);
      line.addColorStop(0, "rgba(255, 227, 166, 0.95)");
      line.addColorStop(1, "rgba(255, 227, 166, 0)");
      c.fillStyle = line;
      c.fillRect(x - 1.5, y - 24, 3, 80);
      c.restore();
    }
  }

  function show(t) {
    c.globalAlpha = 1;
    c.fillStyle = "#05070f";
    c.fillRect(0, 0, W, H);
    if (t < 30) {
      drawState(t, over);
      drawDots(step(5, 6.5, t) * (1 - step(19, 20.5, t)));
      drawOld(1 - step(4.2, 6.2, t));
      drawNames(step(22, 23.2, t) * (1 - step(27.4, 28.4, t)), first);
    }
    if (t > 28 && t < 43.5) {
      c.globalAlpha = step(28, 30, t);
      drawState(t, along);
      c.globalAlpha = 1;
      drawNames(step(29.4, 30.6, t) * (1 - step(40.2, 41.4, t)), second);
    }
    if (t > 41.4 && t < 67) {
      c.globalAlpha = step(41.4, 43.4, t);
      drawGround(t);
      c.globalAlpha = 1;
      drawGlowNames(step(43.4, 44.4, t) * (1 - step(48, 48.9, t)) + step(51.9, 52.8, t) * (1 - step(64, 64.8, t)));
    }
    if (t > 64.6) {
      Object.assign(ground.view, { heading: PHOTO.heading, pitch: PHOTO.pitch, roll: 0 });
      ground.camera.fov = upright(PHOTO.wide);
      ground.aim();
      c.globalAlpha = step(64.6, 66.6, t);
      c.drawImage(photo, 0, 0, W, H);
      c.globalAlpha = 1;
      drawGlowNames(step(66.8, 67.6, t) * (1 - step(70.4, 71.2, t)), "Page, Arizona");
    }
    text("In 2024 I mapped the certified\ndark-sky places in Utah as points.", 170, H / 2 - 40, 88, window_(t, 0.5, 4.9), { color: "#1b2030", blur: 0 });
    text("Where Utah\ngets dark", 170, H / 2 - 330, 200, window_(t, 6.2, 11.4, 0.9), { weight: 600 });
    caption("A point shows where a place is.\nIt does not show what lights\nthe sky there.", t, 6.9, 11.6);
    caption("Town lights, as a satellite\nmeasures them, spread their\nglow through the air.", t, 12, 18.8);
    caption("Each rose points toward the towns\nthat light the sky at one place.", t, 19.6, 27.8);
    caption("Near the Wasatch Front,\ncity light outshines the natural sky.", t, 29.6, 35.2);
    caption("Farther south, the towns are small\nand the night gets dark.", t, 35.6, 41.4);
    caption("Bryce Canyon, Sunrise Point\nJune 7, 2024, 11:37 p.m.", t, 43.4, 48);
    caption("The same sky with the towns turned off.", t, 48.6, 52.2);
    caption("The stars are right for that minute.\nThe land comes from terrain data.", t, 53.6, 61);
    caption("My photo from the same spot and time.", t, 66, 71);
    if (t > 70.6) {
      const a = step(70.6, 71.6, t);
      c.globalAlpha = a * 0.88;
      c.fillStyle = "#05070f";
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
      text("Where Utah gets dark", 170, 780, 200, a, { weight: 600 });
      text("The town shares come from a model. The height and shape of the glow are partly an illustration.", 176, 930, 62, a);
      text("Night lights: VIIRS Day/Night Band, World Bank Light Every Night. Glow model: Duriscoe and others, 2018.\nTerrain: AWS Terrain Tiles. Stars: Yale Bright Star Catalog. Places: Utah Office of Tourism.\nMilky Way: NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC.", 176, 1130, 46, a * 0.85, { weight: 400 });
    }
    const dark = Math.max(1 - step(0, 0.6, t), step(LENGTH - 1.1, LENGTH - 0.1, t));
    if (dark > 0) { c.globalAlpha = dark; c.fillStyle = "#000"; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  }

  const film = {
    show, miss, place, done: 0, total: LENGTH * FPS, error: null, running: false,
    async save(name, quality = 0.96) {
      const blob = await new Promise((r) => out.toBlob(r, "image/jpeg", quality));
      for (let go = 1; ; go++) {
        const r = await fetch("/frame/" + name, { method: "POST", body: blob }).catch(() => null);
        if (r && r.ok) return;
        if (go === 5) throw new Error("The frame was not saved: " + name);
        await new Promise((ok) => setTimeout(ok, 500 * go));
      }
    },
    async record(from = 0, to = LENGTH * FPS) {
      film.running = true;
      try {
        for (let i = from; i < to; i++) {
          show(i / FPS);
          await film.save("f" + String(i).padStart(5, "0") + ".jpg");
          film.done = i + 1;
        }
      } catch (e) { film.error = String(e); }
      film.running = false;
    },
  };
  window.film = film;
}
main().catch((e) => { window.filmError = String(e.stack || e); });
