// Shaders for the Canyon Overlook scene. The height grids, the sky and the final picture are shared with the Moab scene.
// Grids: 0 far, 1 region, 2 the canyon at 4 m, 3 the trail and the ground below it at 1 m.
import { HEIGHT, SKY, finalFragment as LAST } from "../moab-exposure/shaders.js";

export const RAYS = 4096, STEPS = 960;
const NEAR_STEPS = 250; // 2 m apart out to 500 m, then each step a little longer, out to 8 km
const GROW = (Math.log(16) / (STEPS - 1 - NEAR_STEPS + 1)).toFixed(8);

// The sight test. For each direction around the eye, a texture holds the steepest slope met so far at each distance.
const POLAR = `
const float RAYS = ${RAYS}., STEPS = ${STEPS}., NEAR = ${NEAR_STEPS}.;
float reach(float j) { return j < NEAR ? 2. * (j + 1.) : 500. * exp((j - NEAR + 1.) * ${GROW}); }
float stepAt(float d) { return d < 500. ? d * .5 - 1. : NEAR - 1. + log(d / 500.) / ${GROW}; }
const float BEND = 14882400.; // the curve of the Earth, less the bending of light in air
`;
export const sweepFragment = HEIGHT + POLAR + `
uniform vec3 uFrom;
void main() {
  float a = (floor(gl_FragCoord.x) + .5) / RAYS * 6.28318530718, d = reach(floor(gl_FragCoord.y));
  vec2 p = uFrom.xz + vec2(cos(a), sin(a)) * d;
  gl_FragColor = vec4((ground(p, 1.) - d * d / BEND - uFrom.y) / d, 0., 0., 1.);
}`;
// Each run looks four times as far back along the ray as the one before it.
export const highestFragment = `
uniform highp sampler2D uMap; uniform int uBack;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy); float m = texelFetch(uMap, t, 0).r;
  for (int i = 1; i < 4; i++) if (t.y >= i * uBack) m = max(m, texelFetch(uMap, t - ivec2(0, i * uBack), 0).r);
  gl_FragColor = vec4(m, 0., 0., 1.);
}`;

// One texture for each grid: slope east, slope south, share of open sky, and how much of the Sun it gets. The light does not move.
export const surfaceFragment = `
uniform highp sampler2D uH; uniform sampler2D uSky, uSunlit; uniform vec2 uCells; uniform float uStep, uHasSky;
varying vec2 vUv;
float h(vec2 o) { return texelFetch(uH, ivec2(clamp(floor(vUv * uCells) + o, vec2(0.), uCells - 1.)), 0).r; }
void main() {
  vec2 g = vec2(h(vec2(1., 0.)) - h(vec2(-1., 0.)), h(vec2(0., 1.)) - h(vec2(0., -1.))) / (2. * uStep);
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  gl_FragColor = vec4(n.x, n.z, uHasSky > .5 ? texture2D(uSky, vec2(vUv.x, 1. - vUv.y)).r : 1., uHasSky > .5 ? texture2D(uSunlit, vUv).r : 1.);
}`;

const SIGHT = POLAR + `
uniform highp sampler2D uHigh; uniform vec4 uEye; // the eye, and 1 when there is one
uniform sampler2D uFirst; uniform vec4 uFirstBox; uniform vec2 uFirstCells; uniform float uNow, uRim, uKeep;
float inSight(vec3 w) {
  vec2 v = w.xz - uEye.xz; float d = length(v);
  if (uEye.w < .5 || d > 8000.) return 0.;
  if (d < 6.) return 1.;
  float a = atan(v.y, v.x); if (a < 0.) a += 6.28318530718;
  float i = a / 6.28318530718 * RAYS - .5, j = max(stepAt(d) - 1.6, 0.);
  int i0 = int(floor(i) + RAYS) % int(RAYS), i1 = (i0 + 1) % int(RAYS), j0 = int(j);
  float f = i - floor(i), g = j - float(j0);
  float h = mix(mix(texelFetch(uHigh, ivec2(i0, j0), 0).r, texelFetch(uHigh, ivec2(i1, j0), 0).r, f),
    mix(texelFetch(uHigh, ivec2(i0, min(j0 + 1, int(STEPS) - 1)), 0).r, texelFetch(uHigh, ivec2(i1, min(j0 + 1, int(STEPS) - 1)), 0).r, f), g);
  float soft = .0008 + .35 / d;
  return smoothstep(-soft, soft, (w.y - d * d / BEND - uEye.y) / d - h);
}
// How much of the ground here came into view by now on the walk, and how much of it only in the last 15 m.
vec2 before(vec2 p) {
  vec2 q = (p - uFirstBox.xy) / uFirstBox.z - .5, f = fract(q), s = vec2(0.); ivec2 i = ivec2(floor(q));
  if (q.x < 0. || q.y < 0. || q.x > uFirstCells.x - 2. || q.y > uFirstCells.y - 2.) return s;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    float n = floor(texelFetch(uFirst, i + o, 0).r * 255. + .5), w = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y);
    if (n < 254.5) s += w * vec2(n <= uNow ? 1. : 0., n >= uRim ? 1. : 0.);
  }
  return s;
}
const vec3 GOLD = vec3(.93, .355, .012), PALE = vec3(.60, .44, .23), RED = vec3(.74, .022, .085);
vec3 painted(vec3 c, vec3 w, float lit, float strength) {
  float now = inSight(w); vec2 b = before(w.xz);
  float seen = smoothstep(.4, .6, b.x) * uKeep, rim = smoothstep(.4, .6, b.y) * step(uRim, uNow);
  vec3 hidden = mix(c, vec3(dot(c, vec3(.3, .59, .11))) * vec3(.66, .80, 1.12), .62) * .50;
  float tone = .16 + .95 * lit;
  vec3 o = mix(hidden, mix(c, mix(PALE, RED, rim) * tone, .60), seen);
  o = mix(o, mix(c * 1.05, mix(GOLD, RED, rim) * tone * 1.12, .80), now);
  return mix(c, o, strength);
}
`;

const RELIEF = `
uniform sampler2D uNoise;
vec2 wander(vec2 p) { return (textureLod(uNoise, p / 9.7, 4.6).rg - .5) * 1.2; }
float relief(vec2 p) {
  float slab = textureLod(uNoise, p / 13., 1.5).r;
  return (smoothstep(.42, .52, slab) + smoothstep(.56, .66, slab)) * .10 + (textureLod(uNoise, p / 3.1, 4.).g - .5) * .16 + (textureLod(uNoise, p / 1.1, 4.).r - .5) * .03;
}
`;
const PATH = `
uniform sampler2D uPath; uniform vec4 uPathBox;
float fromPath(vec2 p) { vec2 v = (p - uPathBox.xy) / uPathBox.zw; return v.x < 0. || v.y < 0. || v.x > 1. || v.y > 1. ? 4. : 4. * (1. - textureLod(uPath, v, 0.).r); }
`;

export const landVertex = HEIGHT + RELIEF + PATH + `
attribute vec4 aNode; // x and z of the corner, width, and the distance where this size of square ends
uniform float uBase;
varying vec3 vWorld; varying vec2 vAt;
void main() {
  vec2 p = aNode.xy + position.xy / 64. * aNode.z;
  float away = length(vec3(p.x - cameraPosition.x, cameraPosition.y - uBase, p.y - cameraPosition.z));
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  p -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  float fine = smoothstep(160., 40., away) * smoothstep(.4, 2.4, fromPath(p));
  vAt = p + (fine > 0. ? wander(p) * fine : vec2(0.));
  vWorld = vec3(p.x, ground(vAt, aNode.z / 64. * exp2(melt)) + (fine > 0. ? relief(p) * fine : 0.), p.y);
  vec3 q = vWorld;
  vec2 far = p - cameraPosition.xz;
  q.y -= dot(far, far) / 14882400.;
  gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.);
}`;

export const landFragment = HEIGHT.split("float cells")[0] + SKY + RELIEF + PATH + SIGHT + `
uniform sampler2D uS0, uS1, uS2, uS3, uG1, uG2, uG3;
uniform float uAir, uPaint, uLight;
uniform vec3 uAmbient;
varying vec3 vWorld; varying vec2 vAt;
vec2 at(int i, vec2 p) { return (p - uL[i].xy) / (uN[i] * uL[i].z); }
vec2 photo(vec2 v) { return vec2(v.x, 1. - v.y); }
vec4 noise(vec2 p) { return texture2D(uNoise, p); }
vec3 linear(vec3 c) { return c * c * (c * .305 + .682) + c * .0125; }
float bright(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
// Stones: how far inside the nearest one, a number for it, and the way its side faces.
vec4 stones(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec4 o = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), h = i + g; vec3 q = fract(vec3(h.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); q = fract((q.xxy + q.yzz) * q.zyx);
    float size = .07 + .30 * q.z * q.z * q.z; vec2 d = (g + .2 + .6 * q.xy - f) * mat2(1., .4 * q.x, -.4 * q.y, 1.);
    float k = 1. - length(d) / size;
    if (k > o.x) o = vec4(k, q.x, -d / size);
  }
  return o;
}
void main() {
  vec2 p = vAt, w0 = vWorld.xz;
  float dist = distance(cameraPosition, vWorld);
  float w1 = inside(1, p), w2 = inside(2, p), w3 = inside(3, p);
  vec4 s = texture2D(uS0, at(0, p)); vec3 g = vec3(.40, .33, .26);
  vec2 q = at(1, p); s = mix(s, texture2D(uS1, q), w1); g = mix(g, texture2D(uG1, photo(q)).rgb, w1);
  q = at(2, p); s = mix(s, texture2D(uS2, q), w2); g = mix(g, texture2D(uG2, photo(q)).rgb, w2);
  vec3 broad = linear(mix(g, textureLod(uG2, photo(q), 4.).rgb, w2)); // the color of the 60 m around it
  q = at(3, p); vec4 s3 = texture2D(uS3, q), s3b = textureLod(uS3, q, 2.);
  float wall = smoothstep(.55, .85, length(s3b.xy)) * w3;
  s3.xyz = mix(s3.xyz, s3b.xyz, wall * .55); s3.w = mix(s3.w, textureLod(uS3, at(3, p + s3b.xy * 2.2), 1.).a, wall); s = mix(s, s3, w3);
  g = mix(g, texture2D(uG3, photo(q)).rgb, w3);
  float sun = s.w;
  vec3 n = normalize(vec3(s.x, sqrt(max(.0004, 1. - s.x * s.x - s.y * s.y)), s.y));

  g = linear(g);
  float lum = bright(g);
  g = mix(vec3(lum), g, 1.32) * vec3(1.05, .985, .90);
  // The photograph has shadows of its own. They are lifted, because the light here comes from another time of day.
  vec3 tone = broad / max(bright(broad), .02);
  tone = mix(tone, vec3(1.42, .90, .62), .30 + .5 * smoothstep(.0, .10, tone.g - tone.r + .06));
  vec4 k1 = noise(p / 37.), k2 = noise(p / 9.1 + .3);
  vec3 brush = mix(vec3(.170, .115, .068), vec3(.050, .062, .026), smoothstep(.42, .60, k1.a * .5 + k2.g * .5)) * (.7 + .6 * k2.a);
  g = mix(g, brush, smoothstep(.050, .014, lum) * .85);
  float near = smoothstep(320., 14., dist), close = smoothstep(75., 9., dist);
  float steep = smoothstep(.74, .46, n.y);

  // The walls. A photograph from above sees very little of a cliff, so the color comes from the rock around it, and the
  // joints, the dark streaks and the beds are drawn.
  float turn = smoothstep(.35, .65, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4)), y = vWorld.y;
  vec4 a0 = mix(noise(vec2(p.x, y * .05) / 233.), noise(vec2(p.y, y * .05) / 233.), turn);
  vec4 a1 = mix(noise(vec2(p.x, y * .07) / 67.), noise(vec2(p.y, y * .07) / 67.), turn);
  vec4 a2 = mix(noise(vec2(p.x, y * .13) / 15.1 + .37), noise(vec2(p.y, y * .13) / 15.1 + .37), turn);
  vec4 a3 = mix(noise(vec2(p.x, y * .8) / 5.3), noise(vec2(p.y, y * .8) / 5.3), turn);
  float fineWall = smoothstep(2600., 500., dist);
  float bed = noise(vec2(p.x * .0011 + p.y * .0009, y / 71.)).r, ledge = noise(vec2(a1.g * .06 + p.x * .0009 - p.y * .0013, y / 31.)).g;
  float seam = smoothstep(.05, .0, abs(ledge - .5)) * smoothstep(.42, .66, a0.b) * smoothstep(200., 1100., dist); // a few level breaks, not everywhere
  float streak = smoothstep(.50, .74, a1.r * .50 + a2.g * .30 + a0.g * .20) * smoothstep(.30, .60, a0.a);
  float joint = smoothstep(.58, .70, a0.r) * .30 + smoothstep(.60, .72, a1.b) * .40 + smoothstep(.62, .74, a2.r) * .35 * fineWall;
  float warm = smoothstep(2000., 1500., y);
  vec3 pale = tone * vec3(1.02, .98, .92) * .33, red = mix(tone, vec3(1.62, .82, .52), .55) * .235;
  vec3 rock = mix(pale, red, clamp(warm * (.55 + .9 * a0.b) + (bed - .5) * .5, 0., 1.)) * (.82 + .36 * a1.a);
  rock = mix(rock, vec3(.105, .062, .050), streak * (.34 + .24 * warm));
  rock *= (1. - .48 * joint) * (.86 + .28 * a3.g) * (1. - .16 * seam);
  rock = mix(rock, rock * (.55 + lum * 2.1), .45);

  // Close to the eye the photograph is too coarse, so slickrock, sand and stones are drawn over it in its colors.
  vec4 f1 = noise(w0 / 3.7), f2 = noise(w0.yx / .83 + .21), f3 = noise(w0 / 19.), f4 = noise(w0 / .31);
  float slab = noise(w0 / 13.).r, tread = smoothstep(1.05, .45, fromPath(p) + (f1.g - .5) * .5);
  float bare = max(smoothstep(.40, .48, slab), smoothstep(.93, .82, n.y)) * (1. - tread * .8);
  g *= 1. + near * ((f1.g - .5) * .42 + (f2.r - .5) * .36 + (f3.g - .5) * .30);
  float mid = (1. - w3) * smoothstep(5200., 900., dist); vec4 m1 = noise(w0 / 613.), m2 = noise(mat2(.8, .6, -.6, .8) * w0 / 171.);
  g *= 1. + mid * ((m1.a - .5) * .40 + (m2.a - .5) * .45);
  // Navajo Sandstone is old dunes: thin tilted layers that sweep across each bed and stop at the next one.
  float set = floor((y + noise(w0 / 90.).g * 22.) / 6.5), lean = set * 2.39;
  vec2 along = vec2(cos(lean), sin(lean));
  float tilt = y + dot(w0, along) * .34 + (f3.r - .5) * 1.6, across = dot(w0, vec2(-along.y, along.x)) / 120. + set * .37;
  float lam = noise(vec2(tilt / 5.5, across)).b, lam2 = noise(vec2(tilt / 23., across * .6)).a, groove = smoothstep(.40, .28, lam);
  g *= 1. + near * smoothstep(.06, .16, lum) * ((lam - .5) * .55 + (lam2 - .5) * .50) * smoothstep(.02, .10, tone.r - tone.g + .02);
  vec3 bump = vec3(0.);
  if (close > 0.) {
    vec3 slick = tone * mix(vec3(1.06, .96, .86), vec3(.98, 1.02, 1.06), smoothstep(.35, .65, lam2)) * (.225 + .17 * lam) * (.84 + .32 * f1.g) * (.92 + .16 * f4.r);
    slick *= 1. - .30 * groove;
    slick = mix(slick, vec3(.10, .068, .055), smoothstep(.60, .74, noise(w0 / 5.3 + .4).b) * .42);
    vec3 sand = mix(tone * .25, vec3(.36, .185, .105), .6) * (.82 + .36 * f2.g) * (.90 + .20 * f4.g);
    vec3 made = mix(sand, slick, bare);
    float cw = max(.010, fwidth(f3.b) * 1.2), crack = (1. - smoothstep(cw * .4, cw * 1.6, abs(noise(w0 / 17.).b - .5))) * bare;
    made *= 1. - .16 * crack;
    vec2 rough = (f4.rb - .5) * .16; vec4 s1 = stones(w0 / .42 + rough), s2 = stones(w0 / .15 + 7. + rough);
    float few = smoothstep(.45, .62, f1.b) * (1. - .8 * bare) * (1. - tread * .75), k1 = step(.6, fract(s1.y * 7.)) * few, k2 = few * smoothstep(14., 5., dist);
    float o1 = smoothstep(0., .16, s1.x) * k1, o2 = smoothstep(0., .2, s2.x) * k2;
    made = mix(made, tone * (.14 + .22 * fract(s2.y * 5.)), o2 * .8);
    made = mix(made, tone * mix(.17, .36, fract(s1.y * 3.)) * (.7 + .5 * f4.g), o1);
    made *= 1. - .45 * (smoothstep(0., .5, stones(w0 / .42 + rough + normalize(uSun.xz + 1e-4) * .07).x) * k1) * (1. - o1);
    g = mix(g, made * mix(1., clamp(lum / .22, .55, 1.4), .5), close * .92);
    float e = max(.03, dist * .004), r0 = relief(w0);
    bump = vec3(r0 - relief(w0 + vec2(e, 0.)), 0., r0 - relief(w0 + vec2(0., e))) / e * .5 * (1. - tread * .8);
    bump.xz += (s1.zw * o1 * 1.1 + s2.zw * o2 * (1. - o1) * .9) + along * (lam - .5) * .7 * bare;
    bump.xz += (f4.gb - .5) * .3 * smoothstep(16., 3., dist);
  }
  g = mix(g, vec3(.42, .24, .145) * (.85 + .3 * f2.g), tread * smoothstep(260., 40., dist) * .55); // the worn line of the trail
  vec3 c = mix(g, rock, steep);

  // Small slopes for the light to catch.
  vec3 side = normalize(vec3(n.z, 0., -n.x) + 1e-5);
  float push = (a1.b - .5) * .95 + (a0.r - .5) * .55 + ((a2.r - .5) * .7 + (a3.r - .5) * .4) * fineWall;
  vec3 bent = n + steep * (side * push + vec3(0., -seam * .25, 0.));
  bent += (1. - steep) * near * vec3(f1.r - .5 + (f2.g - .5) * .8, 0., f1.b - .5 + (f2.b - .5) * .8) * mix(.46, .14, close);
  bent += (1. - steep) * mid * vec3(m1.a - .5 + (m2.b - .5) * .8, 0., m1.b - .5 + (m2.a - .5) * .8) * .55;
  bent = normalize(bent + bump * close * (1. - steep));

  float open = s.z * (1. - steep * joint * .5);
  float direct = max(dot(bent, uSun), 0.) * sun;
  vec3 light = uSunColor * direct + uAmbient * open * (.55 + .45 * bent.y);
  light += vec3(.55, .28, .16) * bright(uSunColor) * (.10 * (1. - bent.y) + .05) * open; // light that comes back off the red rock
  vec3 lit = c * light * uLight;
  c = painted(lit, vWorld, clamp(bright(light) * .30, 0., 1.3) * (.55 + 1.6 * clamp(bright(c), 0., .4)), uPaint);

  vec3 v = normalize(vWorld - cameraPosition);
  float air = 1. - exp(-pow(dist * uAir, 1.10));
  c = mix(c, skyColor(normalize(vec3(v.x, max(v.y, 0.) + .015, v.z))), air * (1. - .72 * uPaint));
  gl_FragColor = vec4(c, 1.);
}`;

// The last step to the screen. Pale rock in full sun close by would wash out, so a bright picture is drawn darker, as the eye does it.
export const finalFragment = LAST.replace("void main() {", `void main() {
  float glare = 0.;
  if (uAdapt > 0.) for (int y = 0; y < 4; y++) for (int x = 0; x < 6; x++) glare += dot(texture2D(uBloom, (vec2(x, y) + .5) / vec2(6., 4.)).rgb, vec3(.3, .59, .11)) / 24.;
  float ease = 1. / (1. + uAdapt * glare);`).replace("film(c * .92)", "film(c * .92 * ease)").replace("uniform float uFade;", "uniform float uFade, uAdapt;");

export const plantVertex = `
attribute vec4 aSpot; // x, y, z and turn
attribute vec3 aSize; // across, up and shade
uniform sampler2D uS3; uniform vec4 uNear; centroid varying vec2 vUvs; centroid varying vec3 vTint, vWorldAt, vN; centroid varying float vSunny;
void main() {
  float a = sin(aSpot.w), b = cos(aSpot.w); mat3 turn = mat3(b, 0., -a, 0., 1., 0., a, 0., b);
  vec3 q = turn * (position * vec3(aSize.x, aSize.y, aSize.x)) + aSpot.xyz;
  vN = normalize(turn * (normal / vec3(aSize.x, aSize.y, aSize.x)));
  vUvs = uv; vTint = color * aSize.z; vWorldAt = q;
  vSunny = textureLod(uS3, (aSpot.xz - uNear.xy) / uNear.zw, 0.).a * mix(.45, 1., clamp(position.y * 1.3, 0., 1.));
  vec2 far = q.xz - cameraPosition.xz; vec3 r = q; r.y -= dot(far, far) / 14882400.;
  gl_Position = projectionMatrix * viewMatrix * vec4(r, 1.);
}`;
export const plantFragment = SKY + SIGHT + `
uniform sampler2D uTwigs; uniform vec3 uAmbient; uniform float uAir, uPaint, uLight; centroid varying vec2 vUvs; centroid varying vec3 vTint, vWorldAt, vN; centroid varying float vSunny;
void main() {
  bool wood = vUvs.x < .0012 && vUvs.y < .0022;
  vec4 t = wood ? vec4(1.) : texture2D(uTwigs, vUvs);
  if (t.a < .38) discard;
  vec3 n = vN / max(length(vN), .01), c = t.rgb * vTint;
  float d = dot(n, uSun);
  vec3 light = uSunColor * max(d * .7 + .3, 0.) * vSunny + uAmbient * (.6 + .4 * n.y);
  c *= light * uLight;
  if (uPaint > 0.) c = painted(c, vWorldAt, clamp(dot(light, vec3(.1)), 0., 1.) * .6, uPaint * .35);
  vec3 v = vWorldAt - cameraPosition; float dist = length(v); v /= dist;
  c = mix(c, skyColor(normalize(vec3(v.x, max(v.y, 0.) + .015, v.z))), (1. - exp(-pow(dist * uAir, 1.10))) * (1. - .55 * uPaint));
  gl_FragColor = vec4(c, 1.);
}`;
