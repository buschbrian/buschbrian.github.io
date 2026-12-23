// Plays a short film of a Beneath map one frame at a time, so that the recording does not depend on how
// fast the computer draws. A film is a list of camera keys, captions and moments in films/<place>.mjs.
// To record one, see "Make the video" in docs/beneath-maps-playbook.md.
import { depthRamp, both } from "/assets/js/beneath/data.mjs";

export const FPS = 30;

// A smooth line through the keys that never swings past one of them.
function curve(keys, name) {
  const pts = keys.filter(k => k[name] !== undefined).map(k => [k.t, k[name]]), n = pts.length;
  const slope = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]));
  const m = pts.map((_, i) => i === 0 || i === n - 1 || slope[i - 1] * slope[i] <= 0 ? 0 : 2 * slope[i - 1] * slope[i] / (slope[i - 1] + slope[i]));
  return t => {
    if (t <= pts[0][0]) return pts[0][1];
    if (t >= pts[n - 1][0]) return pts[n - 1][1];
    const i = pts.findIndex((p, k) => k < n - 1 && t < pts[k + 1][0]), h = pts[i + 1][0] - pts[i][0], u = (t - pts[i][0]) / h;
    return (1 + 2 * u) * (1 - u) ** 2 * pts[i][1] + u * (1 - u) ** 2 * h * m[i] + u * u * (3 - 2 * u) * pts[i + 1][1] + u * u * (u - 1) * h * m[i + 1];
  };
}
const fade = (t, from, to, edge = 0.5) => Math.max(0, Math.min(1, (t - from) / edge, (to - t) / edge));

export async function openFilm(place) {
  const { film } = await import("./films/" + place + ".mjs");
  const { beneath } = window, { map } = beneath, def = film(beneath), out = 1e4;
  // The clock of the page now only moves when a frame is asked for.
  let clock = performance.now(), queue = [];
  performance.now = () => clock;
  window.requestAnimationFrame = f => queue.push(f);
  const style = document.createElement("style");
  style.textContent = `
    body > header, body > footer, #story, #panel, #timeline, #compass, #scalebar, #grip, #pin, #tip { display: none !important; }
    #stage { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; }
    #stage::after { display: none !important; }
    #film { position: fixed; inset: 0; z-index: 99; color: #f4f7f5; font-family: Inter, sans-serif; pointer-events: none; }
    #film .shade { position: absolute; inset: auto 0 0; height: 34%; background: linear-gradient(transparent, #050a0ecc); }
    #film .say { position: absolute; left: 60px; bottom: 50px; max-width: 1300px; }
    #film .say b { display: block; font-size: 38px; font-weight: 700; line-height: 1.2; }
    #film .say.first b { font-size: 64px; }
    #film .say span { display: block; margin-top: 8px; font-size: 24px; line-height: 1.35; color: #d3ddd9; }
    #film .count { position: absolute; right: 60px; top: 44px; text-align: right; font-size: 24px; color: #d3ddd9; }
    #film .count b { display: block; font-size: 64px; line-height: 1.1; color: #f4f7f5; font-variant-numeric: tabular-nums; }
    #film .key { position: absolute; right: 60px; bottom: 50px; width: 400px; font-size: 20px; }
    #film .key i { display: block; height: 10px; margin: 9px 0 6px; border-radius: 5px; background: linear-gradient(90deg, #a53f1a, #cc5b22 5%, #ec8734 18%, #fbad58 37%, #ffd08c 62%, #fff1de 87%); }
    #film .key p { display: flex; justify-content: space-between; margin: 0; }
    #film .black { position: absolute; inset: 0; background: #050a0e; }
    #film .end { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; background: #050a0eb8; }
    #film .end b { font-size: 64px; } #film .end a { margin: 10px 0 34px; font-size: 28px; color: #ffc766; } #film .end p { margin: 4px 0; font-size: 23px; color: #d3ddd9; } #film .end small { margin-top: 14px; font-size: 20px; color: #a9b8b4; }
    #labels { mask-image: linear-gradient(#000 calc(100% - 210px), transparent calc(100% - 150px)); }
    #labels span { font-size: 17px !important; }
    #labels .sea, #labels .plate { font-size: 19px !important; }
    body.noplates #labels .plate { display: none; }
  `;
  const box = document.createElement("div");
  box.id = "film";
  box.innerHTML = '<div class="shade"></div><div class="say"><b></b><span></span></div><div class="count"><b></b><span></span></div><div class="key"><b>Earthquake depth, mi (km)</b><i></i><p><span>0</span><span>124 (200)</span><span>249 (400)</span><span>373 (600)</span></p></div><div class="end"><b></b><a></a><p>Data: USGS earthquake catalog, Slab2 and finite fault models · GMRT relief</p><p>Smithsonian Global Volcanism Program · Bird (2003) plate boundaries</p><small>Land and seafloor heights are exaggerated six times. Volcano symbols are not to scale.</small></div><div class="black"></div>';
  document.head.append(style);
  document.body.append(box);
  const [say, count, key, end, black] = ["say", "count", "key", "end", "black"].map(c => box.querySelector("." + c));
  // A shallower place than the first maps has its own key: the depths to name, in km, from 0 on.
  if (def.depths) {
    const last = def.depths.at(-1), at = d => Math.min(d / last * 100, 100).toFixed(1) + "%";
    key.children[1].style.background = "linear-gradient(90deg, " + depthRamp.map(([d, c]) => c + " " + at(d)).join(", ") + ")";
    key.children[2].replaceChildren(...def.depths.map(d => { const s = document.createElement("span"); s.textContent = d ? both(d).replace(" mi", "").replace(" km", "") : "0"; return s; }));
  }
  if (def.credit) end.children[3].textContent += " · " + def.credit;
  end.children[0].textContent = def.title;
  end.children[1].textContent = def.address;
  map.nav.setEnabled(false);
  let plates = 0;
  Object.defineProperty(map.plateOpacity, "value", { get: () => plates, set() {} });
  await new Promise(done => setTimeout(done, 600));

  const tracks = def.scenes.map(({ from, to, keys, cut }) => ({ from, to, cut, at: Object.fromEntries(["x", "y", "z", "turn", "tilt", "size", "lift", "land", "cut", "plates"].filter(name => keys.some(k => k[name] !== undefined)).map(name => [name, curve(keys, name)])) }));
  const waiting = [...def.moments].sort((a, b) => a.t - b.t);
  let frame = 0;
  function draw(t) {
    while (waiting.length && waiting[0].t <= t + 1e-6) waiting.shift().run();
    const scene = tracks.find(s => t < s.to) || tracks.at(-1), v = name => scene.at[name]?.(t);
    plates = v("plates") ?? 0;
    map.show("plates", plates > 0.002);
    document.body.classList.toggle("noplates", plates < 0.4);
    const cut = scene.cut && v("cut") < 0.999 ? { on: true, az: scene.cut.az, offset: scene.cut.offset + (def.out - scene.cut.offset) * v("cut") } : { on: false };
    if (!cut.on) map.state.cut.on = false;
    map.jump({ at: [v("x"), v("y"), v("z")], turn: v("turn"), tilt: v("tilt"), size: v("size"), wide: v("size") * 1.6 }, { lift: v("lift") ?? 0, land: v("land") ?? 1, scale: 1, cut });
    def.each?.(t);
    const line = def.captions.find(c => t >= c.from && t < c.to);
    say.style.opacity = line ? fade(t, line.from, line.to) : 0;
    if (line) { say.classList.toggle("first", Boolean(line.first)); say.children[0].textContent = line.title; say.children[1].textContent = line.text; }
    const number = def.counter(t);
    count.style.opacity = number ? number.show : 0;
    if (number) { count.children[0].textContent = number.big; count.children[1].textContent = number.small; }
    key.style.opacity = fade(t, ...def.key);
    end.style.opacity = fade(t, def.end, 1e4, 0.8);
    black.style.opacity = Math.max(1 - t / 0.5, 0, ...def.dips.map(d => 1 - Math.abs(t - d) / 0.35), (t - def.length + 0.5) / 0.5);
  }
  const step = () => {
    clock += 1000 / FPS;
    draw(frame / FPS);
    const run = queue;
    queue = [];
    for (const f of run) f(clock);
    return ++frame;
  };
  return { step, frames: Math.round(def.length * FPS), fade, skip(t) { while (frame / FPS < t) step(); } };
}
export { fade };
