// Names over the canvas. Each frame the most important name takes its place first and the rest fit around it.
const GAP = 9;
const PLACES = {
  up: (w, h) => [-w / 2, -h - GAP], down: (w, h) => [-w / 2, GAP], right: (w, h) => [GAP + 2, -h / 2], left: (w, h) => [-w - GAP - 2, -h / 2],
  upright: (w, h) => [GAP, -h - 3], upleft: (w, h) => [-w - GAP, -h - 3], downright: (w, h) => [GAP, 3], downleft: (w, h) => [-w - GAP, 3], over: (w, h) => [-w / 2, -h / 2]
};
export const AROUND = ["up", "right", "left", "down", "upright", "upleft", "downright", "downleft"];
const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

// items, most important first: { id, w, h, clear, sides, firm, points: [{ x, y, behind }] }. room and blocks are [left, top, right, bottom].
// Returns id -> { x, y, side, point }. A name keeps its last side and point while they still fit, so it doesn't hop.
export function arrange(items, room, blocks, last = new Map()) {
  const out = new Map(), taken = [...blocks];
  // The dots that matter most stay clear of every name.
  for (const { firm, points: [p] } of items) if (firm && p && !p.behind) taken.push([p.x - 5, p.y - 5, p.x + 5, p.y + 5]);
  const fits = function* ({ id, w, h, clear = 2, sides = AROUND, points, dot }) {
    const was = last.get(id), order = was ? [[was.point, was.side]] : [];
    points.forEach((_, i) => sides.forEach(side => order.push([i, side])));
    for (const [i, side] of order) {
      const p = points[i];
      if (!p || p.behind || p.x < room[0] || p.x > room[2] || p.y < room[1] || p.y > room[3]) continue;
      if ((dot ? taken : blocks).some(b => p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3])) continue;
      const [dx, dy] = PLACES[side](w, h), x = p.x + dx, y = p.y + dy;
      if (x < room[0] || y < room[1] || x + w > room[2] || y + h > room[3]) continue;
      const box = [x - clear, y - clear, x + w + clear, y + h + clear];
      if (!taken.some(b => hits(box, b))) yield { box, spot: { x, y, side, point: i } };
    }
  };
  // The firm names go together: if the last one has no place, the ones before it try another side.
  const firm = items.filter(o => o.firm);
  let tries = 0;
  const settle = i => {
    if (i === firm.length) return true;
    for (const { box, spot } of fits(firm[i])) {
      if (++tries > 2000) return false;
      taken.push(box);
      out.set(firm[i].id, spot);
      if (settle(i + 1)) return true;
      taken.pop();
      out.delete(firm[i].id);
    }
    return false;
  };
  const rest = settle(0) ? items.filter(o => !o.firm) : items;
  for (const o of rest) {
    const { value } = fits(o).next();
    if (value) { taken.push(value.box); out.set(o.id, value.spot); }
  }
  return out;
}

// Where to write "1 h" to "4 h": the first cells past that hour, going out from the lowest cell in several directions.
export function steps(land, field, hours = [1, 2, 3, 4], ways = 16) {
  let low = 0;
  for (let i = 1; i < land.n; i++) if (field(i) < field(low)) low = i;
  const [cx, cy] = land.center(low), found = new Map(hours.map(h => [h, []]));
  hours = hours.filter(h => field(low) <= h * 60);
  for (let a = 0; a < ways; a++) {
    // North first, then alternating outward, because the far wall faces the reader.
    const turn = Math.ceil(a / 2) * (a % 2 ? 1 : -1) * 2 * Math.PI / ways, dx = Math.sin(turn), dy = Math.cos(turn), left = new Set(hours);
    let run = 0;
    for (let d = 0; left.size; d += 2) {
      const i = land.cell(cx + dx * d, cy + dy * d);
      if (i < 0) break;
      const t = field(i);
      for (const h of left) if (t > h * 60 && t < Infinity) {
        if (++run > 2) { found.get(h).push([cx + dx * d, cy + dy * d]); left.delete(h); run = 0; }
        break;
      }
    }
  }
  return found;
}

export function names(host, items) {
  let last = new Map();
  const all = items.map(item => {
    const e = document.createElement("span"), text = document.createElement("b");
    text.textContent = item.text;
    e.className = item.kind;
    if (item.color) e.style.setProperty("--c", item.color);
    e.append(text);
    const dot = item.dot ? document.createElement("i") : null;
    if (dot) { dot.className = item.kind; if (item.color) dot.style.setProperty("--c", item.color); host.append(dot); }
    host.append(e);
    return { ...item, e, dot };
  });
  const measure = () => all.forEach(o => { o.w = o.e.offsetWidth; o.h = o.e.offsetHeight; });
  measure();
  document.fonts?.ready.then(measure);
  return {
    all, measure,
    // The name or dot under a touch.
    at(x, y) {
      let best = null, near = 16;
      for (const o of all) {
        const s = o.data && last.get(o.id), p = s && o.points[s.point];
        if (!s) continue;
        const d = Math.min(Math.hypot(p.x - x, p.y - y), Math.hypot(Math.max(s.x - x, 0, x - s.x - o.w), Math.max(s.y - y, 0, y - s.y - o.h)) + 6);
        if (d < near) { near = d; best = o; }
      }
      return best;
    },
    // show(item) is the item's rank, or null to leave it out.
    draw(project, room, blocks, show) {
      const list = [];
      for (const o of all) {
        o.rank = show(o);
        if (o.rank === null) continue;
        o.points = o.at.map(at => project(at, o.firm));
        list.push(o);
      }
      list.sort((a, b) => a.rank - b.rank);
      last = arrange(list, room, blocks, last);
      for (const o of all) {
        const spot = last.get(o.id);
        o.e.classList.toggle("on", !!spot);
        if (spot) o.e.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
        if (!o.dot) continue;
        const p = spot && o.points[spot.point];
        o.dot.classList.toggle("on", !!p);
        if (p) o.dot.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    }
  };
}
