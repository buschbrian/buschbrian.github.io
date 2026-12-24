// A chart of the whole walk: miles across, hours down, bright where the sun reaches the water on the chosen day.
import { sunAt, timeOf } from "./sun.js";
const { floor, max, min, round } = Math;
export const FIRST = 330, LAST = 1290;      // 5:30 a.m. to 9:30 p.m., in minutes
const STEP = 5, ROWS = (LAST - FIRST) / STEP;
const mix = (a, b, t) => a + (b - a) * t;

export function makeStrip(canvas, river) {
  const art = document.createElement("canvas"), ctx = canvas.getContext("2d"), pen = art.getContext("2d"), n = floor(river.last / 2) + 1;
  art.width = n;
  art.height = ROWS;
  const picture = pen.createImageData(n, ROWS), px = picture.data;
  let suns = [], w = 0, h = 0, now = { k: 0, minutes: 720 };

  // Is the sun above the skyline here at each step of the day?
  function day(d) {
    suns = Array.from({ length: ROWS }, (_, i) => sunAt(timeOf(d, FIRST + (i + 0.5) * STEP)));
    for (let r = 0; r < ROWS; r++) {
      const { alt, az } = suns[r], light = min(1, max(0, (alt + 7) / 12)), high = min(1, max(0, alt / 60));
      const shade = [mix(9, 43, light), mix(13, 50, light), mix(27, 76, light)], sun = [255, mix(150, 214, high), mix(62, 138, high)];
      for (let i = 0; i < n; i++) {
        const t = alt > 0 && river.sees(i, az, alt) ? 1 : 0, o = (r * n + i) * 4;
        for (let c = 0; c < 3; c++) px[o + c] = mix(shade[c], sun[c], t);
        px[o + 3] = 255;
      }
    }
    pen.putImageData(picture, 0, 0);
    draw();
  }
  // The times of direct sun at one place, in minutes after midnight.
  function spells(k) {
    const out = [];
    for (let r = 0; r < ROWS; r++) {
      const { alt, az } = suns[r], lit = alt > 0 && river.sees(min(n - 1, round(k / 2)), az, alt), last = out[out.length - 1], at = FIRST + r * STEP;
      if (!lit) continue;
      if (last && at - last[1] <= STEP) last[1] = at + STEP; else out.push([at, at + STEP]);
    }
    return out;
  }
  function size() {
    const r = min(2, devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = round(w * r);
    canvas.height = round(h * r);
    ctx.setTransform(r, 0, 0, r, 0, 0);
    draw();
  }
  const xOf = (k) => k / river.last * w, yOf = (m) => (m - FIRST) / (LAST - FIRST) * h;
  function draw() {
    if (!w) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(art, 0, 0, w, h);
    ctx.font = "600 11px Bahn, sans-serif";
    ctx.textBaseline = "middle";
    for (const [m, word] of [[480, "8 a.m."], [720, "noon"], [960, "4 p.m."], [1200, "8 p.m."]]) {
      const y = yOf(m);
      ctx.fillStyle = "rgba(244, 239, 230, .20)";
      ctx.fillRect(0, round(y), w, 1);
      if (h < 60 && m !== 720) continue;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(9, 13, 27, .72)";
      ctx.strokeText(word, 6, y);
      ctx.fillStyle = "#f4efe6";
      ctx.fillText(word, 6, y);
    }
    ctx.fillStyle = "rgba(244, 239, 230, .30)";
    for (const p of river.places) ctx.fillRect(round(xOf(p.k)), 0, 1, h);
    const x = xOf(now.k), y = yOf(now.minutes);
    ctx.fillStyle = "rgba(255, 255, 255, .85)";
    ctx.fillRect(x - 0.5, 0, 1, h);
    ctx.fillRect(0, y - 0.5, w, 1);
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 7);
    ctx.fillStyle = "#0b0f1c";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  }
  return {
    day, spells, size, xOf,
    mark(k, minutes) { now = { k, minutes }; draw(); },
    read(e) { const r = canvas.getBoundingClientRect(), t = (v) => min(1, max(0, v)); return { k: t((e.clientX - r.left) / r.width) * river.last, minutes: FIRST + t((e.clientY - r.top) / r.height) * (LAST - FIRST) }; },
  };
}
