// The scroll story, the maps and the charts of The Lines Moved Too.
const BASE = new URL(".", import.meta.url).pathname;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const number = (value) => value.toLocaleString("en-US");
const signed = (value) => (value > 0 ? "+" : value < 0 ? "−" : "") + number(Math.abs(value));
const percent = (value) => (value * 100).toFixed(1) + "%";

const svg = (tag, attributes = {}, parent = null, text = "") => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text) element.textContent = text;
  parent?.append(element);
  return element;
};

const tip = document.createElement("div");
tip.className = "lm-tip";
tip.hidden = true;
document.body.append(tip);
const showTip = (event, value, label) => {
  tip.replaceChildren();
  const strong = document.createElement("strong");
  strong.textContent = value;
  const span = document.createElement("span");
  span.textContent = label;
  tip.append(strong, span);
  tip.hidden = false;
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX || box.left + box.width / 2;
  const y = event.clientY || box.top;
  tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, x - tip.offsetWidth / 2)) + "px";
  tip.style.top = Math.max(8, y - tip.offsetHeight - 14) + "px";
};
const hideTip = () => { tip.hidden = true; };
const addTip = (element, value, label) => {
  element.addEventListener("pointermove", (event) => showTip(event, value, label));
  element.addEventListener("pointerleave", hideTip);
};

const onNear = (element, run) => {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    run();
  }, { rootMargin: "600px" });
  observer.observe(element);
};
const values = (group) => Object.fromEntries($$("select, input:checked, input[type=range]", group).filter((item) => !item.disabled).map((item) => [item.name, item.value]));
const choices = (group, run) => group.addEventListener("change", () => run(values(group)));

/* The 3D map */
const story = $("#scene-story");
const stage = $("#stage");
const steps = $$("[data-view]", story);
let scene = null;
let current = "intro";
const showStep = () => {
  const middle = innerHeight * 0.6;
  let active = steps[0];
  for (const step of steps) if (step.getBoundingClientRect().top < middle) active = step;
  if (active.dataset.view === current) return;
  current = active.dataset.view;
  stage.dataset.view = current;
  scene?.show(current);
};
addEventListener("scroll", showStep, { passive: true });

async function loadScene() {
  const button = $("#load-scene");
  button.hidden = true;
  $("#scene-status").textContent = "Loading the 3D map.";
  try {
    const { createScene } = await import("./scene.mjs");
    scene = await createScene({ canvas: $("#scene"), labels: $("#scene-labels"), base: BASE, reducedMotion });
    stage.classList.add("is-ready");
    $("#scene-status").textContent = "";
    $("#explore").hidden = false;
    scene.set({ rise: 1 });
    scene.show(current);
  } catch (error) {
    console.warn("The 3D map did not load.", error);
    $("#scene-status").textContent = "The 3D map did not load. The still image shows the county in 2020.";
  }
}
if (navigator.connection?.saveData) {
  const button = $("#load-scene");
  button.hidden = false;
  button.addEventListener("click", loadScene);
} else loadScene();

const tools = $("#scene-tools");
const toolState = () => {
  const picked = values(tools);
  const year = { 2000: [1, 0, 0], 2010: [0, 1, 0], 2020: [0, 0, 1] }[picked.year];
  scene.set({ year, rise: picked.people ? 1 : 0, land: picked.land ? 1 : 0, lines: picked.lines ? year : [0, 0, 0] });
  $("#tool-total").textContent = $("#tool-total").dataset["y" + picked.year];
};
const setExplore = (on) => {
  stage.classList.toggle("is-exploring", on);
  document.body.classList.toggle("lm-locked", on);
  tools.hidden = !on;
  $("#explore").hidden = on;
  scene.explore(on);
  if (on) {
    toolState();
    $("#explore-done").focus();
  } else {
    scene.show(current);
    $("#explore").focus();
  }
};
$("#explore").addEventListener("click", () => setExplore(true));
$("#explore-done").addEventListener("click", () => setExplore(false));
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && stage.classList.contains("is-exploring")) setExplore(false);
});
tools.addEventListener("change", toolState);

/* Seven census maps */
const decades = $("#decades");
const decadeButtons = $$("[data-year]", decades);
let playing = 0;
const showDecade = (button) => {
  decadeButtons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
  $$("[data-map]", decades).forEach((image) => image.classList.toggle("is-on", image.dataset.map === button.dataset.year));
  $("#decade-read").textContent = button.dataset.year + ": " + button.dataset.people + " people in " + button.dataset.tracts + " tracts";
};
const stopDecades = () => {
  clearInterval(playing);
  playing = 0;
  $("#decade-play").textContent = "Play";
};
decadeButtons.forEach((button) => button.addEventListener("click", () => {
  stopDecades();
  showDecade(button);
}));
$("#decade-play").addEventListener("click", () => {
  if (playing) return stopDecades();
  let i = decadeButtons.findIndex((button) => button.getAttribute("aria-pressed") === "true");
  const next = () => {
    i = (i + 1) % decadeButtons.length;
    showDecade(decadeButtons[i]);
    if (i === decadeButtons.length - 1) stopDecades();
  };
  playing = setInterval(next, 1300);
  $("#decade-play").textContent = "Stop";
  next();
});

/* Zones: what one area looked like at two censuses */
const pathOf = (rings) => rings.map((ring) => {
  let d = "M" + ring[0] + " " + ring[1] + "l";
  for (let i = 2; i < ring.length; i += 2) d += ring[i] + " " + ring[i + 1] + " ";
  return d + "z";
}).join("");
const pointsOf = (ring) => {
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < ring.length; i += 2) points.push([x += ring[i], y += ring[i + 1]]);
  return points;
};
const boxOf = (shapes) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const shape of shapes) for (const ring of shape.r) for (const [x, y] of pointsOf(ring)) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
};
// A label point that is inside the shape: the widest part of a few horizontal cuts.
const labelPoint = (shape) => {
  const [, y0, , y1] = boxOf([shape]);
  const spans = (y) => {
    const hits = [];
    for (const ring of shape.r) {
      const points = pointsOf(ring);
      points.forEach(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay > y) !== (by > y)) hits.push(ax + (y - ay) / (by - ay) * (bx - ax));
      });
    }
    hits.sort((a, b) => a - b);
    return hits.filter((_, i) => i % 2 === 0).map((start, i) => [start, hits[i * 2 + 1]]);
  };
  const common = (first, second) => first.flatMap(([a, b]) => second.map(([c, d]) => [Math.max(a, c), Math.min(b, d)])).filter(([a, b]) => b > a);
  const gap = (y1 - y0) / 14;
  let best = [0, 0, 0];
  for (let cut = 2; cut < 23; cut++) {
    const y = y0 + (y1 - y0) * cut / 24 + 0.31;
    for (const [a, b] of common(common(spans(y - gap), spans(y)), spans(y + gap))) {
      const size = (b - a) * (1 - Math.abs(cut - 12) / 28);
      if (size > best[2]) best = [(a + b) / 2, y, size];
    }
  }
  return best;
};

async function buildZones() {
  const data = await fetch(BASE + "data/tracts.json").then((response) => response.json());
  const form = $("#zone-form");
  const select = $("#zone-select");
  const map = $("#zone-map");
  const size = [data.width / data.unit, data.height / data.unit];
  map.setAttribute("viewBox", "0 0 " + size.join(" "));
  const layer = $("g", map);
  const tractsOf = (year, ids) => ids.map((id) => data.tracts[year].find((tract) => tract.id === id));

  const drawSide = (holder, year, tracts, box) => {
    const art = $("svg", holder);
    art.replaceChildren();
    const pad = Math.max(box[2] - box[0], box[3] - box[1]) * 0.04;
    const side = Math.max(box[2] - box[0], box[3] - box[1]) + pad * 2;
    const x = (box[0] + box[2] - side) / 2;
    const y = (box[1] + box[3] - side) / 2;
    art.setAttribute("viewBox", [x, y, side, side].join(" "));
    art.setAttribute("aria-label", "The area at the " + year + " census: " + tracts.map((t) => number(t.p)).join(", ") + " people in " + tracts.length + (tracts.length === 1 ? " tract." : " tracts."));
    for (const tract of tracts) {
      const path = svg("path", { d: pathOf(tract.r), class: "lm-tract" }, art);
      addTip(path, number(tract.p) + " people", "Tract " + tract.id.replace(/(\d{4})(\d\d)/, "$1.$2") + ", " + year);
    }
    if (tracts.length <= 9) for (const tract of tracts) {
      const [lx, ly, room] = labelPoint(tract);
      const text = number(tract.p);
      const font = Math.min(side * 0.062, room / text.length * 1.45);
      if (font > side * 0.024) svg("text", { x: lx, y: ly + font * 0.35, "font-size": font, class: "lm-tract-label" }, art, text);
    }
    $("[data-total]", holder).textContent = number(tracts.reduce((sum, tract) => sum + tract.p, 0));
    $("[data-count]", holder).textContent = tracts.length + (tracts.length === 1 ? " tract" : " tracts");
    $("[data-label]", holder).textContent = year;
  };

  let rows = [];
  const pick = (row) => {
    const [from, to] = values(form).censuses.split("-");
    $$("path", layer).forEach((path) => path.classList.toggle("is-picked", path.dataset.zone === String(row.z)));
    select.value = String(row.z);
    const before = tractsOf(from, row.ta);
    const after = tractsOf(to, row.tb);
    const box = boxOf([row]);
    drawSide($("#zone-before"), from, before, box);
    drawSide($("#zone-after"), to, after, box);
    const change = row.b - row.a;
    $("#zone-change").textContent = signed(change) + " people";
    const largest = Math.max(...after.map((tract) => tract.p));
    $("#zone-note").textContent = before.length === 1 && after.length > 1 && change > 0 && largest < row.a
      ? "Each new tract has fewer people than the old tract. The area has more."
      : before.length === 1 && after.length === 1
        ? "The tract covers the same ground at both censuses, so one subtraction is enough."
        : "The lines inside this area changed. Only the total for the whole area has an exact change.";
  };
  const drawPair = (first) => {
    const { censuses: pair } = values(form);
    const [from, to] = pair.split("-");
    rows = data.zones[pair];
    layer.replaceChildren();
    select.replaceChildren();
    for (const row of rows) {
      const changed = row.ta.length + row.tb.length > 2;
      const path = svg("path", { d: pathOf(row.r), class: changed ? "lm-zone is-changed" : "lm-zone", "data-zone": row.z }, layer);
      addTip(path, signed(row.b - row.a) + " people", row.c + ", " + from + " to " + to + ". " + row.ta.length + " to " + row.tb.length + (row.tb.length === 1 ? " tract" : " tracts"));
      path.addEventListener("click", () => pick(row));
    }
    const changed = rows.filter((row) => row.ta.length + row.tb.length > 2).sort((a, b) => a.c.localeCompare(b.c) || a.z - b.z);
    const same = rows.filter((row) => row.ta.length + row.tb.length === 2).sort((a, b) => a.c.localeCompare(b.c) || a.z - b.z);
    for (const [label, list] of [["The lines changed", changed], ["The same tract at both censuses", same]]) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const row of list) group.append(new Option(row.c + ", zone " + row.z + ": " + row.ta.length + " to " + row.tb.length + (row.tb.length === 1 ? " tract" : " tracts"), row.z));
      select.append(group);
    }
    pick(rows.find((row) => row.z === first) ?? changed[0]);
  };
  select.addEventListener("change", () => pick(rows.find((row) => String(row.z) === select.value)));
  form.addEventListener("change", (event) => {
    if (event.target !== select) drawPair(null);
  });
  drawPair(Number(form.dataset.first));
}
onNear($("#zones"), buildZones);

/* The weight in a crosswalk */
const weight = $("#weight");
const showWeight = () => {
  const old = Number(weight.dataset.old);
  const west = Number(weight.dataset.west);
  const east = Number(weight.dataset.east);
  const share = Number(weight.value) / 100;
  const westOld = Math.round(old * share);
  const eastOld = old - westOld;
  $("#weight-read").textContent = weight.value + " percent west, " + (100 - weight.value) + " percent east";
  for (const [side, start, end] of [["west", westOld, west], ["east", eastOld, east]]) {
    $("#" + side + "-start").textContent = number(start);
    const cell = $("#" + side + "-change");
    cell.textContent = signed(end - start);
    cell.dataset.sign = end > start ? "gain" : end < start ? "loss" : "none";
  }
};
weight.addEventListener("input", showWeight);
showWeight();

/* Land cover */
async function buildLand() {
  const image = await fetch(BASE + "data/land.png").then((r) => r.blob()).then((blob) => createImageBitmap(blob, { colorSpaceConversion: "none" }));
  const source = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
  source.drawImage(image, 0, 0);
  const bits = source.getImageData(0, 0, image.width, image.height).data;
  const canvas = $("#land-map");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  const output = context.createImageData(image.width, image.height);
  const colors = [[110, 47, 26], [148, 66, 32], [192, 92, 38], [228, 127, 51], [245, 171, 84], [255, 214, 128]];
  const draw = (last) => {
    const pixels = output.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const value = bits[i];
      pixels[i + 3] = 0;
      if (value & 64) pixels.set([126, 172, 205, 235], i);
      if (!(value & 128)) continue;
      for (let year = 0; year <= last; year++) if (value >> year & 1) {
        pixels[i] = colors[year][0];
        pixels[i + 1] = colors[year][1];
        pixels[i + 2] = colors[year][2];
        pixels[i + 3] = 245;
        break;
      }
    }
    context.putImageData(output, 0, 0);
    const input = $("#land-year");
    const row = $$("#land-table tbody tr")[last];
    const cells = $$("th, td", row).map((cell) => cell.textContent);
    $("#land-read").textContent = cells[0] + ": " + cells[1] + " km² developed, " + cells[2] + " km² impervious";
    input.setAttribute("aria-valuetext", cells[0]);
    $$("#land-legend li").forEach((item, i) => item.classList.toggle("is-off", i > last));
  };
  const input = $("#land-year");
  input.addEventListener("input", () => draw(Number(input.value)));
  draw(Number(input.value));
}
onNear($("#land"), buildLand);

/* Charts */
const chartFrame = (holder, height, label) => {
  holder.replaceChildren();
  const width = Math.max(300, holder.clientWidth);
  return { art: svg("svg", { viewBox: "0 0 " + width + " " + height, width, height, role: "img", "aria-label": label }, holder), width };
};
const figures = fetch(BASE + "data/figures.json").then((response) => response.json());

async function buildRho() {
  const data = await figures;
  const form = $("#rho-form");
  const draw = () => {
    const { pair, cells } = values(form);
    const rows = data.rho.filter((row) => row[3] === cells && row[4] === pair);
    const series = [["tracts", "Fixed 2020 tracts", (row) => row[0] === "2020 tracts"], ["zones", "Common zones", (row) => row[0] !== "2020 tracts"]]
      .map(([key, name, test]) => ({ key, name, points: rows.filter(test).sort((a, b) => a[1] - b[1]) }));
    const { art, width } = chartFrame($("#rho-chart"), 300, "Rank correlation in three decades on two routes. The table below gives the values.");
    const left = 38;
    const right = width - 16;
    const y = (value) => 262 - value * 300;
    const x = (i) => left + 40 + i * (right - left - 80) / 2;
    for (const tick of [0, 0.2, 0.4, 0.6, 0.8]) {
      svg("line", { x1: left, x2: right, y1: y(tick), y2: y(tick), class: "lm-grid" }, art);
      svg("text", { x: left - 8, y: y(tick) + 4, class: "lm-axis", "text-anchor": "end" }, art, tick.toFixed(1));
    }
    ["1990 to 2000", "2000 to 2010", "2010 to 2020"].forEach((label, i) => svg("text", { x: x(i), y: 286, class: "lm-axis", "text-anchor": "middle" }, art, label));
    for (const { key, name, points } of series) {
      svg("polyline", { points: points.map((p, i) => x(i) + "," + y(p[5])).join(" "), class: "lm-line is-" + key }, art);
      points.forEach((point, i) => {
        const dot = svg("g", { tabindex: 0, role: "img", "aria-label": name + ", " + point[1] + " to " + point[2] + ": " + point[5].toFixed(2) }, art);
        svg("circle", { cx: x(i), cy: y(point[5]), r: 16, fill: "transparent" }, dot);
        svg(key === "zones" ? "rect" : "circle", key === "zones" ? { x: x(i) - 5, y: y(point[5]) - 5, width: 10, height: 10, class: "lm-dot is-zones" } : { cx: x(i), cy: y(point[5]), r: 5.5, class: "lm-dot is-tracts" }, dot);
        const other = series.find((s) => s.key !== key).points[i][5];
        const above = point[5] > other || (point[5] === other && key === "tracts");
        svg("text", { x: x(i), y: y(point[5]) + (above ? -13 : 22), class: "lm-value", "text-anchor": "middle" }, dot, point[5].toFixed(2));
        addTip(dot, point[5].toFixed(2), name + ", " + point[1] + " to " + point[2]);
      });
    }
    const lowest = series.map(({ points }) => points[2][5] < points[0][5] && points[2][5] < points[1][5]);
    $("#rho-read").textContent = lowest[0] && lowest[1]
      ? "The last decade is the lowest on both routes."
      : "The last decade is not the lowest on " + (!lowest[0] && !lowest[1] ? "either route." : lowest[0] ? "common zones." : "fixed 2020 tracts.");
    $("#rho-read").dataset.ok = String(lowest[0] && lowest[1]);
  };
  form.addEventListener("change", draw);
  new ResizeObserver(draw).observe($("#rho-chart"));
}
onNear($("#rho"), buildRho);

async function buildShare() {
  const data = await figures;
  const form = $("#share-form");
  const draw = () => {
    const { count, decade, cover, cut } = values(form);
    const later = decade === "2010-2020";
    const basis = later ? cover : "start";
    $$("[name=cover]", form).forEach((input) => { input.disabled = !later; });
    const share = (leg) => data.share.find((row) => row[0] === decade && row[1] === basis && row[2] === leg && row[3] === count && row[4] === cut)[5];
    const rows = [["tract", "Fixed 2020 tracts", share("tract")], ["zone", "Common zones", share("zone")]];
    const { art, width } = chartFrame($("#share-chart"), 178, rows.map((row) => row[1] + ": " + percent(row[2])).join(". "));
    const x = (value) => value * (width - 20) + 4;
    for (const tick of [0, 0.25, 0.75, 1]) {
      svg("line", { x1: x(tick), x2: x(tick), y1: 22, y2: 150, class: "lm-grid" }, art);
    }
    for (const tick of [0, 0.25, 0.5, 0.75, 1]) svg("text", { x: x(tick), y: 170, class: "lm-axis", "text-anchor": tick === 0 ? "start" : tick === 1 ? "end" : "middle" }, art, tick * 100 + "%");
    rows.forEach(([leg, name, value], i) => {
      const top = 48 + i * 56;
      svg("text", { x: x(0), y: top - 8, class: "lm-row-label" }, art, name);
      const bar = svg("path", { d: "M" + x(0) + " " + top + "H" + (x(value) - 4) + "q4 0 4 4v12q0 4 -4 4H" + x(0) + "z", class: "lm-bar is-" + (leg === "tract" ? "tracts" : "zones"), tabindex: 0, role: "img", "aria-label": name + ": " + percent(value) }, art);
      addTip(bar, percent(value), name);
      svg("text", { x: x(value) + 8, y: top + 15, class: "lm-value" }, art, percent(value));
    });
    svg("line", { x1: x(0.5), x2: x(0.5), y1: 20, y2: 150, class: "lm-half" }, art);
    svg("text", { x: x(0.5), y: 13, class: "lm-axis", "text-anchor": "middle" }, art, "Half: 50%");
    const over = rows.filter((row) => row[2] >= 0.5).length;
    $("#share-read").textContent = over === 2 ? "More than half on both routes." : over === 0 ? "Less than half on both routes." : "The routes disagree: one is above half and one is below.";
    $("#share-read").dataset.ok = String(over === 2);
  };
  form.addEventListener("change", draw);
  new ResizeObserver(draw).observe($("#share-chart"));
}
onNear($("#share"), buildShare);

/* Two routes, one map */
const swipe = $("#swipe");
$("input", swipe).addEventListener("input", (event) => {
  swipe.style.setProperty("--cut", event.target.value + "%");
});

/* The findings */
const board = $("#board");
choices($("#board-form"), ({ verdict }) => {
  let shown = 0;
  for (const card of $$("[data-verdict]", board)) {
    card.hidden = verdict !== "all" && card.dataset.verdict !== verdict;
    if (!card.hidden) shown++;
  }
  $("#board-read").textContent = shown + (shown === 1 ? " finding" : " findings");
});
showStep();
