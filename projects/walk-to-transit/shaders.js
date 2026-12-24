// Every surface is flat color. uPaper is the ground at this moment. uNight turns from 0 to 1 halfway through dusk, in the same
// moment that the ground goes from light to dark, so nothing has to stand out against a middle gray.
const common = `
uniform vec2 uSize; uniform float uNight; uniform vec3 uPaper;
float inside(vec2 p) { vec2 d = min(p, uSize - p); return smoothstep(1., 9., min(d.x, d.y)); }
`;

export const flatVertex = `${common}
attribute vec3 aColor, aDark; varying vec3 vColor; varying vec2 vAt;
void main() { vColor = mix(aColor * uPaper / vec3(.988, .972, .925), aDark + uPaper - vec3(.075, .088, .165), uNight); vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
export const flatFragment = `${common}
varying vec3 vColor; varying vec2 vAt;
void main() { gl_FragColor = vec4(vColor, inside(vAt)); }`;

export const blockVertex = `${common}
uniform float uShadow; uniform vec2 uSun; attribute float aSide; varying float vSide; varying vec2 vAt;
void main() {
  vec3 p = position; vSide = aSide;
  if (uShadow > .5) { p.xz += uSun * p.y; p.y = .003; }
  vAt = p.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
export const blockFragment = `${common}
uniform float uShadow; varying float vSide; varying vec2 vAt;
void main() {
  if (uShadow > .5) { gl_FragColor = vec4(mix(vec3(.30, .27, .33), vec3(.02, .03, .08), uNight), .17 * inside(vAt)); return; }
  vec3 c = uPaper * mix(mix(.80, 1.02, vSide), 1.12, uNight) + uNight * vSide * vec3(.10, .105, .145);
  gl_FragColor = vec4(mix(uPaper, c, inside(vAt)), 1.);
}`;

// A street knows its two ends, and a texture holds the walk to each end: x any stop, y every 15 minutes, z every 10, w the door.
// The walk to a spot in between is the shorter way around, so nothing is stored along the street.
export const streetVertex = `${common}
uniform sampler2D uNow, uWas; uniform float uPixel;
attribute vec4 aEnds; attribute vec2 aNodes; attribute vec3 aRun; attribute float aKind;
varying float vRun, vSide, vHalf; varying vec2 vAt; flat varying float vLength, vKind; flat varying vec4 vA, vB, vWasA, vWasB; flat varying vec2 vStreet;
vec4 node(sampler2D t, float i) { ivec2 s = textureSize(t, 0); int n = int(i + .5); return texelFetch(t, ivec2(n % s.x, n / s.x), 0); }
void main() {
  vA = node(uNow, aNodes.x); vB = node(uNow, aNodes.y); vWasA = node(uWas, aNodes.x); vWasB = node(uWas, aNodes.y);
  vLength = aRun.z; vKind = aKind; vStreet = aNodes;
  vec2 a = aEnds.xy, b = aEnds.zw, d = b - a; float len = max(length(d), 1e-5); d /= len;
  vec2 at = mix(a, b, position.x);
  float away = -(modelViewMatrix * vec4(at.x, 0., at.y, 1.)).z, pixel = uPixel * away;
  float wide = max(aKind > 1.5 ? .034 : aKind > .5 ? .022 : .009, pixel * (aKind > 1.5 ? 1.15 : aKind > .5 ? .8 : .5));
  at += vec2(-d.y, d.x) * position.y * (wide + pixel * .6) + d * (position.x * 2. - 1.) * wide * .5;
  vHalf = wide / (wide + pixel * .6); vSide = position.y;
  vRun = mix(aRun.x, aRun.y, position.x); vAt = at;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at.x, .008 + aKind * .001, at.y, 1.);
}`;
export const streetFragment = `${common}
uniform float uMix, uWalk, uFocus; uniform vec4 uDoor;
varying float vRun, vSide, vHalf; varying vec2 vAt; flat varying float vLength, vKind; flat varying vec4 vA, vB, vWasA, vWasB; flat varying vec2 vStreet;
vec3 ramp(vec3 a, vec3 b, vec3 c, float d) { float t = floor(min(d, 799.) / 160.) / 4.; return t < .5 ? mix(a, b, t * 2.) : mix(b, c, t * 2. - 1.); }
vec4 tier(vec4 a, vec4 b) {
  vec4 d = min(a + vRun, b + vLength - vRun);
  vec4 plain = vec4(mix(vec3(.845, .82, .765), vec3(.20, .22, .33), uNight), .8);
  if (d.z <= 800.) return vec4(mix(ramp(vec3(.40, .06, .20), vec3(.77, .28, .42), vec3(.95, .74, .79), d.z), ramp(vec3(1., .45, .60), vec3(.86, .28, .46), vec3(.52, .20, .34), d.z), uNight), 1.);
  if (d.y <= 800.) return vec4(mix(ramp(vec3(.13, .15, .36), vec3(.16, .48, .64), vec3(.62, .83, .78), d.y), ramp(vec3(.62, .93, .95), vec3(.22, .62, .74), vec3(.12, .36, .46), d.y), uNight), 1.);
  if (d.x <= 800.) return vec4(mix(vec3(.86, .67, .32), vec3(.62, .46, .20), uNight), .95);
  return plain;
}
void main() {
  vec4 c = mix(tier(vWasA, vWasB), tier(vA, vB), uMix);
  float door = min(vA.w + vRun, vB.w + vLength - vRun);
  if (distance(vStreet, uDoor.xy) < .5 && abs(vLength - uDoor.w) < .01) door = min(door, abs(vRun - uDoor.z));
  c.rgb = mix(c.rgb, uPaper, .54 * uFocus);
  if (uFocus > 0. && door <= min(uWalk, 800.)) {
    float front = smoothstep(90., 0., uWalk - door) * step(uWalk, 830.);
    vec3 ink = mix(vec3(.76, .27, .09), vec3(1., .95, .82), uNight);
    c = vec4(mix(c.rgb, mix(ink, vec3(1., .55, .25), front), uFocus), 1.);
  }
  gl_FragColor = vec4(c.rgb, c.a * inside(vAt) * (1. - smoothstep(vHalf, 1., abs(vSide))));
}`;

export const ringVertex = `varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
export const ringFragment = `
uniform float uOpen, uFill, uNight, uPixel; varying vec2 vAt;
void main() {
  float r = length(vAt), edge = 8. * uOpen, wide = max(fwidth(r) * 1.3, .02);
  float line = 1. - smoothstep(wide, wide * 1.8, abs(r - edge)), dash = step(.42, fract(atan(vAt.y, vAt.x) / 6.28318 * 72.));
  vec3 ink = mix(vec3(.93, .36, .16), vec3(1., .62, .40), uNight);
  float a = max(line * dash * .95, step(r, edge) * uFill);
  if (a < .004) discard;
  gl_FragColor = vec4(ink, a);
}`;

export const stopVertex = `
attribute float aTier, aWalk; uniform float uSharp, uWalk, uFocus; varying float vTier, vOn;
void main() {
  vTier = aTier; vOn = uFocus * step(aWalk, min(uWalk, 800.));
  vec3 p = position; p.y = mix(.03, .55, vOn);
  vec4 view = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * view;
  gl_PointSize = uSharp * mix(clamp(110. / -view.z, 1.5, 6.), 15., vOn) * (aTier < .5 ? .7 : 1.);
}`;
export const stopFragment = `
uniform float uNight, uFocus; varying float vTier, vOn;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  if (r > 1.) discard;
  vec3 c = vTier > 2.5 ? mix(vec3(.62, .12, .30), vec3(1., .45, .60), uNight) : vTier > 1.5 ? mix(vec3(.13, .15, .36), vec3(.55, .90, .95), uNight)
    : vTier > .5 ? mix(vec3(.75, .52, .14), vec3(.92, .70, .32), uNight) : vec3(.62, .60, .58);
  if (vOn > .5) c = r > .62 ? vec3(1.) : c;
  gl_FragColor = vec4(c, vOn > .5 ? smoothstep(1., .88, r) : (vTier < .5 ? .25 : .9) * (1. - .7 * uFocus));
}`;
