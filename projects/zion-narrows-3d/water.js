// The river: clear and shallow over stones. It mirrors the walls and the strip of sky, and breaks into riffles where the lidar shows it falling faster.
import * as THREE from "three";
import { NOISE, LIGHT, BOUNCE, HAZE } from "./shaders.js";

const VERTEX = /* glsl */`
in vec4 aFlow; in float aAt;
out vec3 vP; out vec4 vFlow; out float vAt;
void main() { vP = position; vFlow = vec4(aFlow.xy * 2. - 1.004, aFlow.z, aFlow.w * 1.275); vAt = aAt; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

const FRAGMENT = /* glsl */`
precision highp float;
in vec3 vP; in vec4 vFlow; in float vAt; out vec4 outColor;
uniform sampler2D uMirrorMap, uHorizon, uRiverLight; uniform mat4 uMirrorM; uniform float uMirrorOn, uCount, uSkyLow; uniform vec3 uSkyHigh, uSkyEdge;
${NOISE}${LIGHT}${BOUNCE}${HAZE}
// Three sizes of wave: about 1.3 m, 0.5 m and 0.2 m. Each fades out where it gets too small to draw, and its slope is counted as roughness.
// Each returns height and slope.
vec3 layer(vec2 p, float size, float move, float t, float turn, vec2 dir) {
  // Two copies that drift with the current and take turns, so the pattern never stretches out of shape.
  float a = fract(t), b = fract(t + .5), s = 1. / size; vec3 o = mix(gnd((p - dir * a * move) * s + turn), gnd((p - dir * b * move) * s + turn + 31.7), abs(a * 2. - 1.)); return vec3(o.x, o.yz * s);
}
vec3 waves(vec2 p, vec2 dir, float quick, vec3 keep) {
  float t = uTime * mix(.16, .30, quick), run = mix(3., 5., quick);
  vec3 still = gnd(p * .85 + vec2(uTime * .22, 9.)); still.yz *= .85;   // waves that hold their place over stones
  vec3 o = (layer(p, .72, run, t, 0., dir) * .6 + still * .4) * mix(.022, .160, quick) * keep.x;
  if (keep.y > 0.) o += layer(p, .25, run * 1.15, t * 1.1, 7., dir) * mix(.011, .062, quick) * keep.y;
  if (keep.z > 0.) o += layer(p, .088, run * 1.3, t * 1.3, 19., dir) * mix(.0022, .0150, quick) * keep.z;
  return o;
}
void main() {
  if (distance(uScan.xyz, vP) < uScan.w) discard;
  vec2 dir = normalize(vFlow.xy + 1e-4), at = vec2(vP.x, -vP.z); float dist = distance(uEye, vP), depth = vFlow.w;
  vec3 V = (uEye - vP) / dist; float px = dist * .0010 / max(.10, V.y), side = dist * .0010, wide = sqrt(px * side);
  float fall = vFlow.z * vFlow.z * .08, quick = smoothstep(.003, .024, fall + (gn(at * .09) - .5) * .014) * smoothstep(.03, .22, depth);
  vec3 keep = smoothstep(vec3(.55, .19, .065), vec3(.15, .05, .017), vec3(wide)), slope = mix(vec3(.05, .07, .04), vec3(.26, .30, .19), quick);
  float rough = length(slope * (1. - keep));
  vec3 wave = waves(at, dir, quick, keep); float h = wave.x;
  vec3 n = normalize(vec3(-wave.y, 1., wave.z));
  float face = dot(n, V); if (face < .04) n = normalize(n + V * (.05 - face));
  vec3 R = reflect(-V, n); R.y = abs(R.y) + rough * .35; R = normalize(R);
  float F = .02 + .98 * pow(1. - clamp(dot(n, V) + rough * .28, 0., 1.), 5.);

  // What the river mirrors: sky above the skyline of this place, the walls below it.
  float u = (vAt * .5 + .5) / uCount, az = atan(R.x, -R.z) / 6.2831853, rise = asin(clamp(R.y, 0., 1.)) * 57.29578, line = textureLod(uHorizon, vec2(az, u), 0.).r * 127.5;
  float soft = 2.5 + rough * 75., sky = smoothstep(line - soft, line + soft, rise);
  vec4 l0 = texture(uRiverLight, vec2(.1, u)), l1 = texture(uRiverLight, vec2(.3, u)), l2 = texture(uRiverLight, vec2(.5, u)), l3 = texture(uRiverLight, vec2(.7, u)), l4 = texture(uRiverLight, vec2(.9, u));
  vec3 glow = uSunCol * tame(bounced(l0, l1, l2, l3)) + uSkyCol * uRockGlow * l4.y * l4.y;
  vec3 above = mix(uSkyEdge, uSkyHigh, pow(clamp(R.y, 0., 1.), .55)) * 1.25, wall = glow * vec3(.33, .23, .18) + uSkyCol * .02;
  if (uMirrorOn > .5) {
    float reach = clamp(12. / max(R.y, .10), 14., 90.); vec4 c = uMirrorM * vec4(vP + R * reach, 1.); vec2 mm = c.xy / c.w * .5 + .5, k = abs(mm - .5);
    if (c.w > 0. && max(k.x, k.y) < .5) { vec4 s = textureLod(uMirrorMap, mm, clamp(log2(1. + px * 14. + rough * 22.), 0., 5.)); wall = mix(wall, s.rgb / max(s.a, .02), min(1., s.a * 1.5) * smoothstep(.5, .42, max(k.x, k.y))); }
  }
  vec3 mirror = mix(wall, above, sky);
  float sun = sunlit(vP + vec3(0., .1, 0.), vec3(0., 1., 0.)), sharp = mix(300., 30., clamp(rough * 4., 0., 1.));
  mirror += uSunCol * sun * pow(max(0., dot(R, uSun)), sharp) * sharp * .05;

  // Under the surface: the bed shows through, greener where it is deeper. White water where it breaks.
  float path = depth / max(.35, sqrt(1. - (1. - V.y * V.y) / 1.77)), clear = exp(-path * .95);
  vec3 down = uSunCol * max(0., uSun.y) * sun + uSkyCol * l4.x * l4.x + glow * .8;
  vec3 inside = down * vec3(.050, .072, .056);
  // White water: broken flecks up close, and an even brightening where they are too small to draw.
  float froth = gn(at * 9. - dir * uTime * 2.4) * .6 + gn(at * 23. - dir * uTime * 3.) * .4, crest = h / max(.004, mix(.035, .237, quick));
  float foam = smoothstep(.45, .95, quick) * mix(.09, smoothstep(.60, .84, crest + (froth - .5) * .5) * smoothstep(.35, .62, froth) * .7, keep.z);
  float edge = smoothstep(.0, .035, depth);
  vec3 c = mirror * F + inside * (1. - clear) * (1. - F); float cover = 1. - clear * (1. - F);
  c = mix(c, down * .55, foam); cover = mix(cover, 1., foam);
  c *= edge; cover *= edge;
  float fog = exp(-dist * uHaze.w); c = c * fog + uHaze.rgb * (1. - fog) * cover;
  outColor = vec4(c, cover);
}`;

export function waterMesh(reader, info, river, uniforms) {
  const { v, t } = info, p = reader.u16(v, 4), flow = reader.u8(v, 4), corners = reader.corners(t);
  const pos = new Float32Array(v * 3), at = new Float32Array(v);
  for (let i = 0; i < v; i++) { pos[3 * i] = p[4 * i] / 20; pos[3 * i + 1] = p[4 * i + 2] / 500; pos[3 * i + 2] = -p[4 * i + 1] / 20; at[i] = p[4 * i + 3]; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aFlow", new THREE.BufferAttribute(flow, 4, true));
  g.setAttribute("aAt", new THREE.BufferAttribute(at, 1));
  g.setIndex(new THREE.BufferAttribute(corners, 1));
  const horizon = new THREE.DataTexture(river.horizon, 180, river.count, THREE.RedFormat);
  horizon.wrapS = THREE.RepeatWrapping;
  horizon.minFilter = horizon.magFilter = THREE.LinearFilter;
  horizon.unpackAlignment = 1;
  horizon.needsUpdate = true;
  uniforms.uHorizon = { value: horizon };
  uniforms.uCount = { value: river.count };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
