// Plays a 44 second film of the globe one frame at a time, so that the recording does not depend on how
// fast the computer draws. Each frame is the globe, its names and the captions on one 3840 by 2160 canvas.
// record.mjs serves the page and saves the frames.
export const FPS = 60, LENGTH = 44, FRAMES = FPS * LENGTH;
const W = 1920, H = 1080, LEFT = 600, BOTTOM = 118, OLDEST = 250;
const INK = "#f3ebe4", SOFT = "#c6b9b1", MUTED = "#a3958d", ACCENT = "#ffd07a", BACK = "#141011";

// [seconds, million years ago], [seconds, value]. The camera goes west from India to the Americas and on to the Pacific.
const keys = {
  time: [[0, 230], [4, 223], [14, 112], [19, 78], [24, 48], [28, 27], [33.5, 0], [44, 0]],
  lon: [[0, -8], [5, -16], [13, -32], [15, -28], [20, 66], [27.6, 78], [32.8, -76], [37, -88], [41, -186], [44, -200]],
  lat: [[0, 16], [13, 13], [20, 6], [27.6, 13], [32.8, 24], [37, 22], [41, 12], [44, 11]],
  far: [[0, 4.9], [5, 4.4], [14, 4.4], [20, 4.2], [27, 3.95], [32.5, 4.1], [37, 4.1], [41, 4.4], [44, 4.5]],
  clear: [[0, 0.04], [13, 0.04], [17.5, 0.64], [21, 0.6], [24, 0.3], [27.5, 0.3], [31.5, 0.8], [37, 0.84], [41, 0.92], [44, 0.92]]
};
// The numbers are the ones that the chapters work out from the model. openFilm() stops if they change.
const captions = [
  { from: 0.6, to: 4.6, big: true, title: "Where the plates went", text: "Moving continents, and the ocean floor that sank beneath them" },
  { from: 5, to: 9.3, title: "One continent comes apart", text: "Pangaea, drawn with today's coastlines. New ocean floor forms along the orange lines." },
  { from: 9.7, to: 13.8, title: "An ocean opens", text: "New York and Casablanca were about 950 mi (1,530 km) apart 220 million years ago. They are 3,600 mi (5,800 km) apart now.", facts: ["950 mi (1,530 km)", "3,600 mi (5,800 km)"] },
  { from: 14.2, to: 18.6, title: "The surface clears", text: "Old floor sinks along the white lines with teeth. The blue sheets show where it should be." },
  { from: 19, to: 23.7, title: "The ocean that closed", text: "The floor of the Tethys Ocean went down along the southern edge of Asia. Very little is left at the surface." },
  { from: 24.3, to: 29.2, title: "India meets Asia", text: "At its fastest in this model, India moved about 5.9 in (149 mm) a year. The pink line marks continent pressing on continent.", facts: ["5.9 in (149 mm) a year"] },
  { from: 30, to: 36.6, title: "A plate under North America", text: "Only floor of the Farallon plate is shown here. The part that went under 101 million years ago is now about 1,120 mi (1,800 km) below Virginia, at the sinking speed used here.", facts: ["101 million years ago", "1,120 mi (1,800 km) below Virginia"] },
  { from: 38.4, to: 43.6, title: "Still on the way down", text: "Pale blue went under recently and purple long ago. Gray is the least certain.", link: "buschbrian.github.io" }
];
const FARALLON = [29, 37.6];                                    // only this plate is shown, as in its chapter
const eras = [["Triassic", 250, 201.4], ["Jurassic", 201.4, 143.1], ["Cretaceous", 143.1, 66], ["Paleogene", 66, 23], ["Neogene", 23, 2.6], ["", 2.6, 0]];

// A smooth line through the keys that never swings past one of them.
export function curve(pts) {
  const n = pts.length, slope = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]));
  const m = pts.map((_, i) => i === 0 || i === n - 1 || slope[i - 1] * slope[i] <= 0 ? 0 : 2 * slope[i - 1] * slope[i] / (slope[i - 1] + slope[i]));
  return t => {
    if (t <= pts[0][0]) return pts[0][1];
    if (t >= pts[n - 1][0]) return pts[n - 1][1];
    const i = pts.findIndex((p, k) => k < n - 1 && t < pts[k + 1][0]), h = pts[i + 1][0] - pts[i][0], u = (t - pts[i][0]) / h;
    return (1 + 2 * u) * (1 - u) ** 2 * pts[i][1] + u * (1 - u) ** 2 * h * m[i] + u * u * (3 - 2 * u) * pts[i + 1][1] + u * u * (u - 1) * h * m[i + 1];
  };
}
const track = Object.fromEntries(Object.entries(keys).map(([name, pts]) => [name, curve(pts)]));
export const ease = x => { const v = Math.min(Math.max(x, 0), 1); return v * v * (3 - 2 * v); };
export const fade = (t, from, to, edge = 0.45) => ease(Math.min((t - from) / edge, (to - t) / edge));

export async function openFilm() {
  const { globe } = window, story = globe.story.map(c => c.text).join(" ");
  for (const fact of captions.flatMap(c => c.facts ?? [])) if (!story.includes(fact)) throw new Error("The chapters no longer say: " + fact);
  // The page keeps its own layout rules, so empty boxes hold the room for the captions and the time bar.
  const style = document.createElement("style");
  style.textContent = `
    body > header, body > footer, #panel { display: none !important; }
    main { position: static !important; }
    #stage { position: fixed !important; inset: 0 auto auto 0 !important; width: ${W}px !important; height: ${H}px !important; }
    #story, #timeline { position: fixed !important; visibility: hidden; padding: 0 !important; overflow: hidden; }
    #story { left: 0; top: 0; width: ${LEFT}px; height: 9px; }
    #timeline { left: 0; top: ${H - BOTTOM}px; width: ${W}px; height: ${BOTTOM}px; }
    #labels span { font-size: 17px !important; }`;
  document.head.append(style);
  await Promise.all([400, 500, 600, 680].map(w => document.fonts.load(w + " 20px Inter")));
  const source = document.querySelector("canvas");
  for (let k = 0; k < 100 && (source.width !== W * 2 || source.height !== H * 2); k++) await new Promise(done => setTimeout(done, 50));
  if (source.width !== W * 2 || source.height !== H * 2) throw new Error("The globe is " + source.width + " by " + source.height);
  // From here the page draws only when a frame is asked for. Its clock runs fast, so it never lowers the resolution.
  let clock = performance.now(), queue = [];
  window.requestAnimationFrame = f => queue.push(f);
  await new Promise(done => setTimeout(done, 300));

  const sheet = document.createElement("canvas"), c = sheet.getContext("2d", { alpha: false });
  sheet.width = W * 2; sheet.height = H * 2;
  const shown = new Map(), names = [...document.querySelectorAll("#labels span")];
  const font = (weight, size) => { c.font = weight + " " + size + "px Inter"; };
  function write(text, x, y, width, line) {
    let row = "";
    for (const word of text.replace(/(\d) (?=(mi|km|in|mm|million)\b)|(?<=\d (mi|in)) (?=\()/g, "$1\u00a0").split(" ")) {
      const next = row ? row + " " + word : word;
      if (row && c.measureText(next).width > width) { c.fillText(row, x, y); y += line; row = word; } else row = next;
    }
    c.fillText(row, x, y);
    return y + line;
  }
  function drawNames(t) {
    c.textAlign = "center"; c.textBaseline = "alphabetic"; c.lineJoin = "round";
    for (const el of names) {
      // Names come and go when they would touch. They fade here, because a sudden change is distracting in a film.
      const was = shown.get(el) ?? 0, now = Math.min(Math.max(was + (el.style.visibility === "visible" ? 1 : -1) / (FPS * 0.3), 0), 1);
      shown.set(el, now);
      const [x, y] = el.style.transform.match(/-?[\d.]+(?=px)/g)?.map(Number) ?? [];
      if (!now || x === undefined) continue;
      const pin = el.className === "pin";
      c.globalAlpha = ease(now) * ease(t / 1.2) * (el.className === "deep" ? 1 - ease(t - 37) : 1);
      font(el.className && !pin ? 500 : 600, 17);
      c.strokeStyle = "#0b0809d8"; c.lineWidth = 5; c.strokeText(el.textContent, x, y + 18);
      c.fillStyle = el.className === "sea" ? "#dfe9ec" : el.className === "deep" ? "#f0c9a8" : INK;
      c.fillText(el.textContent, x, y + 18);
      if (pin) { c.beginPath(); c.arc(x, y - 4, 5, 0, 7); c.lineWidth = 3; c.strokeStyle = BACK; c.stroke(); c.fill(); }
    }
    c.globalAlpha = 1; c.textAlign = "left";
  }
  function drawTime(t, age) {
    const show = fade(t, 4.6, LENGTH + 1), n = Math.round(age), x0 = 72, x1 = W - 72, y = H - 62, at = v => x1 - (x1 - x0) * v / OLDEST;
    c.globalAlpha = show; c.fillStyle = INK; font(680, 104);
    c.fillText(n ? String(n) : "Today", 68, 178);
    font(500, 25); c.fillStyle = SOFT;
    if (n) c.fillText("million years ago", 72, 218);
    font(500, 16); c.textAlign = "center";
    for (const [name, a, b] of eras) {
      const on = age <= a && (age > b || !b);
      c.fillStyle = on ? "#ffffff40" : "#ffffff16"; c.fillRect(at(a) + 1, y, at(b) - at(a) - 2, 28);
      c.fillStyle = on ? "#fff" : SOFT; c.fillText(name, (at(a) + at(b)) / 2, y + 20);
    }
    c.fillStyle = ACCENT; c.fillRect(at(age) - 1.5, y - 7, 3, 42);
    c.textAlign = "left"; c.globalAlpha = 1;
  }
  function drawCaption(t) {
    const line = captions.find(v => t >= v.from && t < v.to);
    if (!line) return;
    const show = fade(t, line.from, line.to), rise = (1 - ease((t - line.from) / 0.7)) * 14;
    c.globalAlpha = show; c.fillStyle = INK;
    font(680, line.big ? 76 : 40);
    let y = write(line.title, 72, (line.big ? 470 : 560) + rise, LEFT, line.big ? 80 : 48);
    font(400, line.big ? 27 : 25); c.fillStyle = "#e0d6cf";
    y = write(line.text, 72, y + (line.big ? -14 : 2), LEFT - 110, 37);
    if (line.link) { font(600, 25); c.fillStyle = ACCENT; c.fillText(line.link, 72, y + 22); }
    c.globalAlpha = 1;
  }
  // The page draws once and the result goes on the sheet. Two passes make a slow change between all slabs and one plate.
  function paint(only, alpha) {
    const box = document.getElementById("farallon"), run = queue;
    box.checked = only; box.onchange();
    queue = []; clock += 10;
    for (const f of run) f(clock);
    c.globalAlpha = alpha; c.drawImage(source, 0, 0); c.globalAlpha = 1;
  }
  function draw(frame) {
    const t = frame / FPS, age = track.time(t);
    globe.setTime(age); globe.setClear(track.clear(t)); globe.look(track.lon(t), track.lat(t), track.far(t));
    const only = fade(t, ...FARALLON, 0.9);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (only < 1) paint(false, 1);
    if (only > 0) paint(true, only);
    c.setTransform(2, 0, 0, 2, 0, 0);
    drawNames(t); drawTime(t, age); drawCaption(t);
    c.globalAlpha = 0.95 * ease(t / 1.2); font(400, 15); c.fillStyle = MUTED;
    c.fillText("Plate motions: Müller et al. (2022), CC BY 4.0, adapted. The slabs are inferred from the plate motions, not measured.", 72, H - 14);
    c.globalAlpha = ease((t - LENGTH + 0.7) / 0.65);
    if (c.globalAlpha) { c.fillStyle = BACK; c.fillRect(0, 0, W, H); }
    c.globalAlpha = 1;
  }
  async function save(frame) {
    draw(frame);
    const blob = await new Promise(done => sheet.toBlob(done, "image/jpeg", 0.96));
    const reply = await fetch("/frame/" + String(frame).padStart(4, "0"), { method: "POST", body: blob });
    if (!reply.ok) throw new Error("Frame " + frame + " was not saved");
  }
  // A part starts half a second early, so that the names have settled when its first frame is saved.
  const lead = from => { shown.clear(); for (let k = Math.max(from - FPS / 2, 0); k < from; k++) draw(k); };
  const film = {
    draw, save, lead, done: 0, error: null,
    async part(from, to) {
      lead(from);
      try { for (let k = from; k < to; k++) { await save(k); film.done++; } } catch (e) { film.error = String(e); }
    }
  };
  return film;
}
