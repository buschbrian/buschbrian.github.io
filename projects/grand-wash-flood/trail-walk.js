// Moving along the trail: walking, looking around, rising above the canyon, following the flood and the named stops.
// It needs only the trail data, the camera, the canvas and, if the mouth part has them, its own named places.
import * as THREE from "three";
const { min, max, abs, hypot, sin, cos, atan2, exp, PI, round, floor } = Math,
  cl = (v, a, b) => min(b, max(a, v)),
  turn = (a) => atan2(sin(a), cos(a)),
  sm = (t) => t * t * (3 - 2 * t),
  EYE = 1.7,
  DEG = PI / 180;

// Distances are meters walked along the OpenStreetMap trail line. The Narrows were found from the lidar: the narrowest span
// through the line, 4 m above the floor, stays under about 18 m from 1,850 m to 2,260 m and is least, 9 m, at 2,050 m. It first
// drops under 20 m at 1,740 m. OpenStreetMap's "The Narrows" node (38.2725667, -111.2028002) falls at 2,110 m, inside that reach.
// The crossing and the river are past the end of the mapped trail: over the road above the culvert and down to the near bank.
const BEYOND = [
    [1166, 913],
    [1158, 921],
    [1157, 930],
    [1165, 939],
    [1174, 945],
  ],
  STOPS = [
    { id: "top", name: "Upper trailhead", s: 0 },
    { id: "closes", name: "Where the canyon closes in", s: 1740 },
    { id: "enter", name: "Entering the Narrows", s: 1850 },
    { id: "tight", name: "Tightest part of the Narrows", s: 2045 },
    { id: "leave", name: "Leaving the Narrows", s: 2265 },
    { id: "above", name: "Above Highway 24", s: 3620 },
    { id: "road", name: "Highway 24 and lower parking", at: [1168, 910], look: [1150, 935] },
    { id: "river", name: "Fremont River", at: [1174, 945], look: [1157, 922] },
  ];

export function makeTrailWalk({ T, cam, canvas, spots = [], setTime, getTime, fade = (f) => f() }) {
  // the way through: the trail, then the crossing to the river
  const P = T.J.line.map((p) => [p[0], p[1]]);
  for (const [x, y] of BEYOND) {
    const [a, b] = P[P.length - 1],
      n = Math.ceil(hypot(x - a, y - b) / 2);
    for (let i = 1; i <= n; i++) P.push([a + ((x - a) * i) / n, b + ((y - b) * i) / n]);
  }
  // The drawn walls stand up to about 1 m in from the lidar, so the camera keeps 1.5 m from steep rock (slope over 1 that
  // rises above where you stand). Where the trail line runs closer than that, the way is held toward the middle of the passage.
  const ROOM = 1.5,
    RING = [0.5, 1, ROOM].flatMap((r) => Array.from({ length: 12 }, (_, i) => [sin(i * 0.5236) * r, cos(i * 0.5236) * r, r]));
  const room = (px, py) => {
    const h = T.hAt(px, py);
    if (T.slopeAt(px, py, 0.5) > 1.4) return 0;
    for (const [a, b, r] of RING) if (T.hAt(px + a, py + b) - h > 0.5 && T.slopeAt(px + a, py + b, 0.6) > 1) return r - 0.5;
    return ROOM;
  };
  // the nearest place with room on a line across the way, or else the roomiest one: [offset, x, y]
  const across = (px, py, a) => {
    let best = null,
      score = -1e9;
    for (let o = -6; o <= 6; o += 0.25) {
      const qx = px + cos(a) * o,
        qy = py - sin(a) * o,
        r = room(qx, qy),
        v = r >= ROOM ? 100 - abs(o) : r * 10 - abs(o) * 0.3 - max(0, T.hAt(qx, qy) - T.hAt(px, py)) * 8;
      if (v > score) ((score = v), (best = [o, qx, qy]));
      if (!o && r >= ROOM) return [0, px, py];
    }
    return best;
  };
  const side = P.map(([px, py], i) => {
    const a = P[max(0, i - 3)],
      b = P[min(P.length - 1, i + 3)],
      dir = atan2(b[0] - a[0], b[1] - a[1]);
    return [across(px, py, dir)[0], dir];
  });
  P.forEach((p, i) => {
    let sum = 0,
      n = 0;
    for (let j = max(0, i - 3); j <= min(P.length - 1, i + 3); j++, n++) sum += side[j][0];
    const [o, dir] = side[i],
      put = (v) => [p[0] + cos(dir) * v, p[1] - sin(dir) * v],
      smooth = put(sum / n);
    P[i] = room(...smooth) >= min(ROOM, room(...put(o))) ? smooth : put(o);
  });
  const D = [0];
  for (let i = 1; i < P.length; i++) D.push(D[i - 1] + hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const length = D[D.length - 1],
    Z = P.map(([x, y]) => T.hAt(x, y));
  const at = (s) => {
    s = cl(s, 0, length);
    let a = 0,
      b = P.length - 2;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (D[m] <= s) a = m;
      else b = m - 1;
    }
    const k = (s - D[a]) / (D[a + 1] - D[a] || 1);
    return { x: P[a][0] + (P[a + 1][0] - P[a][0]) * k, y: P[a][1] + (P[a + 1][1] - P[a][1]) * k };
  };
  const near = (x, y) => {
    let k = 0,
      best = 1e12;
    for (let i = 0; i < P.length; i++) {
      const d = (P[i][0] - x) ** 2 + (P[i][1] - y) ** 2;
      if (d < best) ((best = d), (k = i));
    }
    return { s: D[k], off: Math.sqrt(best), z: Z[k], i: k };
  };
  // compass bearing of the way downhill at a distance, in radians from north
  const bearing = (s, ahead = 14) => {
    const a = at(min(s, length - ahead) - 4),
      b = at(min(s, length - ahead) + ahead);
    return atan2(b.x - a.x, b.y - a.y);
  };

  const stops = STOPS.map((q) => ({ ...q }));
  for (const q of spots) {
    const same = stops.find((o) => o.id === q.id);
    if (same) Object.assign(same, { at: undefined, s: undefined }, q);
    else stops.push({ ...q });
  }
  for (const q of stops) {
    if (q.s === undefined) q.s = near(...q.at).s;
    else q.at = undefined;
    q.xy = q.at || [at(q.s).x, at(q.s).y];
  }
  stops.sort((a, b) => a.s - b.s);

  // when the model's water reaches each stretch of the trail, within 12 m of it
  const STEP = 5,
    HALF = 12,
    rows = floor(length / STEP) + 1,
    wide = HALF * 2 + 1,
    arrive = new Array(rows).fill(null),
    band = [];
  for (let r = 0; r < rows; r++) {
    const p = at(r * STEP),
      a = bearing(r * STEP);
    for (let o = -HALF; o <= HALF; o++) band.push([p.x + cos(a) * o, p.y - sin(a) * o]);
  }
  const was = getTime ? getTime() : 715;
  for (const m of [730, 740, 750, 765, 780, 790, 810, 835, 859]) {
    T.set(m);
    band.forEach(([x, y], k) => {
      const w = T.waterAt(x, y);
      if (!w || w.level - T.hAt(x, y) < 0.05) return;
      const r = floor(k / wide);
      if (arrive[r] === null || w.come < arrive[r]) arrive[r] = w.come;
    });
  }
  // The front to follow is where the model's water first gets SURGE meters deep near the trail. Rain on the canyon sends a trickle down
  // most of the wash well before that. Its minutes are made to run one way down the canyon (pool adjacent violators).
  const SURGE = 0.5,
    surge = [];
  for (let d = 0; d < length; d += 20) {
    const p = at(d),
      a = bearing(d);
    for (let o = -14; o <= 14; o += 2) surge.push({ r: d, x: p.x + cos(a) * o, y: p.y - sin(a) * o });
  }
  const first = new Map(),
    before = new Map();
  let m0 = 0;
  for (const m of T.J.water.times) {
    T.set(m);
    const deep = new Map();
    for (const q of surge) if (!first.has(q.r)) deep.set(q.r, max(deep.get(q.r) || 0, T.depthAt(q.x, q.y) || 0));
    for (const [r, h] of deep) {
      const h0 = before.get(r) || 0;
      if (h >= SURGE) first.set(r, m0 ? m0 + ((m - m0) * (SURGE - h0)) / (h - h0) : m);
      before.set(r, h);
    }
    m0 = m;
  }
  T.set(was);
  const pools = [];
  [...first]
    .sort((a, b) => a[0] - b[0])
    .forEach(([d, m]) => {
      pools.push({ sum: m, n: 1, last: d });
      while (pools.length > 1) {
        const b = pools[pools.length - 1],
          a = pools[pools.length - 2];
        if (a.sum / a.n <= b.sum / b.n) break;
        pools.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n, last: b.last });
      }
    });
  const front = (s) => {
    const q = pools.find((o) => o.last >= s) || pools[pools.length - 1];
    return q ? q.sum / q.n : 859;
  };

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let x = 0,
    y = 0,
    s = 0,
    yaw = 0,
    pitch = 0,
    z = 0,
    speed = 0,
    held = 0,
    up = false,
    lift = 0,
    high = 0,
    goal = null, // a place clicked on, [x, y]
    along = null, // a distance to travel to on the trail
    lean = 0, // look direction against the trail's while traveling
    follow = null,
    enabled = false,
    moved = true;
  const keys = new Set(),
    press = { fwd: false, back: false },
    focus = new THREE.Vector3();

  const off = (px, py) => hypot(px - x, py - y);
  // may a walker step from here to there: near the trail, on the floor, not too steep and not against rock
  const open = (px, py) => {
    const n = near(px, py);
    // the way itself is always open
    if (n.off < 0.7) return true;
    if (n.off > (n.s > length - 200 ? 90 : 55)) return false;
    const h = T.hAt(px, py);
    if (h - n.z > 4 || T.slopeAt(px, py, 0.7) > 1.3) return false;
    if (h - T.hAt(x, y) > 1.2 * off(px, py) + 0.25) return false;
    const r = room(px, py);
    return r >= ROOM || r > room(x, y);
  };
  const step = (dir, d) => {
    for (; d > 0.001; d -= 0.5) {
      const l = min(0.5, d);
      const way = [0, 0.6, -0.6, 1.15, -1.15].find((t) => open(x + sin(dir + t) * l, y + cos(dir + t) * l));
      if (way === undefined) return false;
      x += sin(dir + way) * l * cos(way);
      y += cos(dir + way) * l * cos(way);
    }
    return true;
  };
  const surface = (px, py) => {
    const h = T.hAt(px, py),
      l = T.levelAt(px, py);
    return l > h + 0.03 ? l : h;
  };
  const overhead = () => {
    let top = T.hAt(x, y) + 70;
    for (let a = 0; a < 6.28; a += 0.524)
      for (const r of [20, 45]) top = max(top, T.hAt(x + cos(a) * r, y + sin(a) * r) + 25);
    return top;
  };
  const rest = () => {
    goal = along = null;
    speed = held = 0;
  };
  const stopFollow = () => {
    if (!follow) return;
    follow = null;
    pitch = -0.05;
    api.onchange?.();
  };
  const settle = () => {
    z = surface(x, y) + EYE;
    high = overhead();
    moved = true;
  };
  const put = (px, py, a, p = -0.02) => {
    rest();
    if (room(px, py) < ROOM) [, px, py] = across(px, py, bearing(near(px, py).s));
    x = px;
    y = py;
    s = near(x, y).s;
    yaw = a;
    pitch = p;
    settle();
    place();
    api.onchange?.();
  };
  // stand on the trail at a distance, looking down it
  const go = (d) => {
    d = cl(+d || 0, 0, length);
    const p = at(d);
    put(p.x, p.y, bearing(d));
    s = d;
  };
  const stop = (id) => {
    const q = stops.find((o) => o.id === id);
    if (!q) return;
    stopFollow();
    fade(() => put(q.xy[0], q.xy[1], q.look ? atan2(q.look[0] - q.xy[0], q.look[1] - q.xy[1]) : bearing(q.s), q.pitch));
  };

  function place() {
    const u = sm(lift),
      back = 45 * u * u,
      a = yaw,
      p = pitch * (1 - u) + max(-1.35, min(-0.5, pitch - 0.9)) * u,
      h = z + (max(high, z + 20) - z) * u;
    cam.position.set(x - sin(a) * back, h, -(y - cos(a) * back));
    cam.rotation.set(p, -a, 0, "YXZ");
    focus.set(x + sin(a) * 15, z, -(y + cos(a) * 15));
  }

  // looking, walking to a place clicked on, and moving along the trail by scroll or pinch
  const fingers = new Map();
  let tap = null,
    pinch = 0;
  const travel = (d) => {
    stopFollow();
    goal = null;
    speed = 0;
    if (along === null) lean = turn(yaw - bearing(s));
    along = cl((along ?? s) + d, max(0, s - 80), min(length, s + 80));
    if (calm.matches) {
      const to = along;
      fade(() => {
        const p = at(to);
        put(p.x, p.y, bearing(to) + lean, pitch);
        s = to;
      });
    }
  };
  // the first place where the line of sight from the camera meets ground or water
  const under = (cx, cy) => {
    const r = canvas.getBoundingClientRect(),
      v = new THREE.Vector3(((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2, 0.5)
        .unproject(cam)
        .sub(cam.position)
        .normalize();
    for (let d = 1.5; d < 400; d += max(0.5, d * 0.02)) {
      const px = cam.position.x + v.x * d,
        py = -(cam.position.z + v.z * d);
      if (cam.position.y + v.y * d < surface(px, py)) return [px, py];
    }
    return null;
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (!enabled) return;
    canvas.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    tap = fingers.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      pinch = hypot(a[0] - b[0], a[1] - b[1]);
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!enabled || !was) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (tap && hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) tap = null;
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()],
        d = hypot(a[0] - b[0], a[1] - b[1]);
      travel((d - pinch) * 0.15);
      pinch = d;
    } else if (!tap) {
      stopFollow();
      // the picture moves with the finger
      const k = (cam.fov * DEG) / canvas.clientHeight;
      yaw -= (e.clientX - was[0]) * k;
      pitch = cl(pitch + (e.clientY - was[1]) * k, -1.1, 0.9);
      if (along !== null) lean = turn(yaw - bearing(s));
      moved = true;
    }
  });
  const lifted = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (enabled && tap && e.type === "pointerup" && e.timeStamp - tap.t < 600) {
      const to = under(e.clientX, e.clientY);
      if (to) {
        stopFollow();
        along = null;
        if (calm.matches) {
          // walk there out of sight, as far as the way is open
          fade(() => {
            const a = atan2(to[0] - x, to[1] - y);
            step(a, min(150, off(...to)));
            put(x, y, a, pitch);
          });
        } else goal = to;
      }
    }
    tap = null;
  };
  canvas.addEventListener("pointerup", lifted);
  canvas.addEventListener("pointercancel", lifted);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!enabled) return;
      e.preventDefault();
      travel(-cl(e.deltaY * (e.deltaMode ? 16 : 1), -120, 120) * (e.ctrlKey ? 0.6 : 0.09));
    },
    { passive: false },
  );
  const MOVE = { ArrowUp: "f", w: "f", ArrowDown: "b", s: "b", ArrowLeft: "l", a: "l", ArrowRight: "r", d: "r" };
  const keyOf = (e) => MOVE[e.key.length > 1 ? e.key : e.key.toLowerCase()];
  addEventListener("keydown", (e) => {
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") return stopFollow();
    const k = keyOf(e);
    // the arrow keys scroll the About panel while it is open
    if (!k || e.target.closest?.("input, select, textarea") || document.getElementById("about").open) return;
    e.preventDefault();
    stopFollow();
    keys.add(k);
  });
  addEventListener("keyup", (e) => keys.delete(keyOf(e)));
  addEventListener("blur", () => {
    keys.clear();
    press.fwd = press.back = false;
  });

  // Follow the flood: down the canyon 5 m over the water, keeping just behind where the model's front has got to
  const FAST = 18;
  let hop = 0;
  const startFollow = () => {
    rest();
    up = false;
    const m = front(0) - 0.5;
    fade(() => {
      setTime?.(max(715, m));
      go(0);
      follow = { s: 0, m: max(715, m), v: 0 };
      api.onchange?.();
    });
  };
  const ride = (d) => {
    const f = follow;
    // a time set from elsewhere ends the ride
    if (getTime && abs(getTime() - f.m) > 0.2) return stopFollow();
    if (calm.matches) {
      hop += d;
      if (hop > 4) {
        hop = 0;
        const to = min(length, f.s + 150);
        fade(() => (f.s = to));
      }
    } else {
      f.v = min(FAST, f.v + d * 6);
      f.s = min(length, f.s + f.v * d * cl((length - f.s) / 40, 0.15, 1));
    }
    s = f.s;
    const p = at(s);
    x = p.x;
    y = p.y;
    // with reduced motion the view is already turned when the picture comes back
    yaw += turn(bearing(s, 45) - yaw) * (calm.matches ? 1 : 1 - exp(-d * 1.6));
    pitch += (-0.2 - pitch) * (calm.matches ? 1 : 1 - exp(-d * 2));
    // the clock keeps up with the front 30 m ahead, at least twice real time, and never runs back
    const want = front(min(length, s + 30)) + 0.6;
    f.m = min(859, max(f.m + d / 30, f.m + min(want - f.m, d * 1.2)));
    setTime?.(f.m);
    if (s >= length - 0.5) {
      stopFollow();
      const q = stops[stops.length - 1];
      yaw = q.look ? atan2(q.look[0] - x, q.look[1] - y) : yaw;
    }
  };

  const api = {
    length,
    stops,
    at,
    near,
    go,
    stop,
    room,
    move: step,
    stopFollow,
    startFollow,
    focus,
    calm,
    press,
    where: () => s,
    here: () => [x, y],
    yaw: () => yaw,
    pitch: () => pitch,
    following: () => !!follow,
    above: () => up,
    arrival: (r) => arrive[cl(floor(r / STEP), 0, rows - 1)],
    // does the page ever show water on this spot, by the depth at which the map's line says so
    ever: (px, py) => (T.crestAt(px, py) ?? -99) - T.hAt(px, py) >= 0.012,
    rise(on) {
      up = on ?? !up;
      stopFollow();
      if (up) high = overhead();
      if (calm.matches) fade(() => ((lift = up ? 1 : 0), place()));
      moved = true;
      api.onchange?.();
    },
    get enabled() {
      return enabled;
    },
    set enabled(v) {
      enabled = v;
      if (!v) {
        rest();
        keys.clear();
        fingers.clear();
        stopFollow();
      }
    },
    // a place and a look direction from the address: s along the way, x and y off it, yaw and pitch in degrees, up=1 from above
    open(Q) {
      go(Q.get("s") ?? 0);
      const num = (k) => (Q.has(k) && Number.isFinite(+Q.get(k)) ? +Q.get(k) : null);
      if (num("x") !== null && num("y") !== null && near(num("x"), num("y")).off < 200) put(num("x"), num("y"), yaw);
      if (num("yaw") !== null) yaw = num("yaw") * DEG;
      if (num("pitch") !== null) pitch = cl(num("pitch") * DEG, -1.1, 0.9);
      if (num("up")) ((up = true), (lift = 1), (high = overhead()));
      place();
      api.onchange?.();
    },
    link() {
      const p = at(s),
        q = { s: round(s), yaw: round((turn(yaw) / DEG + 360) % 360), pitch: round(pitch / DEG) };
      if (off(p.x, p.y) > 2) Object.assign(q, { x: round(x), y: round(y) });
      if (up) q.up = 1;
      return q;
    },
    moved() {
      const m = moved;
      moved = false;
      return m;
    },
    set() {},
    step(d) {
      const x0 = x,
        y0 = y;
      if (follow) ride(d);
      else {
        const f = +(keys.has("f") || press.fwd) - +(keys.has("b") || press.back),
          r = +keys.has("r") - +keys.has("l");
        if (r) {
          yaw += r * d * 1.4;
          if (along !== null) lean += r * d * 1.4;
          moved = true;
        }
        if (f) {
          goal = along = null;
          held += d;
          // eased starts, 7 m a second on foot, faster after three seconds and when above
          const top = (held > 3 ? 12 : 7) * (up ? 3 : 1);
          speed += (f * top - speed) * (1 - exp(-d * 4));
        } else {
          held = 0;
          speed *= exp(-d * 8);
          if (abs(speed) < 0.1) speed = 0;
        }
        if (along !== null) {
          const gap = along - s,
            v = cl(gap * 2.5, -28, 28);
          s = abs(gap) < 0.1 ? along : s + v * d;
          const p = at(s),
            // coming back from off the trail is a glide, not a jump
            k = min(1 - exp(-d * 5), ((abs(v) + 8) * d) / (off(p.x, p.y) || 1));
          x += (p.x - x) * k;
          y += (p.y - y) * k;
          yaw += cl(turn(bearing(s) + lean - yaw), -1.3 * d, 1.3 * d);
          if (abs(gap) < 0.1 && off(p.x, p.y) < 0.2) along = null;
        } else if (goal) {
          const gap = off(...goal),
            dir = atan2(goal[0] - x, goal[1] - y);
          speed += (min(up ? 30 : 12, gap * 1.6 + 0.5) - speed) * (1 - exp(-d * 3));
          yaw += cl(turn(dir - yaw), -1.1 * d, 1.1 * d);
          if (gap < 0.4 || !step(dir, min(gap, speed * d))) ((goal = null), (speed = 0));
        } else if (speed) {
          if (!step(speed > 0 ? yaw : yaw + PI, abs(speed) * d)) speed = 0;
        }
        if ((x !== x0 || y !== y0) && along === null) s = near(x, y).s;
      }
      // eye height above the ground or the water, whichever is higher, eased as the water rises
      const top = surface(x, y),
        h = top + (follow ? 5 : EYE);
      z += (h - z) * (follow && calm.matches ? 1 : 1 - exp(-d * (follow ? 2 : 5)));
      z = max(z, top + 0.6);
      if (lift !== +up) {
        lift = cl(lift + (up ? d : -d) / 1.6, 0, 1);
        moved = true;
      }
      if (lift) high += (overhead() - high) * (1 - exp(-d * 1.5));
      if (x !== x0 || y !== y0) moved = true;
      place();
    },
  };
  go(0);
  return api;
}
