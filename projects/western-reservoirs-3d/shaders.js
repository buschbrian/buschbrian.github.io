// GLSL for the plaster model of the West and for the two lakes. World units are kilometers:
// x runs east, y up and z south. Colors are screen colors, not linear light.
export const EXAGGERATE = 7;   // heights in the West
export const STRETCH = 5;      // heights around the two lakes
export const THICK = 26;       // the block below sea level, in km as drawn

const node = height => `
attribute vec4 aNode;
varying vec3 vWorld;
void main() {
  // The tree of squares from the Lake Bonneville map, with the same trick to hide its seams.
  vec2 xz = aNode.xy + position.xy / 64. * aNode.z;
  float away = distance(cameraPosition, vec3(xz.x, 0., xz.y));
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  xz -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  span = aNode.z / 64. * exp2(melt);
  xz = clamp(xz, uFrame.xy, uFrame.xy + uFrame.zw);
  vWorld = vec3(xz.x, ${height}, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
const noise = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}`;
// Baked light on plaster. Shade is cool because only the sky lights it.
const plaster = `
vec3 plaster(vec3 color, float light) {
  float t = light / .6;
  vec3 shade = mix(vec3(.50, .56, .63), vec3(1.), smoothstep(.04, 1.02, t));
  return color * (shade + max(t - 1., 0.) * vec3(.22, .20, .15));
}`;

const west = `
uniform sampler2D uGround;
uniform vec4 uFrame;
float span = 1.;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
float groundY(vec2 xz) { return textureLod(uGround, frameUv(xz), max(log2(span), 0.)).r * ${(EXAGGERATE / 1000).toFixed(6)}; }
`;
export const westVertex = west + node("groundY(xz)");
export const westFragment = west + plaster + `
uniform sampler2D uLight, uLines, uRegions, uShadow;
uniform float uDivide, uPaler;
varying vec3 vWorld;
float stroke(float km, float width) { float f = max(fwidth(km), .001); return clamp((width - km) / f + .5, 0., 1.); }
void main() {
  vec2 uv = frameUv(vWorld.xz);
  vec3 lines = (texture2D(uLines, uv).rgb * 255. - 128.) / 32.; // km from water, state lines and the edge
  float f = fwidth(lines.b);
  float inside = clamp(lines.b / max(f, .001) + .5, 0., 1.);
  if (inside < .02) discard;
  // High ground is whiter than the valleys, which helps the ranges read from far away.
  float high = smoothstep(200., 2900., texture2D(uGround, uv).r);
  vec3 color = plaster(mix(vec3(.900, .872, .805), vec3(.965, .955, .925), high), texture2D(uLight, uv).r * 1.03 - .018);
  color = mix(color, vec3(.955, .940, .900), uPaler * .35);
  color = mix(color, vec3(.50, .66, .73), .80 * stroke(lines.r, .0));
  color = mix(color, vec3(.32, .36, .37), .34 * stroke(lines.g, .7 + .3 * fwidth(lines.g)));
  float between = (texture2D(uRegions, uv).r * 255. - 128.) / 32.;
  color = mix(color, vec3(.70, .25, .12), uDivide * .85 * smoothstep(1.5, 3.4, lines.b) * stroke(between, 1.3 + .5 * fwidth(between)));
  color *= texture2D(uShadow, uv).rgb;
  gl_FragColor = vec4(color, inside);
}`;

// The cut side of the block.
export const sideVertex = west + `
attribute float aTop;
varying vec3 vSide;
varying vec3 vWorld;
void main() {
  span = 2.;
  float y = aTop > .5 ? groundY(position.xz) - .5 : ${(-THICK).toFixed(1)};
  vWorld = vec3(position.x, y, position.z);
  vSide = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const sideFragment = `
uniform vec3 uSun;
varying vec3 vSide, vWorld;
void main() {
  float lit = dot(normalize(vSide), uSun);
  vec3 color = vec3(.86, .835, .78) * (.80 + .22 * lit);
  color *= mix(.80, 1., smoothstep(${(-THICK).toFixed(1)}, ${(-THICK * .35).toFixed(1)}, vWorld.y));
  gl_FragColor = vec4(color, 1.);
}`;

// The table under the block. The edge map read at low detail is a soft shadow for free.
export const floorVertex = `varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
export const floorFragment = `
uniform sampler2D uLines, uShadow;
uniform vec4 uFrame;
uniform vec3 uPaper, uSun;
varying vec3 vWorld;
float covered(vec2 xz, float level) {
  vec2 uv = (xz - uFrame.xy) / uFrame.zw, edge = min(uv, 1. - uv);
  return textureLod(uLines, clamp(uv, 0., 1.), level).b * smoothstep(-.02, .03, min(edge.x, edge.y));
}
void main() {
  vec2 toward = normalize(uSun.xz);
  float shade = .55 * covered(vWorld.xz + toward * 16., 4.5) + .45 * covered(vWorld.xz + toward * 40., 6.);
  vec3 color = uPaper * mix(vec3(1.), vec3(.60, .645, .68), smoothstep(.02, 1., shade) * .85);
  gl_FragColor = vec4(color, 1.);
}`;

const lake = `
uniform sampler2D uGround, uReach;
uniform vec4 uFrame;
uniform float uLevel, uFull, uZero, uCell;
float span = .06;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
float groundM(vec2 xz) { return textureLod(uGround, frameUv(xz), max(log2(span / uCell), 0.)).r; }
float toY(float h) { return (h - uZero) * ${(STRETCH / 1000).toFixed(6)}; }
float within(vec2 uv) { vec2 e = min(uv, 1. - uv) * uFrame.zw; return min(e.x, e.y); }
`;
export const lakeVertex = lake + node("toY(textureLod(uReach, frameUv(xz), 0.).r > .5 ? max(groundM(xz), uLevel) : groundM(xz))");
export const lakeFragment = lake + plaster + noise + `
uniform sampler2D uLight;
uniform float uTime, uDead, uRing;
uniform vec3 uPaper;
varying vec3 vWorld;
void main() {
  vec2 uv = frameUv(vWorld.xz);
  float h = texture2D(uGround, uv).r, light = texture2D(uLight, uv).r, reach = texture2D(uReach, uv).r;
  bool lake = reach > .5;
  // The land is a backdrop here, so its light is softer than in the view of the West.
  vec3 color = plaster(vec3(.935, .915, .865), mix(.60, light, .62));
  // Ground that the full lake covers and this level leaves dry.
  float px = max(fwidth(h), .02);
  float dry = lake ? clamp((uFull - h) / px + .5, 0., 1.) : 0.;
  vec3 bare = plaster(vec3(.905, .610, .360), light * .70 + .18);
  bare = mix(bare, bare * .94, step(.5, fract((h - uFull) / 7.62)) * smoothstep(6., 2., px));
  color = mix(color, bare, dry * uRing);
  if (lake) {
    float depth = uLevel - h, wet = clamp(depth / px + .5, 0., 1.);
    // Far down, less light comes back. The bed still shows a little in the shallows.
    float fade = exp(-max(depth, 0.) / 16.);
    vec3 water = mix(vec3(.050, .215, .430), vec3(.27, .60, .70), fade);
    water *= mix(1., .55 + .75 * light, .25 + .5 * fade);
    vec2 p = vWorld.xz * 3.;
    float ripple = noise(p + uTime * vec2(.35, .2)) + noise(p * 2.1 - uTime * vec2(.3, .42));
    vec3 view = normalize(cameraPosition - vWorld);
    float shine = pow(1. - max(view.y, 0.), 4.);
    water = mix(water, vec3(.86, .92, .93), .10 + .55 * shine);
    water += (ripple - 1.) * .022;
    color = mix(color, water, wet);
    color = mix(color, vec3(.97, .99, .98), .75 * (1. - smoothstep(px * .6, px * 1.6, abs(depth))) * step(px, 12.));
  }
  float edge = smoothstep(0., 9., within(uv));
  gl_FragColor = vec4(mix(uPaper, color, edge), 1.);
}`;

// The surface of the full lake, as a sheet of glass over today's water.
export const sheetVertex = lake + `
varying vec3 vWorld;
void main() { vWorld = vec3(position.x, toY(uFull), position.z); gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.); }`;
export const sheetFragment = lake + `
uniform float uSheet;
varying vec3 vWorld;
void main() {
  vec2 uv = frameUv(vWorld.xz);
  if (texture2D(uReach, uv).r < .5) discard;
  float under = uFull - texture2D(uGround, uv).r, px = max(fwidth(under), .02);
  if (under < -px) discard;
  vec3 view = normalize(cameraPosition - vWorld);
  float slant = pow(1. - max(view.y, 0.), 3.);
  float line = 1. - smoothstep(px * .8, px * 2., abs(under));
  float alpha = max((.20 + .32 * slant) * smoothstep(0., px * 2., under), line * .80) * uSheet * smoothstep(0., 9., within(uv));
  gl_FragColor = vec4(mix(vec3(.80, .90, .93), vec3(.66, .33, .16), line), alpha);
}`;
