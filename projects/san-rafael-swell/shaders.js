// GLSL for the San Rafael Swell. World units are kilometers: x runs east, y up and z south.
// Heights are meters above sea level until lift() turns them into the scene.
export const DATUM = 1700; // m, the height at y = 0
const shared = `
precision highp sampler2DArray;
uniform sampler2D uHeight;
uniform sampler2DArray uTops, uFlat;
uniform vec4 uFrame;   // x and z of the northwest corner, then the size, in km
uniform vec3 uCoarse;  // cells of the rock surfaces, then their size in km
uniform vec4 uState;   // highest layer, bend, real ground, wear
uniform float uLift, uCell;
uniform vec3 uCut;     // direction of the side that is cut away, then how far along it the cut is
float span = .025;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
float groundM(vec2 uv) { return textureLod(uHeight, uv, max(log2(span / uCell), 0.)).r + ${DATUM}.; }
float surfaceM(sampler2DArray set, vec2 xz, float k) { return textureLod(set, vec3(((xz - uFrame.xy) / uCoarse.z + .5) / uCoarse.xy, k), 0.).r; }
float stackM(sampler2DArray set, vec2 xz) {
  float k = floor(uState.x), part = uState.x - k, low = surfaceM(set, xz, k);
  return part > 0. ? mix(low, surfaceM(set, xz, k + 1.), part) : low;
}
float foldedM(vec2 xz) { return stackM(uTops, xz); }
float wholeM(vec2 xz, float folded) { return uState.y < 1. ? mix(stackM(uFlat, xz), folded, uState.y) : folded; }
float sceneM(vec2 xz) {
  float ground = groundM(frameUv(xz));
  if (uState.w >= 1.) return ground;
  float folded = foldedM(xz), worn = max(ground, min(folded, mix(4400., ground, uState.w)));
  return uState.z < 1. ? mix(wholeM(xz, folded), worn, uState.z) : worn;
}
float lift(float m) { return (m - ${DATUM}.) * .001 * uLift; }
bool gone(vec2 xz) { return dot(xz, uCut.xy) > uCut.z; }
`;
// The top of layer k where the rock is bent only part of the way.
const layers = `
uniform vec3 uRock[18];
float topM(vec2 xz, float k) {
  float folded = surfaceM(uTops, xz, k);
  return uState.y < 1. ? mix(surfaceM(uFlat, xz, k), folded, uState.y) : folded;
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
// The rock at height h, with thin beds that follow the layer and a line at each contact.
vec3 rockAt(vec2 xz, float h, float blur, float line) {
  float below = topM(xz, 0.) - 700., top = below;
  vec3 color = uRock[14];
  for (int k = 0; k < 14; k++) {
    top = topM(xz, float(k));
    if (h <= top) {
      float part = (h - below) / max(top - below, 1.), thick = top - below;
      float beds = noise(vec2(part * thick / 21., float(k) * 9.)) * .6 + noise(vec2(part * thick / 7., float(k) * 5.)) * .4;
      color = uRock[k] * (1. + (beds - .5) * .34 * (1. - smoothstep(4., 22., blur)));
      float edge = min(top - h, k == 0 ? 1e4 : h - below);
      color *= 1. - line * (1. - smoothstep(blur * .5, blur * 1.5, edge));
      break;
    }
    below = top;
  }
  return color;
}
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
  vWorld = vec3(xz.x, lift(sceneM(xz)), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;

export const landFragment = shared + layers + `
uniform sampler2D uColor, uNormal, uRamp;
uniform float uTone, uHaze;
uniform vec3 uPaper, uSun;
varying vec3 vWorld;
vec2 slopeAt(vec2 uv, float bias) { vec2 s = texture2D(uNormal, uv, bias).rg * 2. - 1.00392; return sign(s) * s * s * 2.; }
void main() {
  vec2 xz = vWorld.xz, uv = frameUv(xz);
  if (gone(xz)) discard;
  vec2 across = dFdx(xz), down = dFdy(xz);
  span = max(sqrt(abs(across.x * down.y - across.y * down.x)), 1e-5);
  float ground = groundM(uv), h = ground, bare = 1.;
  // Slopes at three sizes, as a hand-drawn relief keeps the large shapes readable under the small ones.
  vec2 fine = slopeAt(uv, 0.), mid = slopeAt(uv, 2.5), wide = slopeAt(uv, 4.5), fall = fine * .62 + mid * .5 + wide * .5;
  vec3 color;
  if (uState.w < 1.) {
    float folded = foldedM(xz), plane = mix(4400., ground, uState.w);
    h = sceneM(xz);
    float gap = .25;
    vec2 e = vec2(gap, 0.);
    float dx = uState.y < 1. ? wholeM(xz + e.xy, foldedM(xz + e.xy)) - wholeM(xz - e.xy, foldedM(xz - e.xy)) : foldedM(xz + e.xy) - foldedM(xz - e.xy);
    float dz = uState.y < 1. ? wholeM(xz + e.yx, foldedM(xz + e.yx)) - wholeM(xz - e.yx, foldedM(xz - e.yx)) : foldedM(xz + e.yx) - foldedM(xz - e.yx);
    vec2 skin = vec2(dx, dz) / (gap * 2000.);
    bare = mix(1., smoothstep(1., 8., h - ground), uState.z);
    bool cap = folded < plane || uState.z < 1.;
    fall = mix(fall, cap ? skin * 1.3 : fall * uState.w, bare);
  }
  fall *= .8 + .1 * uLift;
  vec3 up = normalize(vec3(-fall.x, .8, -fall.y));
  float light = dot(up, uSun) / uSun.y;
  if (uTone < 1. || uState.w < 1.) color = texture2D(uColor, uv).rgb;
  color = mix(color * color, texture2D(uRamp, vec2(clamp((h - 1259.) / 1965., .002, .998), .5)).rgb, uTone);
  if (uTone > 0.) color = mix(color, color * color * vec3(.94, 1., 1.1), uTone);
  // Rock that is no longer there takes the color of the layer the fold puts at that height.
  if (uState.w < 1. && bare > 0.) {
    float beds = max(fwidth(h), 8.);
    vec3 old = rockAt(xz, h - 2., beds, .0) * (.97 + .06 * noise(xz * 3.));
    color = mix(color, old, bare * (1. - uTone));
  }
  float hollow = textureLod(uHeight, uv, 4.5).r + ${DATUM}. - ground;
  float shade = mix(.40, 1.12, clamp(light * .5 + .5 * light * light, 0., 1.5) / 1.12);
  shade *= mix(1., 1. - .34 * smoothstep(10., 190., hollow), 1. - bare * step(uState.w, .999));
  vec3 cool = vec3(.80, .88, 1.04), warm = vec3(1.05, 1.0, .93);
  shade *= mix(1., .9, uTone);
  color *= shade * mix(cool, warm, smoothstep(.3, 1.05, shade));
  float far = smoothstep(uHaze, uHaze * 3.2, distance(cameraPosition, vWorld));
  color = mix(color, uPaper, far * .55);
  gl_FragColor = vec4(sqrt(color), 1.);
}`;

// The sides of the block and the face of the cut. Each is a strip from the ground down to the base.
export const faceVertex = shared + `
uniform vec4 uEnds[6];
uniform float uFloor;
attribute float aFace;
varying vec3 vWorld;
varying float vFace, vTop;
void main() {
  vec4 ends = uEnds[int(aFace + .5)];
  vec2 xz = mix(ends.xy, ends.zw, position.x);
  span = .1;
  float top = sceneM(xz);
  // The last strip is the ghost of the missing rock. It stands on the ground instead of below it.
  float low = aFace > 4.5 ? top : uFloor, high = aFace > 4.5 ? max(top, surfaceM(uTops, xz, 12.)) : top;
  vTop = top;
  vFace = aFace;
  vWorld = vec3(xz.x, lift(mix(low, high, position.y)), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const faceFragment = shared + layers + `
uniform float uFloor, uGhost;
uniform vec3 uPaper;
varying vec3 vWorld;
varying float vFace, vTop;
void main() {
  if (vFace < 3.5 && gone(vWorld.xz - uCut.xy * .002)) discard;
  float h = vWorld.y / (.001 * uLift) + ${DATUM}., blur = max(fwidth(h), .5);
  vec3 color = rockAt(vWorld.xz, h, blur, .45);
  if (vFace > 4.5) {
    // The missing layers keep their colors but let the land behind show through, under one dark outline.
    float ink = 1. - smoothstep(blur, blur * 2.2, abs(h - surfaceM(uTops, vWorld.xz, 12.)));
    gl_FragColor = vec4(sqrt(mix(mix(color, uPaper, .18), vec3(.12, .06, .045), ink)), max(.58, ink * .9) * uGhost);
    return;
  }
  float tone = vFace > 3.5 ? 1. : vFace < .5 ? .80 : vFace < 1.5 ? .90 : .72;
  color *= tone * mix(.72, 1., smoothstep(uFloor, uFloor + 900., h));
  color = mix(color, vec3(.10, .05, .04), .7 * (1. - smoothstep(blur * .7, blur * 2., vTop - h)));
  gl_FragColor = vec4(sqrt(color), 1.);
}`;
