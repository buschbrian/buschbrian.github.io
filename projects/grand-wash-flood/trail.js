// The whole trail in one view. The data comes from trail-data.js, and each part of the scene has its own file.
import * as THREE from "three";
import { loadTrail } from "./trail-data.js";
import { makeTrailGround } from "./trail-ground.js";
import { makeTrailMouth } from "./trail-mouth.js";
import { makeTrailWater } from "./trail-water.js";
import { makeTrailWalk } from "./trail-walk.js";
import { makeTrailMap } from "./trail-map.js";

// K is what the views share: renderer R, address Q, uniforms U, the rock and ground scans, the plant sheet, the weather, meta and wind
export async function makeTrail(K) {
  const { R } = K,
    T = await loadTrail(),
    S = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(62, 1, 0.2, 6000),
    sun = new THREE.DirectionalLight(0xfff1dc, 3),
    hemi = new THREE.HemisphereLight(0xdfe6f2, 0xa98a74, 2);
  S.fog = new THREE.FogExp2(0xb8bcc4, 0.0002);
  S.background = S.fog.color;
  S.add(sun, sun.target, hemi);
  // a short dip to black hides a jump
  const veil = document.getElementById("fade");
  function fade(move) {
    if (K.Q.has("shot")) return move();
    veil.classList.add("on");
    setTimeout(() => {
      move();
      veil.classList.remove("on");
    }, 180);
  }
  const sunD = new THREE.Vector3(0, 1, 0);
  const C = { ...K, S, T, cam, sun, hemi },
    parts = await Promise.all([makeTrailGround(C), makeTrailMouth(C), makeTrailWater(C)]),
    walk = makeTrailWalk({ T, cam, canvas: R.domElement, spots: parts[1].spots, setTime: K.setTime, getTime: K.getTime, fade }),
    map = makeTrailMap({ T, walk, getTime: K.getTime }),
    ctl = {
      target: walk.focus,
      get enabled() {
        return walk.enabled;
      },
      set enabled(v) {
        walk.enabled = v;
        document.getElementById("trail").hidden = document.getElementById("trailtext").hidden = !v;
        if (v) map.now();
      },
    };
  walk.onchange = () => map.now();
  parts.push(walk);
  // the address follows you once you stop, so a place and a look direction can be linked
  let still = 0,
    stale = false;
  const address = () => {
    const u = new URL(location.href);
    if (u.searchParams.get("view") !== "trail") return; // another view is on its way
    for (const k of ["s", "x", "y", "yaw", "pitch", "up"]) u.searchParams.delete(k);
    u.searchParams.set("t", Math.round(K.getTime()));
    for (const [k, v] of Object.entries(walk.link())) u.searchParams.set(k, v);
    history.replaceState(null, "", u);
  };
  const api = {
    S,
    T,
    cam,
    ctl,
    sun,
    hemi,
    walk,
    size(w, h) {
      cam.aspect = w / h;
      // a tall screen needs a wider view up and down to show the walls
      cam.fov = w < h ? 72 : 62;
      cam.updateProjectionMatrix();
    },
    // m is minutes after midnight, e the light at that time: direct, hemi, hemiC, sunD, skyC, fogC, fogD, from
    set(m, e) {
      T.set(m);
      sun.intensity = e.direct;
      hemi.intensity = api.sky = e.hemi;
      hemi.color.copy(e.hemiC);
      sunD.copy(e.sunD);
      S.fog.color.copy(e.fogC);
      S.fog.density = e.fogD;
      for (const p of parts) p.set(m, e);
    },
    draw(d) {
      // the walk moves the camera first, so the other parts see where it is now
      walk.step(d);
      for (const p of parts) if (p !== walk) p.step(d, cam);
      sun.target.position.copy(walk.focus);
      sun.position.copy(walk.focus).addScaledVector(sunD, 600);
      sun.target.updateMatrixWorld();
      map.update(d);
      if (walk.moved()) ((still = 0), (stale = true));
      else if (stale && (still += d) > 0.8 && !K.Q.has("shot") && !walk.following()) ((stale = false), address());
      R.render(S, cam);
    },
  };
  return api;
}
