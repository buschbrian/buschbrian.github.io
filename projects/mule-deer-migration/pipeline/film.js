// Sets each frame of the film. Load it on the scene page opened with ?still&test, then call FILM.at(segment, frame).
const D = __deer, FPS = 30, dt = 1 / FPS, $ = (s) => document.querySelector(s), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ease = (u) => u * u * (3 - 2 * u);
const css = document.createElement("style"); css.textContent = `
#top,#bar,#shade{visibility:hidden!important} .lab{font-size:24px!important} .lab.big{font-size:26px!important} .mute #labels{opacity:0!important}
#film{position:fixed;inset:0;z-index:200;pointer-events:none;font-family:Bahn,sans-serif;color:#fbf5ea}
#film .g{position:absolute;inset:auto 0 0;height:430px;background:linear-gradient(transparent,rgba(20,14,30,.78))}
#cap{position:absolute;left:84px;bottom:78px;max-width:1640px;font-size:66px;line-height:1.14;font-weight:650;letter-spacing:-.012em;text-shadow:0 2px 4px rgba(20,14,30,.55),0 4px 30px rgba(20,14,30,.6)}
#cap small{display:block;margin-top:14px;font-size:38px;line-height:1.3;font-weight:500;letter-spacing:0;opacity:.94}
#cap.side{max-width:450px;font-size:62px;bottom:auto;top:84px}
#dt{position:absolute;left:84px;top:64px;font-size:84px;line-height:1;font-weight:700;color:#ffb05c;text-shadow:0 3px 24px rgba(20,14,30,.6)} #dt.sp{color:#a6e3a1} #dt small{display:block;margin-top:12px;font-size:36px;font-weight:500;color:#fbf5ea}
#pic{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
#end{position:absolute;left:84px;top:150px;width:940px} #end h1{font-size:116px;line-height:1;letter-spacing:-.025em;margin:0 0 28px;font-weight:720} #end p{font-size:43px;line-height:1.32;margin:0 0 30px;font-weight:500} #end b{display:block;color:#ffcf9e;font-size:37px;font-weight:650;white-space:nowrap;margin-bottom:210px} #end i{font-style:normal;display:block;font-size:26px;line-height:1.45;opacity:.9;width:880px}
#vh{position:fixed;inset:0;z-index:150;visibility:hidden;background:#84748a} #vh canvas{width:100%;height:100%}`; document.head.append(css);
const F = document.createElement("div"); F.id = "film"; F.innerHTML = '<img id="pic" hidden><div class="g"></div><div id="dt"></div><div id="cap"></div><div id="end" hidden></div>'; document.body.append(F);
const vh = document.createElement("div"); vh.id = "vh"; document.body.append(vh);
const { viewer } = await import("/projects/mule-deer-migration/viewer.js"); const V = await viewer(vh);
document.body.inert = true; for (const e of ["pointerdown", "pointermove", "wheel", "keydown", "click"]) addEventListener(e, (x) => { x.stopImmediatePropagation(); x.preventDefault(); }, { capture: true, passive: false });
D.freeze();
// captions: [from, to, html, class]
const cap = (list, t) => { let o = 0, c = null; for (const q of list) if (t >= q[0] && t < q[1]) { c = q; o = Math.min(q[0] <= 0 ? 1 : clamp((t - q[0]) / .3), clamp((q[1] - t) / .25)); } const el = $("#cap"); if (c && el.dataset.h !== c[2]) { el.innerHTML = c[2]; el.dataset.h = c[2]; } el.className = c?.[3] || ""; el.style.opacity = c ? ease(o) : 0; $("#film .g").style.opacity = c && c[3] === "side" ? 0 : c ? 1 : .5; };
const date = (o) => { const e = $("#dt"); e.style.opacity = o; e.className = document.body.classList.contains("spring") ? "sp" : ""; const s = document.createElement("small"); s.textContent = $("#n").textContent; e.replaceChildren($("#day").textContent, s); };
const mode = (m) => { vh.style.visibility = m === "view" || m === "end" ? "visible" : "hidden"; $("#pic").hidden = m !== "pic"; $("#end").hidden = m !== "end"; date(0); };
const S = {};
S.old = { n: 354, init() { mode("map"); D.go("old", true); Object.assign(D.om, { u: 0, dir: 1, wait: 0 }); D.setPlay(true); }, at(i) { const t = i * dt; if (t < 3.1) { D.om.u = 0; D.step(.00001); } else D.step(dt);
  cap([[0, 3.3, "My 2024 deer map had no deer in it.", "side"], [5.2, 7.7, "So I went back and dropped into one corner."], [7.9, 11.7, "Each corridor comes apart into single trips."]], t); return [D.om.u]; } };
S.herd = { n: 190, init() { mode("map"); D.go("herd", true); }, at(i) { const t = i * dt; D.setPlay(true); D.day(6 + t * 8.4); D.step(dt); date(Math.min(clamp(t / .5), clamp((5.98 - t) / .25))); cap([[.4, 5.98, "280 trips by 79 deer with GPS collars"]], t); return [$("#day").textContent]; } };
S.first = { n: 102, init() { mode("pic"); }, async at(i) { const p = $("#pic"); p.src = "/_film/rf/r" + String(i + 1).padStart(3, "0") + ".jpg"; await p.decode(); cap([[.3, 3.06, "My first 3D deer were as big as hills."]], i * dt); return [i]; } };
// the build: hold on each stage, then sweep to the next
const lift = (s) => { vh.firstChild.style.transform = s; };
S.build = { n: 348, init() { mode("view"); V.size(); lift("translateY(-9.5%) scale(.96)"); }, at(i) { const t = i * dt, k = [1.9, 4.1, 6.3, 8.5].reduce((s, a) => s + clamp((t - a) / 1.15), 0); V.draw(k, .1 + t * .95, 1.62 - t * .052);
  cap([[.33, 2.1, "So I built one in code, from the bones up."], [2.3, 4.3, "74 body parts"], [4.5, 6.5, "One skin over all of them"], [6.7, 8.7, "A coat from my own photo of a mule deer"], [8.9, 11.8, "And fur"]], t); return [k]; } };
// one deer, one trip: long moves run fast, walks run at true speed
let v = 1, T = 0, marks = {};
S.walk = { n: 1080, init() { mode("map"); D.go("herd", true); D.day(25); for (let k = 0; k < 3; k++) D.step(dt); D.go("deer"); D.setPlay(true); v = 1.2; T = 0; marks = {}; }, at(i) { const s = D.sq, slow = s.ph === "walk" || (s.ph === "down" && s.c > .93) || (s.ph === "up" && s.c > .95), want = slow ? 1 : 2.35; v += (want - v) * .11;
  D.step(dt * v); if (s.ph === "walk") s.w = Math.min(14.99, s.w + dt * (s.i === 2 ? 2.0 : 2.8)); T += dt; const key = s.i + s.ph; if (marks[key] === undefined) marks[key] = T;
  const L = [["High plateau", "7,960 feet"], ["Junipers below the cliffs", "6,590 feet"], ["US 89", "5,480 feet. A tall fence steers deer to crossings under the road."]][s.i];
  document.body.classList.toggle("mute", s.c > .3 || s.ph !== "down");
  if (s.i === 0 && s.ph === "down" && s.c < .8) cap([[.2, 2.6, "Then I put it on one of the 280 trips."]], T); else if (s.c > .8 && s.ph !== "on") { cap([[-9, 999, L[0] + "<small>" + L[1] + "</small>"]], T); $("#cap").style.opacity = s.ph === "up" ? clamp((s.c - .86) * 9) : clamp((s.c - .8) * 8); } else cap([], T);
  return [s.i, s.ph, +s.c.toFixed(3), +s.w.toFixed(2), +v.toFixed(2)]; } };
S.gap = { n: 210, init() { mode("map"); document.body.classList.remove("mute"); D.go("gap", true); D.day(66); D.setPlay(true); for (let k = 0; k < 3; k++) D.step(dt); }, at(i) { const t = i * dt; D.day(66 + t * 7.2); D.step(dt); date(clamp((6.64 - t) / .25)); cap([[.3, 6.64, "41 of 167 trips met US 89 west of the fence.<small>East of Kanab, 2018 to 2020. Columns count crossings in each mile. As of April 2026, more fence was planned here.</small>"]], t); return [$("#day").textContent]; } };
S.end = { n: 150, init() { mode("end"); V.size(); $("#end").innerHTML = "<h1>South for<br>the winter</h1><p>The map is interactive.<br>Walk with the deer in your browser.</p><b>buschbrian.github.io/projects/mule-deer-migration</b><i>Migration data: USGS, Utah DWR, Arizona Game and Fish. Roads: UDOT. Aerial photos and elevation: USGS and USDA. Dates along each trip are estimates. Plants, fence posts and the walk are drawn in.</i>"; lift("translate(23.5%, 6%) scale(.8)"); }, at(i) { const t = i * dt; cap([], 0); $("#film .g").style.opacity = 0; V.draw(4, .3 + t * .95, 1.42 - t * .03); return [i]; } };
let cur = "";
globalThis.FILM = { S, async at(name, i) { if (cur !== name || !i) { cur = name; S[name].init?.(); } const r = await S[name].at(i); return JSON.stringify(r); } };
export {};
