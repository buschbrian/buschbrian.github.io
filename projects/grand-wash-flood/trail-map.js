// The trail view's controls: a small plan of the way, the named stops, and a line that says where you are and what the water does.
const { min, max, hypot, floor, round, sin, cos, PI } = Math;
const $ = (id) => document.getElementById(id);
export const clockText = (m) => {
  const h = floor(m / 60);
  return ((h + 11) % 12) + 1 + ":" + String(floor(m % 60)).padStart(2, "0") + (h < 12 ? " a.m." : " p.m.");
};
// depth for the trail and trailhead views: to about 3 inches under a foot, then to half a foot
export const deep = (m) => {
  const f = m * 3.281,
    quarter = round(f * 4),
    half = round(f * 2) / 2;
  if (f < 0.25) return "under 3 inches";
  return quarter < 4 ? "about " + quarter * 3 + " inches" : "about " + half + (half === 1 ? " foot" : " feet");
};
// meters from a place to a line of points, and whether it is inside a closed one
const toLine = (x, y, l) =>
    l.slice(1).reduce((best, [bx, by], i) => {
      const [ax, ay] = l[i],
        dx = bx - ax,
        dy = by - ay,
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      return min(best, hypot(x - ax - dx * t, y - ay - dy * t));
    }, Infinity),
  inside = (x, y, l) =>
    l.reduce((odd, [ax, ay], i) => {
      const [bx, by] = l[(i + 1) % l.length];
      return ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay) ? !odd : odd;
    }, false);

export function makeTrailMap({ T, walk, getTime }) {
  const map = $("map"),
    pick = $("stop"),
    where = $("trailwhere"),
    here = $("trailhere"),
    said = $("said");
  walk.stops.forEach((q, i) => pick.add(new Option(i + 1 + ". " + q.name, q.id)));
  pick.onchange = () => {
    walk.stop(pick.value);
    const q = walk.stops.find((o) => o.id === pick.value);
    said.textContent = "Moved to " + q.name + ".";
  };
  $("next").onclick = () => {
    const q = walk.stops.find((o) => o.s > walk.where() + 8) || walk.stops[0];
    walk.stop(q.id);
    said.textContent = "Moved to " + q.name + ".";
  };
  $("follow").onclick = () => (walk.following() ? walk.stopFollow() : walk.startFollow());
  $("rise").onclick = () => walk.rise();
  $("mapshow").onclick = (e) => {
    const on = $("trail").classList.toggle("mapped");
    e.currentTarget.setAttribute("aria-pressed", on);
    size();
  };
  for (const [id, k] of [
    ["fwd", "fwd"],
    ["rev", "back"],
  ]) {
    const b = $(id),
      set = (on) => () => {
        if (on) walk.stopFollow();
        walk.press[k] = on;
      };
    b.addEventListener("pointerdown", set(true));
    for (const n of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) b.addEventListener(n, set(false));
    // the keyboard holds the button as long as the key is down
    b.addEventListener("keydown", (e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), set(true)()));
    b.addEventListener("keyup", set(false));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  // the plan: north up, the trail, the road, the river and the numbered stops
  const all = [];
  for (let s = 0; s <= walk.length; s += 15) all.push([walk.at(s).x, walk.at(s).y, s]);
  const xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]),
    box = [min(...xs) - 90, min(...ys) - 90, max(...xs) + 90, max(...ys) + 90],
    base = document.createElement("canvas"),
    g = map.getContext("2d");
  let k = 1,
    ox = 0,
    oy = 0,
    w = 0,
    h = 0,
    pr = 1;
  const px = (x, y) => [ox + (x - box[0]) * k, h - oy - (y - box[1]) * k];
  const trace = (c, line) => {
    c.beginPath();
    line.forEach((p, i) => c[i ? "lineTo" : "moveTo"](...px(p[0], p[1])));
  };
  function size() {
    w = map.clientWidth;
    h = map.clientHeight;
    if (!w) return;
    pr = min(2, devicePixelRatio);
    map.width = base.width = w * pr;
    map.height = base.height = h * pr;
    k = min(w / (box[2] - box[0]), h / (box[3] - box[1]));
    ox = (w - (box[2] - box[0]) * k) / 2;
    oy = (h - (box[3] - box[1]) * k) / 2;
    const c = base.getContext("2d");
    c.scale(pr, pr);
    c.lineCap = c.lineJoin = "round";
    for (const [line, color, wide] of [
      [T.J.river, "#6fa8c9", 4],
      [T.J.road, "#d8d3c8", 2],
      [all, "#f4efe6", 4],
    ]) {
      trace(c, line);
      c.strokeStyle = color;
      c.lineWidth = wide;
      c.stroke();
    }
    draw();
  }
  function draw() {
    if (!w) return;
    const now = getTime();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, map.width, map.height);
    g.drawImage(base, 0, 0);
    g.scale(pr, pr);
    g.lineCap = "round";
    // where the model's water has reached by this minute
    g.strokeStyle = "#d2691e";
    g.lineWidth = 4;
    g.beginPath();
    for (let i = 1; i < all.length; i++) {
      const m = walk.arrival(all[i][2]);
      if (m === null || m > now) continue;
      g.moveTo(...px(all[i - 1][0], all[i - 1][1]));
      g.lineTo(...px(all[i][0], all[i][1]));
    }
    g.stroke();
    g.font = "600 9px Bahn, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    walk.stops.forEach((q, i) => {
      const [a, b] = px(...q.xy);
      g.beginPath();
      g.arc(a, b, 6, 0, 2 * PI);
      g.fillStyle = q.id === pick.value ? "#ffc79a" : "#0b0f1c";
      g.fill();
      g.strokeStyle = "#f4efe6";
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = q.id === pick.value ? "#0b0f1c" : "#f4efe6";
      g.fillText(i + 1, a, b + 0.5);
    });
    // you, and the way you look
    const [a, b] = px(...walk.here()),
      t = walk.yaw();
    g.beginPath();
    g.moveTo(a + sin(t) * 13, b - cos(t) * 13);
    g.lineTo(a + sin(t + 2.5) * 8, b - cos(t + 2.5) * 8);
    g.lineTo(a, b);
    g.lineTo(a + sin(t - 2.5) * 8, b - cos(t - 2.5) * 8);
    g.closePath();
    g.fillStyle = "#7fe0ff";
    g.strokeStyle = "#0b0f1c";
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
  }
  // a click on the plan goes to the nearest place on the way
  map.addEventListener("click", (e) => {
    const r = map.getBoundingClientRect(),
      cx = e.clientX - r.left,
      cy = e.clientY - r.top;
    const stop = walk.stops.find((q) => {
      const [a, b] = px(...q.xy);
      return hypot(a - cx, b - cy) < 9;
    });
    if (stop) return walk.stop(stop.id);
    const n = walk.near(box[0] + (cx - ox) / k, box[1] + (h - oy - cy) / k);
    if (n.off * k < 24) {
      walk.stopFollow();
      walk.go(n.s);
    }
  });

  const POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  function words() {
    const [x, y] = walk.here(),
      s = walk.where(),
      now = getTime(),
      from = (o) => hypot(o.xy[0] - x, o.xy[1] - y),
      q = walk.stops.reduce((a, b) => (from(b) < from(a) ? b : a)),
      // the list shows the nearest stop along the trail, and of two as near, the one nearer on the ground
      along = (o) => Math.abs(o.s - s) + from(o) / 1e3,
      listed = walk.stops.reduce((a, b) => (along(b) < along(a) ? b : a)),
      miles = (min(s, T.line.length) / 1609).toFixed(1);
    // where you stand: at a stop, on the road, in the parking or at the river, or else along the way
    const stopAt = (id) => walk.stops.find((o) => o.id === id).s,
      name =
        from(q) < 12
          ? q.name
          : toLine(x, y, T.J.road) < 5
            ? "On Highway 24"
            : T.J.parking.some((l) => inside(x, y, l))
              ? "In the lower parking area"
              : toLine(x, y, T.J.road) < 9
                ? "Beside Highway 24"
                : toLine(x, y, T.J.river) < 20
                  ? "At the Fremont River"
                  : from(q) < 40
                    ? q.name
                    : s > stopAt("enter") && s < stopAt("leave")
                      ? "In the Narrows"
                      : s > T.line.length
                        ? "Past the end of the trail"
                        : "In Grand Wash";
    const top =
      name +
      ", " +
      miles +
      " miles down the trail. Looking " +
      POINTS[((round(walk.yaw() / (PI / 4)) % 8) + 8) % 8] +
      (walk.above() ? ", from above" : "");
    if (where.textContent !== top) where.textContent = top;
    const w = T.waterAt(x, y),
      d = w ? w.level - T.hAt(x, y) : 0;
    let text;
    if (w && d >= 0.012) {
      const v = hypot(w.u, w.v) * 3.281;
      text =
        "Modeled water here: " +
        deep(d) +
        " deep" +
        (v < 0.75 ? ", barely moving" : ", moving about " + round(v) + (round(v) === 1 ? " foot" : " feet") + " a second");
    } else if (w && walk.ever(x, y) && w.come > now + 0.4) text = "Dry here. In the model, water arrives at " + clockText(w.come);
    else if (walk.ever(x, y)) text = "Dry here now in the model";
    else text = "Dry here. The model puts no water on this spot";
    if (here.textContent !== text) here.textContent = text;
    // keep the list on the stop you are standing at
    if (document.activeElement !== pick) pick.value = listed.id;
    $("follow").textContent = walk.following() ? "Stop following" : "Follow the flood";
    $("follow").setAttribute("aria-pressed", walk.following());
    $("rise").textContent = walk.above() ? "Come down" : "From above";
    $("rise").setAttribute("aria-pressed", walk.above());
    map.setAttribute(
      "aria-label",
      "Plan of the trail, north up. " + top + ". " + text + ". Choose a stop from the list to move.",
    );
  }
  let wait = 0;
  addEventListener("resize", size);
  return {
    size,
    update(d) {
      if ((wait -= d) > 0) return;
      wait = 0.15;
      if (!w) size();
      words();
      draw();
    },
    now() {
      words();
      draw();
    },
  };
}
