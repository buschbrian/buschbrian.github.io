(() => {
  "use strict";

  const W = 1440;
  const H = 1080;
  const MAX = 6;
  const root = document.querySelector("#map");
  if (!root) return;
  const viewport = root.querySelector(".viewport");
  const poster = root.querySelector(".poster");
  const target = root.querySelector("#target");
  const readout = root.querySelector("#readout");
  const next = root.querySelector("#next");
  const source = poster.querySelector("source");
  let cells = [];
  let radius = 6;
  let selected = -1;
  let hotspots = [];
  let tour = -1;
  let view = { s: 1, x: 0, y: 0 };

  function clamp(v) {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    v.s = Math.min(MAX, Math.max(1, v.s));
    v.x = Math.min(0, Math.max(w - w * v.s, v.x));
    v.y = Math.min(0, Math.max(h - h * v.s, v.y));
    return v;
  }

  function apply() {
    view = clamp(view);
    if (view.s > 1 && source && !source.dataset.sharp) {
      source.dataset.sharp = "1";
      source.sizes = "2400px";
    }
    poster.style.transform = "translate(" + view.x + "px, " + view.y + "px) scale(" + view.s + ")";
    viewport.classList.toggle("zoomed", view.s > 1);
  }

  function zoomAt(px, py, factor) {
    const s = Math.min(MAX, Math.max(1, view.s * factor));
    const k = s / view.s;
    view = { s, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
    apply();
  }

  function centerOn(x, y, s) {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    view = { s, x: w / 2 - (x / W) * w * s, y: h / 2 - (y / H) * h * s };
    apply();
  }

  function toMap(clientX, clientY) {
    const r = poster.getBoundingClientRect();
    return [(clientX - r.left) / r.width * W, (clientY - r.top) / r.height * H];
  }

  function nearest(x, y, limit) {
    let best = -1;
    let dist = limit * limit;
    cells.forEach((c, i) => {
      const d = (c[0] - x) ** 2 + (c[1] - y) ** 2;
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  }

  function line(text) {
    const parts = text.split(/\s{3,}/);
    if (parts.length < 2) {
      const p = document.createElement("p");
      p.textContent = text;
      return p;
    }
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = parts[0];
    dd.textContent = parts.slice(1).join(" ");
    row.append(dt, dd);
    return row;
  }

  function select(i, follow) {
    selected = i;
    if (i < 0) {
      target.setAttribute("visibility", "hidden");
      readout.replaceChildren();
      return;
    }
    const [x, y, species, status, ...rest] = cells[i];
    target.setAttribute("transform", "translate(" + x + " " + y + ")");
    target.setAttribute("visibility", "visible");
    const title = document.createElement("h2");
    title.textContent = species;
    const state = document.createElement("p");
    state.className = "status";
    state.textContent = status;
    const list = document.createElement("dl");
    const notes = [];
    rest.forEach(text => {
      const el = line(text);
      if (el.tagName === "P") notes.push(el);
      else list.append(el);
    });
    readout.replaceChildren(title, state, ...(list.children.length ? [list] : []), ...notes);
    if (follow) {
      const r = viewport.getBoundingClientRect();
      const p = poster.getBoundingClientRect();
      const sx = p.left + x / W * p.width - r.left;
      const sy = p.top + y / H * p.height - r.top;
      if (sx < 40 || sy < 40 || sx > r.width - 40 || sy > r.height - 40) centerOn(x, y, view.s);
    }
  }

  function step(dx, dy) {
    if (!cells.length) return;
    if (selected < 0) {
      const r = viewport.getBoundingClientRect();
      const [x, y] = toMap(r.left + r.width / 2, r.top + r.height / 2);
      select(nearest(x, y, Infinity), true);
      return;
    }
    const [x0, y0] = cells[selected];
    let best = -1;
    let score = Infinity;
    cells.forEach((c, i) => {
      const vx = c[0] - x0;
      const vy = c[1] - y0;
      const along = vx * dx + vy * dy;
      if (i === selected || along <= 0) return;
      const across = Math.abs(vx * dy - vy * dx);
      const s = along + across * 2;
      if (s < score) {
        score = s;
        best = i;
      }
    });
    if (best >= 0) select(best, true);
  }

  function reset() {
    view = { s: 1, x: 0, y: 0 };
    apply();
  }

  let drag = null;
  viewport.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
  });
  viewport.addEventListener("pointermove", e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (view.s === 1) return;
    if (!drag.moved) viewport.setPointerCapture(e.pointerId);
    drag.moved = true;
    view.x = drag.vx + dx;
    view.y = drag.vy + dy;
    apply();
  });
  viewport.addEventListener("pointerup", e => {
    if (!drag || drag.id !== e.pointerId) return;
    const moved = drag.moved;
    drag = null;
    if (moved) return;
    const [x, y] = toMap(e.clientX, e.clientY);
    const hit = nearest(x, y, radius * Math.max(1.6, 4 / view.s));
    tour = -1;
    select(hit, false);
  });
  viewport.addEventListener("pointercancel", () => { drag = null; });
  viewport.addEventListener("wheel", e => {
    if (!e.ctrlKey && !e.metaKey && view.s === 1) return;
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY / 300));
  }, { passive: false });
  viewport.addEventListener("dblclick", e => {
    const r = viewport.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, e.shiftKey ? 1 / 2 : 2);
  });
  viewport.addEventListener("keydown", e => {
    const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const w = viewport.clientWidth / 2;
    const h = viewport.clientHeight / 2;
    if (keys[e.key]) step(...keys[e.key]);
    else if (e.key === "+" || e.key === "=") zoomAt(w, h, 1.6);
    else if (e.key === "-" || e.key === "_") zoomAt(w, h, 1 / 1.6);
    else if (e.key === "Escape") {
      reset();
      select(-1);
    } else return;
    e.preventDefault();
  });

  root.querySelector("#plus").addEventListener("click", () => zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1.6));
  root.querySelector("#minus").addEventListener("click", () => zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1 / 1.6));
  root.querySelector("#fit").addEventListener("click", reset);
  root.querySelectorAll("[data-place]").forEach(button => {
    button.addEventListener("click", () => {
      const [x, y] = button.dataset.place.split(",").map(Number);
      tour = -1;
      centerOn(x, y, 3);
      select(nearest(x, y, radius * 6), false);
    });
  });
  next.addEventListener("click", () => {
    tour = (tour + 1) % hotspots.length;
    const i = hotspots[tour];
    centerOn(cells[i][0], cells[i][1], 3);
    select(i, false);
    next.textContent = "Hotspot " + (tour + 1) + " of " + hotspots.length + " →";
  });
  window.addEventListener("resize", apply);

  fetch("/projects/bristlecone-pines/cells.json")
    .then(r => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    })
    .then(data => {
      cells = data;
      let d = Infinity;
      for (let i = 0; i < Math.min(cells.length, 300); i++) {
        for (let j = 0; j < cells.length; j++) {
          if (i === j) continue;
          const dist = Math.hypot(cells[i][0] - cells[j][0], cells[i][1] - cells[j][1]);
          if (dist > 1 && dist < d) d = dist;
        }
      }
      radius = d / Math.sqrt(3);
      hotspots = cells.map((c, i) => [c, i]).filter(([c]) => / hotspot$/i.test(c[3]) && !/without/.test(c[3]))
        .sort((a, b) => a[0][0] - b[0][0]).map(([, i]) => i);
      next.textContent = "Explore " + hotspots.length + " hotspots →";
      root.querySelectorAll(".zoom, .places, #next").forEach(el => { el.hidden = false; });
    })
    .catch(() => {
      readout.textContent = "The cell details did not load. The map image is still available.";
    });
})();
