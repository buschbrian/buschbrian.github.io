// The whole trail in one view. The data comes from trail-data.js, and each part of the scene has its own file.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { loadTrail } from "./trail-data.js";
import { makeTrailGround } from "./trail-ground.js";
import { makeTrailMouth } from "./trail-mouth.js";
import { makeTrailWater } from "./trail-water.js";
import { makeTrailWalk } from "./trail-walk.js";

// K is what the views share: renderer R, address Q, uniforms U, the rock and ground scans, the plant sheet, the weather, meta and wind
export async function makeTrail(K) {
  const { R } = K,
    T = await loadTrail(),
    S = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(62, 1, 0.2, 6000),
    ctl = new OrbitControls(cam, R.domElement),
    sun = new THREE.DirectionalLight(0xfff1dc, 3),
    hemi = new THREE.HemisphereLight(0xdfe6f2, 0xa98a74, 2);
  ctl.enabled = false;
  S.fog = new THREE.FogExp2(0xb8bcc4, 0.0002);
  S.background = S.fog.color;
  S.add(sun, sun.target, hemi);
  const C = { ...K, S, T, cam, ctl, sun, hemi },
    parts = await Promise.all([makeTrailGround(C), makeTrailMouth(C), makeTrailWater(C)]),
    walk = makeTrailWalk({ ...C, ground: parts[0], mouth: parts[1], water: parts[2] });
  parts.push(walk);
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
      cam.updateProjectionMatrix();
    },
    // m is minutes after midnight, e the light at that time: direct, hemi, hemiC, sunD, skyC, fogC, fogD, from
    set(m, e) {
      T.set(m);
      sun.intensity = e.direct;
      hemi.intensity = api.sky = e.hemi;
      hemi.color.copy(e.hemiC);
      sun.target.position.copy(ctl.target);
      sun.position.copy(ctl.target).addScaledVector(e.sunD, 600);
      S.fog.color.copy(e.fogC);
      S.fog.density = e.fogD;
      for (const p of parts) p.set(m, e);
    },
    draw(d) {
      for (const p of parts) p.step(d, cam);
      ctl.update();
      R.render(S, cam);
    },
  };
  return api;
}
