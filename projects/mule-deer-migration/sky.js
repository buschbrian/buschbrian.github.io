// The evening sky, drawn in code: air, clouds, distant mesas and sun. Haze on the land takes its color from the same air,
// so far ground and sky meet without a line. Clouds and mesas are decoration. They were not surveyed.
import * as THREE from "three";
import { SUN } from "./land.js";

const v3 = (v) => `vec3(${v.toArray().map((n) => n.toFixed(5))})`,
  AIR = `
  // linear color of clear air in direction d. Below the horizon it settles into the haze over the map
  vec3 airAt(vec3 d) {
    const vec3 S = ${v3(SUN)};
    float y = max(d.y, 0.), side = dot(d.xz, normalize(S.xz)) / max(length(d.xz), 1e-4) * .5 + .5, mu = max(dot(d, S), 0.);
    side *= side * (3. - 2. * side);
    vec3 low = mix(vec3(.300, .325, .398), vec3(.86, .62, .36), side), pale = mix(vec3(.325, .420, .545), vec3(.62, .62, .60), side);
    vec3 c = mix(vec3(.052, .118, .262), pale, exp(-y * 3.4));
    c = mix(c, low, exp(-y * 15.));
    // the pink band opposite the sun, over the blue-gray one
    float b = (y - .135) / .085;
    c = mix(c, vec3(.620, .440, .392), exp(-b * b) * .6 * (1. - side));
    c += vec3(1., .72, .42) * (pow(mu, 6.) * .10 + pow(mu, 48.) * .22);
    return mix(c, vec3(.232, .180, .262), smoothstep(.04, .5, -d.y));
  }`,
  K = THREE.ShaderChunk;

// every material with fog now fades into the air behind it
K.fog_pars_vertex = "#ifdef USE_FOG\nvarying float vFogDepth;varying vec3 vFogWay;\n#endif";
K.fog_vertex = "#ifdef USE_FOG\nvFogDepth=-mvPosition.z;vFogWay=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;\n#endif";
K.fog_pars_fragment =
  "#ifdef USE_FOG\nuniform vec3 fogColor;uniform float fogDensity;varying float vFogDepth;varying vec3 vFogWay;" +
  AIR +
  "\nvec3 fogAir(){return linearToOutputTexel(vec4(airAt(normalize(vFogWay)),1.)).rgb;}\n#endif";
K.fog_fragment =
  "#ifdef USE_FOG\n{float fogged=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);if(fogged>.004)gl_FragColor.rgb=mix(gl_FragColor.rgb,fogAir(),fogged);}\n#endif";

const VERT =
  "varying vec3 way;void main(){way=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}";
const DITHER =
  "gl_FragColor.rgb+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))+fract(52.9829189*fract(dot(gl_FragCoord.yx+17.,vec2(.06711056,.00583715))))-1.)/255.;";

export function makeSky() {
  const now = { value: 0 }, // seconds of play
    mesas = { value: 0 }, // 0 over the map, 1 on the ground
    paint = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { now, mesas },
        vertexShader: VERT,
        fragmentShader: `
        uniform float now, mesas; varying vec3 way;
        ${AIR}
        float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
        float fb(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.; a *= .5; } return s; }
        // noise round the horizon in n steps, without a seam
        float ring(float a, float n, float k) { float x = a * n, i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(h1(vec2(i, k)), h1(vec2(mod(i + 1., n), k)), f); }
        void main() {
          vec3 d = normalize(way), c = airAt(d);
          const vec3 S = ${v3(SUN)};
          vec2 to = normalize(S.xz);
          float side = dot(d.xz, to) / max(length(d.xz), 1e-4) * .5 + .5, mu = max(dot(d, S), 0.);
          vec3 lit = mix(vec3(.72, .60, .58), vec3(1., .88, .70), side);
          if (d.y > .012) {
            // high ice cloud, combed out along the wind
            vec2 q = d.xz / (d.y + .16), w = mat2(.84, .54, -.54, .84) * q + vec2(now * .0016, 0.);
            w += .5 * vec2(n2(w * .8 + 3.) + .4 * n2(w * 1.9), n2(w * .8 + 11.) + .4 * n2(w * 1.9 + 5.));
            float broad = fb(w * vec2(.42, .75) + 20.);
            if (broad > .4) {
              float comb = fb(w * vec2(.9, 5.2)), fine = n2(w * vec2(2.4, 17.) + 40.) * .6 + n2(w * vec2(5., 37.)) * .34;
              c = mix(c, lit * 1.02, smoothstep(.40, .74, broad) * smoothstep(.22, .78, comb * .72 + fine * .34) * .72 * smoothstep(.02, .22, d.y));
            }
            // a few low clouds: flat and gray below, lit on the side toward the sun
            vec2 p = d.xz / (d.y + .075) * .62 + vec2(now * .0011, 5.);
            float f = d.y < .42 ? fb(p) : 0., body = smoothstep(.60, .72, f) * smoothstep(.02, .06, d.y) * (1. - smoothstep(.22, .42, d.y));
            if (body > 0.) c = mix(c, mix(mix(vec3(.30, .31, .39), c, .35), lit, smoothstep(-.03, .13, f - fb(p + to * .22))), body * .8);
            c += vec3(1., .86, .66) * (smoothstep(.99985, .99996, mu) * 6. + pow(mu, 900.) * .5) * (1. - .8 * body);
          }
          // three rows of mesas and benches, each paler than the one before it
          if (mesas > 0. && d.y < .05 && d.y > -.02) {
            float a = atan(d.z, d.x) / 6.2831853 + .5, w = max(fwidth(d.y), 1e-5);
            for (int i = 0; i < 3; i++) {
              float k = float(i), n = 22. + 13. * k, r = ring(a, n, k + 3.), top = smoothstep(.44, .56, r) * .55 + smoothstep(.62, .68, r) * .45;
              float h = mesas * ((.0175 - .0045 * k) * top + .0030 * ring(a, n * 5., k + 9.) * (1. - top) + .0006 * ring(a, n * 31., k + 5.) + .0045 - .0014 * k);
              float up = clamp(d.y / h, 0., 1.);
              vec3 rock = mix(vec3(.34, .235, .225), vec3(.46, .30, .25), smoothstep(.45, .8, up)) * (.86 + .28 * ring(a, n * 17., k + 21.));
              c = mix(c, mix(rock, airAt(vec3(d.x, 0., d.z)), .82 - .15 * k - .1 * up), 1. - smoothstep(-w, w, d.y - h));
            }
          }
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
          ${DITHER}
        }`,
      }),
    mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 24), paint);
  mesh.renderOrder = 1; // after the land, so only open sky is painted
  return {
    mesh,
    now,
    mesas,
    // the haze under the map's edges, out to the horizon
    floor: () =>
      new THREE.ShaderMaterial({
        vertexShader:
          "varying vec3 way;void main(){vec4 p=modelViewMatrix*vec4(position,1.);way=(vec4(p.xyz,0.)*viewMatrix).xyz;gl_Position=projectionMatrix*p;}",
        fragmentShader: `varying vec3 way;${AIR}void main(){gl_FragColor=vec4(airAt(normalize(way)),1.);\n#include <colorspace_fragment>\n${DITHER}}`,
      }),
  };
}

// light from every side for the close scene, taken from the same air above bare ground
export function skyLight(renderer) {
  const S = new THREE.Scene(),
    m = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), null);
  m.material = AIR_ONLY();
  S.add(m);
  const p = new THREE.PMREMGenerator(renderer),
    t = p.fromScene(S, 0.03).texture;
  p.dispose();
  m.geometry.dispose();
  m.material.dispose();
  return t;
}
const AIR_ONLY = () =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: VERT,
    fragmentShader: `varying vec3 way;${AIR}void main(){vec3 d=normalize(way);gl_FragColor=vec4(mix(airAt(d),vec3(.30,.19,.13),smoothstep(0.,-.12,d.y)),1.);}`,
  });

// keep the shadow camera on the ground in view. It moves in whole texels, so still edges stay still
const X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  C = new THREE.Vector3(),
  L = new THREE.Matrix4().lookAt(SUN, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
L.extractBasis(X, Y, new THREE.Vector3());
export function aimSun(sun, deer, eye, d) {
  const cam = sun.shadow.camera,
    half = Math.min(48, 17 * Math.max(1, d / 13)),
    cell = (2 * half) / sun.shadow.mapSize.x;
  // ahead of the camera, past the deer it looks at
  C.set(deer.x - eye.x, 0, deer.z - eye.z);
  C.multiplyScalar((half * 0.5) / Math.max(C.length(), 1e-3)).add(deer);
  C.addScaledVector(X, Math.round(C.dot(X) / cell) * cell - C.dot(X)).addScaledVector(Y, Math.round(C.dot(Y) / cell) * cell - C.dot(Y));
  if (cam.right !== half) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half });
    cam.updateProjectionMatrix();
  }
  sun.target.position.copy(C);
  sun.position.copy(C).addScaledVector(SUN, 75);
}
