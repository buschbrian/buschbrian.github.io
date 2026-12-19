import { loadData, createEngine } from "/projects/great-salt-lake-sculpture/engine.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const $ = (id) => document.getElementById(id);
const statusEl = $("status");

function monthName(t) {
  const y = Math.floor(t);
  const m = Math.min(11, Math.max(0, Math.round((t - y) * 12 - 0.5)));
  return MONTHS[m] + " " + y;
}
const ft = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " ft";
const SVG = "http://www.w3.org/2000/svg";
function el(name, attrs = {}, parent) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

async function main() {
  let data;
  try {
    data = await loadData((f) => { $("progress").style.width = Math.round(f * 100) + "%"; });
  } catch (err) {
    statusEl.textContent = err.message;
    return;
  }
  // the axis labels are drawn into textures, so Inter must be ready first
  try { await document.fonts.load("400 68px Inter"); } catch (err) { /* fall back to the system font */ }
  let eng;
  try {
    eng = createEngine($("view"), data);
  } catch (err) {
    statusEl.textContent = "This page needs WebGL 2, which this browser does not provide.";
    console.error(err);
    return;
  }
  $("loading").hidden = true;
  statusEl.textContent = "";
  const { months, nM } = eng;

  // readout
  const yearEl = $("year");
  yearEl.max = String(nM - 1);
  yearEl.value = String(nM - 1);
  function readout(i) {
    const m = months[i];
    $("when").textContent = monthName(m[0]);
    $("levels").textContent = m[3] ? "South Arm " + ft(m[1]) + "\nNorth Arm " + ft(m[2]) : "Whole lake " + ft(m[1]);
    const notes = [];
    if (m[4]) notes.push("The USGS level for this month is an estimate.");
    if (m[3] && m[5]) notes.push("The North Arm level is an estimate from the South Arm.");
    $("estimate").textContent = notes.join(" ");
    yearEl.setAttribute("aria-valuetext", monthName(m[0]));
  }

  // level chart: South Arm (and the North Arm from 1959), estimated months shaded, current month marked
  const svg = $("chart");
  const CW = 320, CH = 120, PL = 38, PR = 8, PT = 10, PB = 20;
  const t0 = months[0][0], t1 = months[nM - 1][0];
  let lo = Infinity, hi = -Infinity, hiI = 0, loI = 0;
  months.forEach((m, i) => {
    lo = Math.min(lo, m[1], m[3] ? m[2] : m[1]);
    hi = Math.max(hi, m[1]);
    if (m[1] > months[hiI][1]) hiI = i;
    if (m[1] < months[loI][1]) loI = i;
  });
  lo = Math.floor(lo - 0.5); hi = Math.ceil(hi + 0.5);
  const X = (t) => PL + ((t - t0) / (t1 - t0)) * (CW - PL - PR);
  const Y = (v) => PT + ((hi - v) / (hi - lo)) * (CH - PT - PB);
  svg.setAttribute("viewBox", "0 0 " + CW + " " + CH);
  let run = null;
  months.forEach((m, i) => {
    if (m[4] && run === null) run = i;
    if ((!m[4] || i === nM - 1) && run !== null) {
      el("rect", { x: X(months[run][0]), y: PT, width: Math.max(0.6, X(m[0]) - X(months[run][0])), height: CH - PT - PB, class: "est" }, svg);
      run = null;
    }
  });
  for (const v of [lo + 1, Math.round((lo + hi) / 2), hi - 1]) {
    el("line", { x1: PL, x2: CW - PR, y1: Y(v), y2: Y(v), class: "grid" }, svg);
    el("text", { x: PL - 4, y: Y(v) + 3, class: "tick", "text-anchor": "end" }, svg).textContent = v.toLocaleString("en-US");
  }
  for (const yr of [1850, 1900, 1950, 2000]) el("text", { x: X(yr), y: CH - 6, class: "tick", "text-anchor": "middle" }, svg).textContent = String(yr);
  const path = (arr, col) => "M" + arr.map((m) => X(m[0]).toFixed(1) + "," + Y(m[col]).toFixed(1)).join("L");
  el("path", { d: path(months, 1), class: "south" }, svg);
  el("path", { d: path(months.filter((m) => m[3]), 2), class: "north" }, svg);
  for (const [i, anchor] of [[hiI, "start"], [loI, "end"]]) {
    const m = months[i];
    el("circle", { cx: X(m[0]), cy: Y(m[1]), r: 2.2, class: "rec" }, svg);
    el("text", { x: X(m[0]) + (anchor === "start" ? 4 : -4), y: Y(m[1]) + (i === hiI ? 3 : -4), class: "rec-label", "text-anchor": anchor }, svg).textContent =
      (i === hiI ? "High " : "Low ") + ft(m[1]) + ", " + monthName(m[0]);
  }
  const mark = el("line", { y1: PT, y2: CH - PB, class: "mark" }, svg);
  const dotS = el("circle", { r: 3, class: "dot-s" }, svg), dotN = el("circle", { r: 3, class: "dot-n" }, svg);
  function moveMark(i) {
    const m = months[i], x = X(m[0]);
    mark.setAttribute("x1", x); mark.setAttribute("x2", x);
    dotS.setAttribute("cx", x); dotS.setAttribute("cy", Y(m[1]));
    dotN.setAttribute("cx", x); dotN.setAttribute("cy", Y(m[2]));
    dotN.style.display = m[3] ? "" : "none";
  }
  function monthFromChart(ev) {
    const r = svg.getBoundingClientRect();
    const vx = ((ev.clientX - r.left) / r.width) * CW;
    const t = t0 + ((vx - PL) / (CW - PL - PR)) * (t1 - t0);
    return Math.round(((t - t0) / (t1 - t0)) * (nM - 1));
  }
  let scrubbing = false;
  svg.addEventListener("pointerdown", (ev) => {
    scrubbing = true;
    try { svg.setPointerCapture(ev.pointerId); } catch (err) { /* the drag still works inside the chart */ }
    stopPlay();
    setMonth(monthFromChart(ev));
  });
  svg.addEventListener("pointermove", (ev) => { if (scrubbing) setMonth(monthFromChart(ev)); });
  for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => { scrubbing = false; });

  function setMonth(i) {
    i = Math.min(nM - 1, Math.max(0, i));
    eng.setMonth(i);
    yearEl.value = String(i);
    readout(i);
    moveMark(i);
  }
  yearEl.addEventListener("input", () => { stopPlay(); setMonth(Number(yearEl.value)); });

  // cut
  const cutEl = $("cut");
  function applyCut() {
    const a = document.querySelector("input[name=cut-axis]:checked").value;
    cutEl.disabled = a === "none";
    eng.setCut(a, Number(cutEl.value) / 1000);
  }
  cutEl.addEventListener("input", applyCut);
  document.querySelectorAll("input[name=cut-axis]").forEach((r) => r.addEventListener("change", applyCut));

  // play
  const playEl = $("play");
  const PLAY_MS = 32000;
  let playing = false, playStart = 0;
  function stopPlay() {
    if (!playing) return;
    playing = false;
    eng.setPlaying(false);
    playEl.textContent = "Play 1847 to 2025";
    playEl.setAttribute("aria-pressed", "false");
  }
  playEl.addEventListener("click", () => {
    if (playing) { stopPlay(); return; }
    const from = Number(yearEl.value) >= nM - 1 ? 0 : Number(yearEl.value);
    playStart = performance.now() - (from / (nM - 1)) * PLAY_MS;
    playing = true;
    eng.setPlaying(true);
    playEl.textContent = "Pause";
    playEl.setAttribute("aria-pressed", "true");
  });
  eng.onFrame((now) => {
    if (!playing) return;
    const f = Math.min(1, (now - playStart) / PLAY_MS);
    setMonth(Math.round(f * (nM - 1)));
    if (f >= 1) stopPlay();
  });

  // views
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => eng.setView(b.dataset.view)));

  // hover shows the month under the pointer; a click or tap opens the lake in that month
  const canvas = $("view"), tip = $("tip");
  let hoverPending = null, down = null;
  canvas.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || ev.buttons) { tip.hidden = true; return; }
    if (hoverPending) { hoverPending.ev = ev; return; }
    hoverPending = { ev };
    requestAnimationFrame(() => {
      const e = hoverPending.ev;
      hoverPending = null;
      const r = canvas.getBoundingClientRect();
      const hit = eng.pick(e.clientX - r.left, e.clientY - r.top);
      if (!hit) { tip.hidden = true; canvas.style.cursor = ""; return; }
      const info = eng.infoAt(hit.x, hit.y, hit.z);
      tip.textContent = monthName(months[info.month][0]) + ". " + info.arm + " " + ft(info.level) + (info.estimated ? ", estimated" : "") + ".";
      tip.style.left = e.clientX - r.left + 14 + "px";
      tip.style.top = e.clientY - r.top + 14 + "px";
      tip.hidden = false;
      canvas.style.cursor = "pointer";
    });
  });
  canvas.addEventListener("pointerleave", () => { tip.hidden = true; });
  canvas.addEventListener("pointerdown", (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; tip.hidden = true; });
  canvas.addEventListener("pointerup", (ev) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5 || performance.now() - down.t > 450) { down = null; return; }
    down = null;
    const r = canvas.getBoundingClientRect();
    const hit = eng.pick(ev.clientX - r.left, ev.clientY - r.top);
    if (hit) { stopPlay(); setMonth(hit.month); }
  });

  for (const e of document.querySelectorAll("#panel input, #panel button, [data-view]")) e.disabled = false;
  applyCut();
  setMonth(nM - 1);
}

main();
