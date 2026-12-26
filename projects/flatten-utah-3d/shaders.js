// GLSL for 79 ways to flatten Utah. World units are kilometers: x runs east, y up and z south.
// Heights are meters above sea level until lift() turns them into the scene.
export const DATUM = 1500; // m, the height at y = 0
const shared = `
uniform sampler2D uHeight, uPaperMap;
uniform vec4 uFrame;   // x and z of the northwest corner, then the size, in km
uniform float uLift, uCurve, uCell, uCut;
float span = .2;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
float groundM(vec2 uv) { return textureLod(uHeight, uv, max(log2(span / uCell), 0.)).r + ${DATUM}.; }
// The paper seen from straight above: its height, and how much of it there is.
vec2 paperM(vec2 uv) { vec2 p = textureLod(uPaperMap, vec2(uv.x, 1. - uv.y), 0.).rg; return vec2(p.x / max(p.y, .001) * 1000., p.y); }
float bend(vec2 xz) { return dot(xz, xz) / 12742. * uCurve; }
float lift(float m, vec2 xz) { return ((m - ${DATUM}.) * .001 - bend(xz)) * uLift; }
bool gone(vec2 xz) { return xz.y > uCut; }
`;
const classes = `
uniform vec3 uClass[9];
// One foot per mile is 1,207 m between the paper and the ground. The steps are the ones on the posters.
vec3 classOf(float feet, float soft) {
  vec3 color = uClass[0];
  color = mix(color, uClass[1], smoothstep(-4. - soft, -4. + soft, feet));
  color = mix(color, uClass[2], smoothstep(-2. - soft, -2. + soft, feet));
  color = mix(color, uClass[3], smoothstep(-1. - soft, -1. + soft, feet));
  color = mix(color, uClass[4], smoothstep(-.5 - soft, -.5 + soft, feet));
  color = mix(color, uClass[5], smoothstep(.5 - soft, .5 + soft, feet));
  color = mix(color, uClass[6], smoothstep(1. - soft, 1. + soft, feet));
  color = mix(color, uClass[7], smoothstep(2. - soft, 2. + soft, feet));
  return mix(color, uClass[8], smoothstep(4. - soft, 4. + soft, feet));
}
float feetOf(float gap) { return gap / 6371000. * 5280.; }
`;

export const landVertex = shared + `
attribute vec4 aNode;
varying vec3 vWorld;
void main() {
  // The tree of squares from the Lake Bonneville map, with the same trick to hide its seams.
  vec2 xz = aNode.xy + position.xy / 64. * aNode.z;
  float away = distance(cameraPosition, vec3(xz.x, 0., xz.y));
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  xz -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  xz = clamp(xz, uFrame.xy, uFrame.xy + uFrame.zw);
  span = aNode.z / 64. * exp2(melt);
  vWorld = vec3(xz.x, lift(groundM(frameUv(xz)), xz), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;

export const landFragment = shared + classes + `
uniform sampler2D uNormal, uWater, uMask;
uniform vec3 uSun, uBare, uLake, uInk;
varying vec3 vWorld;
vec2 slopeAt(vec2 uv, float bias) { vec2 s = texture2D(uNormal, uv, bias).rg * 2. - 1.00392; return sign(s) * s * s; }
void main() {
  vec2 xz = vWorld.xz, uv = frameUv(xz);
  if (gone(xz) || texture2D(uMask, vec2(uv.x, 1. - uv.y)).r < .5) discard;
  if (!gl_FrontFacing) { gl_FragColor = vec4(.36, .29, .24, 1.); return; }
  vec2 across = dFdx(xz), down = dFdy(xz);
  span = max(sqrt(abs(across.x * down.y - across.y * down.x)), 1e-5);
  // Slopes at three sizes keep the large shapes readable under the small ones.
  vec2 fall = slopeAt(uv, 0.) * .8 + slopeAt(uv, 2.) * .7 + slopeAt(uv, 4.) * .7;
  float light = dot(normalize(vec3(-fall.x, 1. / (.7 + .16 * uLift), -fall.y)), uSun) / uSun.y;
  vec2 paper = paperM(uv);
  float feet = feetOf(paper.x - groundM(uv));
  vec3 color = mix(uBare, classOf(feet, max(fwidth(feet) * .7, .004)), smoothstep(.3, .9, paper.y));
  float water = smoothstep(.4, .6, texture2D(uWater, uv).r);
  color = mix(color, mix(uLake, color, .22), water);
  float shade = mix(clamp(.34 + .66 * light, .3, 1.28), 1., water);
  color *= shade * mix(vec3(.86, .91, 1.05), vec3(1.03, 1., .95), smoothstep(.4, 1., shade));
  // Ground under the paper is in its shade, with a line where the two meet and a mile is a mile.
  float gap = paper.x - groundM(uv), there = smoothstep(.5, .9, paper.y), blur = max(fwidth(gap), .5);
  color *= 1. - .2 * there * smoothstep(0., 60., gap);
  color = mix(color, uInk, .75 * there * (1. - smoothstep(blur * .5, blur * 1.5, abs(gap))) * (1. - smoothstep(20., 70., blur)));
  gl_FragColor = vec4(sqrt(color), 1.);
}`;

// The paper. The same corners draw it in the scene, and from above into uPaperMap for the ground to read.
const settle = `
attribute float aFrom, aTo, aZone, aAcross;
uniform float uTime;
float paperHeight() {
  // Each sheet leaves a little after the last, so the pieces drop into place one by one.
  float wait = fract(aZone * .6180) * .45, t = clamp((uTime - wait) / .55, 0., 1.);
  return mix(aFrom, aTo, t * t * (3. - 2. * t));
}
`;
export const mapVertex = settle + `
uniform vec4 uFrame;
varying float vHeight;
void main() {
  vHeight = paperHeight();
  vec2 uv = (vec2(position.x, -position.y) * .001 - uFrame.xy) / uFrame.zw;
  gl_Position = vec4(uv.x * 2. - 1., 1. - uv.y * 2., 0., 1.);
}`;
export const mapFragment = `
uniform float uFade;
varying float vHeight;
void main() { gl_FragColor = vec4(vHeight * .001 * uFade, uFade, 0., uFade); }`;

export const paperVertex = shared + settle + `
varying vec3 vWorld;
varying float vAcross, vZone;
void main() {
  vec2 xz = vec2(position.x, -position.y) * .001;
  vAcross = aAcross * .001;
  vZone = aZone;
  vWorld = vec3(xz.x, lift(paperHeight(), xz), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const paperFragment = shared + `
uniform float uFade, uHatch, uPick, uOpacity;
uniform vec3 uSheet, uInk, uSun;
varying vec3 vWorld;
varying float vAcross, vZone;
float ruled(float at, float every, float width) {
  float blur = max(length(vec2(dFdx(at), dFdy(at))), 1e-5), near = abs(fract(at / every + .5) - .5) * every;
  return (1. - smoothstep(width * blur, (width + 1.) * blur, near)) * clamp(every / blur / 5. - .4, 0., 1.);
}
void main() {
  if (gone(vWorld.xz)) discard;
  vec3 up = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (up.y < 0.) up = -up;
  bool under = !gl_FrontFacing;
  float light = .84 + .16 * dot(up, uSun) / uSun.y;
  vec3 color = uSheet * light * (under ? .78 : 1.);
  float lines = ruled(vAcross, uHatch, .3) * .55, axis = 1. - smoothstep(.6, 1.5, abs(vAcross) / max(length(vec2(dFdx(vAcross), dFdy(vAcross))), 1e-5));
  color = mix(color, uInk, max(lines, axis * .85));
  bool other = uPick >= 0. && abs(vZone - uPick) > .5;
  float solid = uOpacity * (other ? .3 : 1.) * uFade;
  gl_FragColor = vec4(sqrt(color), mix(solid, uFade * (other ? .3 : 1.), max(lines * .7, axis)));
}`;

// The outline of each sheet, as a ribbon with the same width on the screen everywhere.
export const edgeVertex = shared + `
attribute vec4 aEnds;
attribute vec4 aHeights;
attribute float aZone;
uniform float uTime, uWidth, uPick;
uniform vec2 uScreen;
varying vec3 vWorld;
varying float vOther;
void main() {
  float wait = fract(aZone * .6180) * .45, t = clamp((uTime - wait) / .55, 0., 1.);
  t = t * t * (3. - 2. * t);
  vec2 a = vec2(aEnds.x, -aEnds.y) * .001, b = vec2(aEnds.z, -aEnds.w) * .001;
  vec3 wa = vec3(a.x, lift(mix(aHeights.x, aHeights.z, t), a), a.y), wb = vec3(b.x, lift(mix(aHeights.y, aHeights.w, t), b), b.y);
  vec4 ca = projectionMatrix * viewMatrix * vec4(wa, 1.), cb = projectionMatrix * viewMatrix * vec4(wb, 1.);
  vec2 along = normalize((cb.xy / cb.w - ca.xy / ca.w) * uScreen + vec2(1e-6, 0.));
  bool picked = abs(aZone - uPick) < .5;
  vOther = uPick >= 0. && !picked ? 1. : 0.;
  vWorld = mix(wa, wb, position.x);
  gl_Position = mix(ca, cb, position.x);
  gl_Position.xy += vec2(-along.y, along.x) * position.y * uWidth * (picked ? 2. : 1.) / uScreen * gl_Position.w;
  gl_Position.z -= .0004 * gl_Position.w;
}`;
export const edgeFragment = shared + `
uniform float uFade;
uniform vec3 uInk;
varying vec3 vWorld;
varying float vOther;
void main() {
  if (gone(vWorld.xz)) discard;
  gl_FragColor = vec4(sqrt(uInk), uFade * (vOther > .5 ? .25 : .9));
}`;

// The space between the ground and the paper, along the edge of the state and along the cut.
export const gapVertex = shared + `
attribute float aSide;
varying vec3 vWorld;
varying float vHeight, vPaper, vThere, vAlong;
uniform vec2 uCutEnds;
void main() {
  // position is a point just inside the state and how far along the edge it is. The cut strip has aSide of 2 or 3.
  vec2 xz = aSide > 1.5 ? vec2(mix(uCutEnds.x, uCutEnds.y, position.x), uCut) : position.xy;
  vAlong = aSide > 1.5 ? xz.x : position.z;
  span = clamp(distance(cameraPosition, vec3(xz.x, 0., xz.y)) / 1100., .2, 3.);
  vec2 uv = frameUv(xz), paper = paperM(uv);
  float ground = groundM(uv);
  vPaper = paper.y > .5 ? paper.x : ground;
  vThere = paper.y;
  // The far ground is drawn with fewer corners, so the strip reaches a little past it to leave no slit.
  if (vPaper < ground) ground += 45.;
  vHeight = mod(aSide, 2.) > .5 ? vPaper : ground;
  vWorld = vec3(xz.x, lift(vHeight, xz), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const gapFragment = shared + classes + `
uniform sampler2D uMask;
uniform vec3 uInk;
varying vec3 vWorld;
varying float vHeight, vPaper, vThere, vAlong;
void main() {
  if (vWorld.z > uCut + .001 || vThere < .5) discard;
  vec2 uv = frameUv(vWorld.xz);
  if (texture2D(uMask, vec2(uv.x, 1. - uv.y)).r < .3) discard;
  // Each band is how far off a mile would be if the ground were at that height.
  float feet = feetOf(vPaper - vHeight), blur = max(fwidth(vAlong), 1e-5);
  vec3 color = classOf(feet, max(fwidth(feet) * .7, .004)) * .93;
  // A plumb line every 10 km from the ground to the paper.
  float line = (1. - smoothstep(.4 * blur, 1.4 * blur, abs(fract(vAlong / 10. + .5) - .5) * 10.)) * clamp(10. / blur / 6. - .3, 0., 1.);
  float blurM = max(fwidth(vHeight), .5);
  color = mix(color, uInk, max(line * .3, .9 * (1. - smoothstep(blurM, blurM * 2.2, abs(vHeight - vPaper)))));
  gl_FragColor = vec4(sqrt(color), feet < 0. ? 1. : .72);
}`;
