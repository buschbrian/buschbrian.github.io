import { loadData, createEngine } from "/projects/great-salt-lake-sculpture/engine.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MOMENTS = [
  { y: 1847, m: 10, view: "oblique", name: "Where the record starts", text: "The record starts in October 1847, with the lake at about 4,200 feet. The USGS levels before 1875 are estimates." },
  { y: 1872, m: 6, view: "oblique", name: "The highest month in the record", text: "In June 1872, the lake reaches 4,211.6 feet. This is the highest monthly level from 1847 to 2025. It is also an estimate." },
  { y: 1959, m: 8, view: "oblique", name: "The causeway splits the lake", text: "In 1959, a solid-fill railroad causeway is complete across the lake. The rivers flow into the South Arm, so the North Arm is usually lower and saltier. From this month on, the North Arm is pink." },
  { y: 1963, m: 11, view: "top", name: "The low of the 1960s", text: "In November 1963, the South Arm falls to 4,191.4 feet, its lowest level of the 1900s. From above, the top face is the lake in that month." },
  { y: 1987, m: 4, view: "south", name: "The floods of the 1980s", text: "Very wet years from 1982 to 1987 raise the South Arm almost 12 feet. In April 1987, it reaches 4,211.5 feet, close to the 1872 high. From the south, compare the width of the top with the 1870s." },
  { y: 2022, m: 11, view: "top", name: "The record low", text: "In November 2022, the South Arm falls to 4,188.7 feet, its lowest level in the record. The USGS marks this month as an estimate." },
  { y: 2025, m: 6, view: "oblique", name: "The lake today", text: "In June 2025, the South Arm is at 4,193.0 feet. That is about 4 feet above the 2022 low and about 18 feet below the 1987 high." },
];

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = () => window.matchMedia("(max-width: 720px)").matches;
const ft = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " ft";
function ym(t) {
  const y = Math.floor(t);
  return [y, Math.min(11, Math.max(0, Math.round((t - y) * 12 - 0.5)))];
}
const monthName = (t) => { const [y, m] = ym(t); return MONTHS[m] + " " + y; };
function el(name, attrs, parent) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

// the intro: offer the scene only where WebGL 2 works
const launch = $("launch"), status = $("status");
if (document.createElement("canvas").getContext("webgl2")) launch.hidden = false;
else status.textContent = "This scene needs WebGL 2, which this browser does not provide.";
launch.addEventListener("click", start);

async function start() {
  launch.disabled = true;
  status.textContent = "Loading the lake data";
  let data;
  try {
    data = await loadData((f) => { status.textContent = "Loading the lake data, " + Math.round(f * 100) + "%"; });
    // the axis labels are drawn into textures, so the font must be ready first
    await document.fonts.load("400 68px Inter").catch(() => {});
  } catch (err) {
    status.textContent = err.message;
    launch.disabled = false;
    return;
  }
  $("intro").hidden = true;
  $("experience").hidden = false;  let eng;
  try {
    eng = createEngine($("view"), data);
  } catch (err) {
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = /graphics card/.test(err.message) ? err.message : "This scene needs WebGL 2, which this browser does not provide.";
    console.error(err);
    return;
  }
  run(eng);
}

function run(eng) {
  const { months, nM } = eng;
  const idxOf = (y, m) => Math.min(nM - 1, Math.max(0, (y - 1847) * 12 + (m - 10)));
  let current = nM - 1;

  // the date and levels in the top-left corner
  function readout(i) {
    const r = months[i], [y, m] = ym(r[0]);
    $("when-year").textContent = String(y);
    $("when-month").textContent = MONTHS[m];
    $("levels").textContent = r[3] ? "South Arm " + ft(r[1]) + "\nNorth Arm " + ft(r[2]) : "Whole lake " + ft(r[1]);
    const notes = [];
    if (r[4]) notes.push("The USGS level for this month is an estimate.");
    if (r[3] && r[5]) notes.push("The North Arm level is an estimate from the South Arm.");
    $("estimate").textContent = notes.join(" ");
  }

  // the timeline: the level chart is also the month slider
  const track = $("track"), svg = $("chart");
  const t0 = months[0][0], t1 = months[nM - 1][0];
  let lo = Infinity, hi = -Infinity;
  for (const r of months) { lo = Math.min(lo, r[1], r[3] ? r[2] : r[1]); hi = Math.max(hi, r[1]); }
  lo = Math.floor(lo - 1); hi = Math.ceil(hi + 1);
  const P = { l: 44, r: 8, t: 14, b: 16 };
  let w = 1, h = 1, cursor = null, hoverLine = null, dotS = null, dotN = null, handle = null, marks = [];
  const X = (t) => P.l + ((t - t0) / (t1 - t0)) * (w - P.l - P.r);
  const Y = (v) => P.t + ((hi - v) / (hi - lo)) * (h - P.t - P.b);
  function draw() {
    w = Math.max(1, track.clientWidth); h = Math.max(1, track.clientHeight);
    P.l = w > 400 ? 44 : 38;
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.replaceChildren();
    let run0 = null;
    months.forEach((r, i) => {
      const est = r[4] || (r[3] && r[5]);
      if (est && run0 === null) run0 = i;
      if ((!est || i === nM - 1) && run0 !== null) {
        el("rect", { x: X(months[run0][0]), y: P.t, width: Math.max(1, X(r[0]) - X(months[run0][0])), height: h - P.t - P.b, class: "est" }, svg);
        run0 = null;
      }
    });
    for (const v of [4190, 4200, 4210]) {
      el("line", { x1: P.l, x2: w - P.r, y1: Y(v), y2: Y(v), class: "grid" }, svg);
      el("text", { x: P.l - 6, y: Y(v) + 3.5, "text-anchor": "end" }, svg).textContent = v.toLocaleString("en-US");
    }
    const step = w > 560 ? 25 : 50;
    for (let yr = 1850; yr <= 2025; yr += step) el("text", { x: X(yr), y: h - 3, "text-anchor": "middle" }, svg).textContent = String(yr);
    const path = (rows, col) => "M" + rows.map((r) => X(r[0]).toFixed(1) + "," + Y(r[col]).toFixed(1)).join("L");
    el("path", { d: path(months, 1), class: "south" }, svg);
    el("path", { d: path(months.filter((r) => r[3]), 2), class: "north" }, svg);
    marks = MOMENTS.map((mo, k) => el("circle", { cx: X(months[idxOf(mo.y, mo.m)][0]), cy: P.t - 7, r: 3.5, class: "moment" + (k === moment ? " on" : "") }, svg));
    hoverLine = el("line", { y1: P.t, y2: h - P.b, class: "hover", visibility: "hidden" }, svg);
    cursor = el("line", { y1: P.t - 2, y2: h - P.b, class: "cursor" }, svg);
    dotS = el("circle", { r: 3.5, class: "dot-s" }, svg);
    dotN = el("circle", { r: 3.5, class: "dot-n" }, svg);
    handle = el("rect", { y: h - P.b - 2, width: 10, height: 6, rx: 2, class: "handle" }, svg);
    moveCursor();
  }
  function moveCursor() {
    if (!cursor) return;
    const r = months[current], x = X(r[0]);
    for (const a of ["x1", "x2"]) cursor.setAttribute(a, x);
    dotS.setAttribute("cx", x); dotS.setAttribute("cy", Y(r[1]));
    dotN.setAttribute("cx", x); dotN.setAttribute("cy", Y(r[2]));
    dotN.style.display = r[3] ? "" : "none";
    handle.setAttribute("x", x - 5);
  }
  const monthAtX = (clientX) => {
    const b = track.getBoundingClientRect();
    const t = t0 + ((clientX - b.left - P.l) / (w - P.l - P.r)) * (t1 - t0);
    return Math.min(nM - 1, Math.max(0, Math.round(((t - t0) / (t1 - t0)) * (nM - 1))));
  };

  function setMonth(i) {
    current = Math.min(nM - 1, Math.max(0, i));
    eng.setMonth(current);
    readout(current);
    moveCursor();
    track.setAttribute("aria-valuenow", String(current));
    track.setAttribute("aria-valuetext", monthName(months[current][0]));
  }

  // pointer and keyboard on the timeline
  const tip = $("tip");
  function showTip(text, x, y) {
    tip.textContent = "";
    const [head, ...rest] = text;
    const b = document.createElement("b");
    b.textContent = head;
    tip.append(b, rest.length ? ". " + rest.join(" ") : "");
    tip.style.display = "block";
    const ew = $("experience").clientWidth;
    tip.style.left = Math.min(x + 14, ew - tip.offsetWidth - 8) + "px";
    tip.style.top = Math.max(8, y - tip.offsetHeight - 10) + "px";
  }
  const hideTip = () => { tip.style.display = "none"; };
  const levelText = (i) => {
    const r = months[i];
    return r[3] ? "South Arm " + ft(r[1]) + (r[4] ? ", estimated" : "") + ". North Arm " + ft(r[2]) + (r[5] ? ", estimated" : "") + "."
      : "Whole lake " + ft(r[1]) + (r[4] ? ", estimated" : "") + ".";
  };
  let scrubbing = false;
  track.addEventListener("pointerdown", (ev) => {
    scrubbing = true;
    try { track.setPointerCapture(ev.pointerId); } catch (err) { /* the drag still works inside the track */ }
    stopPlay(); stopAnim();
    setMonth(monthAtX(ev.clientX));
  });
  track.addEventListener("pointermove", (ev) => {
    if (scrubbing) { setMonth(monthAtX(ev.clientX)); hideTip(); return; }
    if (ev.pointerType !== "mouse") return;
    const i = monthAtX(ev.clientX), x = X(months[i][0]);
    hoverLine.setAttribute("x1", x); hoverLine.setAttribute("x2", x); hoverLine.setAttribute("visibility", "visible");
    const eb = $("experience").getBoundingClientRect(), tb = track.getBoundingClientRect();
    showTip([monthName(months[i][0]), levelText(i)], ev.clientX - eb.left, tb.top - eb.top);
  });
  for (const type of ["pointerup", "pointercancel"]) track.addEventListener(type, () => { scrubbing = false; });
  track.addEventListener("pointerleave", () => { hoverLine?.setAttribute("visibility", "hidden"); hideTip(); });
  track.addEventListener("keydown", (ev) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[ev.key];
    let i = null;
    if (d) i = current + d;
    else if (ev.key === "Home") i = 0;
    else if (ev.key === "End") i = nM - 1;
    if (i === null) return;
    ev.preventDefault();
    stopPlay(); stopAnim();
    setMonth(i);
  });

  // play
  const playEl = $("play"), PLAY_MS = 32000;
  let playing = false, playStart = 0;
  function stopPlay() {
    if (!playing) return;
    playing = false;
    eng.setPlaying(false);
    playEl.textContent = "Play";
    playEl.setAttribute("aria-pressed", "false");
  }
  playEl.addEventListener("click", () => {
    if (playing) { stopPlay(); return; }
    stopAnim();
    const from = current >= nM - 1 ? 0 : current;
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

  // a smooth move to a month, used by the key moments
  let anim = null;
  function stopAnim() { if (anim) { cancelAnimationFrame(anim.raf); anim = null; } }
  function animateTo(target) {
    stopAnim();
    if (reduceMotion()) { setMonth(target); return; }
    const from = current, t0a = performance.now(), dur = 1100;
    const step = (now) => {
      const u = Math.min(1, (now - t0a) / dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      setMonth(Math.round(from + (target - from) * e));
      if (u < 1) anim.raf = requestAnimationFrame(step); else anim = null;
    };
    anim = { raf: requestAnimationFrame(step) };
  }

  // camera views
  const viewButtons = [...document.querySelectorAll("[data-view]")];
  const markView = (name) => viewButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === name)));
  viewButtons.forEach((b) => b.addEventListener("click", () => { eng.setView(b.dataset.view, true, current); markView(b.dataset.view); }));
  eng.controls.addEventListener("start", () => markView(null));
  markView("oblique");

  // key moments
  let moment = -1;
  const list = $("moment-list");
  const items = MOMENTS.map((mo, k) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const yr = document.createElement("span"), nm = document.createElement("span");
    yr.textContent = String(mo.y);
    nm.textContent = mo.name;
    b.append(yr, nm);
    b.addEventListener("click", () => goMoment(k));
    li.append(b);
    list.append(li);
    return b;
  });
  function showMoment() {
    const intro = moment < 0;
    $("moment-step").textContent = intro ? "" : "Moment " + (moment + 1) + " of " + MOMENTS.length;
    $("moment-name").textContent = intro ? "Step through the lake's history" : MOMENTS[moment].name;
    $("moment-text").textContent = intro ? "Each moment sets the month and turns the solid to show it. You can also play all 178 years or drag the timeline." : MOMENTS[moment].text;
    $("prev").disabled = moment <= 0;
    $("next").disabled = moment >= MOMENTS.length - 1;
    $("next").textContent = intro ? "Start" : "Next";
    items.forEach((b, k) => b.setAttribute("aria-current", String(k === moment)));
    marks.forEach((c, k) => c.classList.toggle("on", k === moment));
  }
  function goMoment(k) {
    moment = k;
    const mo = MOMENTS[k];
    stopPlay();
    showMoment();
    const target = idxOf(mo.y, mo.m);
    animateTo(target);
    eng.setView(mo.view, true, target);
    markView(mo.view);
  }
  $("prev").addEventListener("click", () => goMoment(Math.max(0, moment - 1)));
  $("next").addEventListener("click", () => goMoment(Math.min(MOMENTS.length - 1, moment + 1)));

  // cut
  const cutEl = $("cut");
  let cutAxis = "none";
  const cutButtons = [...document.querySelectorAll("[data-cut]")];
  function applyCut() {
    cutEl.disabled = cutAxis === "none";
    cutButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cut === cutAxis)));
    eng.setCut(cutAxis, Number(cutEl.value) / 1000);
  }
  cutButtons.forEach((b) => b.addEventListener("click", () => { cutAxis = b.dataset.cut; applyCut(); }));
  cutEl.addEventListener("input", applyCut);

  // hover shows the month under the pointer; a click or tap opens the lake in that month
  const canvas = $("view");
  let hoverPending = null, down = null;
  canvas.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || ev.buttons) { hideTip(); return; }
    if (hoverPending) { hoverPending.ev = ev; return; }
    hoverPending = { ev };
    requestAnimationFrame(() => {
      const e = hoverPending.ev;
      hoverPending = null;
      const r = canvas.getBoundingClientRect();
      const hit = eng.pick(e.clientX - r.left, e.clientY - r.top);
      if (!hit) { hideTip(); canvas.style.cursor = ""; return; }
      const info = eng.infoAt(hit.x, hit.y, hit.z);
      showTip([monthName(months[info.month][0]), info.arm + " " + ft(info.level) + (info.estimated ? ", estimated" : "") + ". Click to see the lake in this month."], e.clientX - r.left, e.clientY - r.top + 40);
      canvas.style.cursor = "pointer";
    });
  });
  canvas.addEventListener("pointerleave", hideTip);
  canvas.addEventListener("pointerdown", (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; hideTip(); });
  canvas.addEventListener("pointerup", (ev) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5 || performance.now() - down.t > 450) { down = null; return; }
    down = null;
    const r = canvas.getBoundingClientRect();
    const hit = eng.pick(ev.clientX - r.left, ev.clientY - r.top);
    if (hit) { stopPlay(); stopAnim(); setMonth(hit.month); }
  });

  // keep the solid in the open area between the panels
  const exp = $("experience");
  function layout() {
    const eb = exp.getBoundingClientRect();
    const box = (id) => { const b = $(id).getBoundingClientRect(); return { l: b.left - eb.left, r: b.right - eb.left, t: b.top - eb.top, b: b.bottom - eb.top }; };
    const top = box("top");
    if (narrow()) {
      exp.style.setProperty("--toph", Math.round(top.b + 8) + "px");
      const title = box("title"), panel = box("panel");
      eng.setInsets({ top: title.b + 6, left: 12, right: 12, bottom: eb.height - panel.t + 6 });
    } else {
      exp.style.removeProperty("--toph");
      const title = box("title"), panel = box("panel"), tl = box("timeline");
      const right = eb.width - panel.l + 10, bottom = eb.height - tl.t + 8;
      // the date box can sit beside the solid or above it; take whichever leaves the larger open area
      const beside = { top: top.b + 6, left: title.r + 10 }, above = { top: title.b + 8, left: 12 };
      const room = (o) => Math.min(eb.width - o.left - right, (eb.height - o.top - bottom) * 0.9);
      eng.setInsets({ ...(room(beside) >= room(above) ? beside : above), right, bottom });
    }
    draw();
  }
  if (narrow()) $("more").open = false;
  const ro = new ResizeObserver(() => layout());
  for (const id of ["experience", "panel", "title", "top"]) ro.observe($(id));

  showMoment();
  applyCut();
  setMonth(nM - 1);
  layout();
}
