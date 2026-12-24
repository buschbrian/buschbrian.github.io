// GLSL for the two lakes. World units are kilometers: x runs east, y up and z south.
// Every height is in meters from the lake's highest level on record, so equal drops look equal and
// the half floats of the grids, which are finest near zero, are finest where the shorelines are.
// Colors are screen colors, not linear light.

// Ground by years since it was last under water. The key in lakes.css and the chart use the same colors.
export const RAMP = [[.36, .13, .25], [.67, .25, .20], [.87, .50, .22], [.94, .74, .42], [.97, .90, .69]];
export const OLDEST = 45; // years at the pale end

const common = `
uniform sampler2D uGround, uReach, uFine, uFineReach;
uniform vec4 uFrame, uFineFrame;
uniform float uLevel, uCell, uFineCell, uFineOn, uStretch;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
vec2 fineUv(vec2 xz) { return (xz - uFineFrame.xy) / uFineFrame.zw; }
float within(vec2 uv, vec4 frame) { vec2 e = min(uv, 1. - uv) * frame.zw; return min(e.x, e.y); }
// 1 inside a close-up, and a soft change to the whole lake at its edge.
float fine(vec2 xz) { return uFineOn * smoothstep(.05, .7, within(fineUv(xz), uFineFrame)); }
float toY(float h) { return h * uStretch * .001; }
`;
export const landVertex = common + `
attribute vec4 aNode;
varying vec3 vWorld;
void main() {
  // The tree of squares from the Lake Bonneville map, with the same trick to hide its seams.
  vec2 xz = aNode.xy + position.xy / 64. * aNode.z;
  float away = distance(cameraPosition, vec3(xz.x, 0., xz.y));
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  xz -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  float span = aNode.z / 64. * exp2(melt), near = fine(xz);
  xz = clamp(xz, uFrame.xy, uFrame.xy + uFrame.zw);
  float h = textureLod(uGround, frameUv(xz), max(log2(span / uCell), 0.)).r, dry = textureLod(uReach, frameUv(xz), 0.).r;
  if (near > 0.) {
    h = mix(h, textureLod(uFine, fineUv(xz), max(log2(span / uFineCell), 0.)).r, near);
    dry = mix(dry, textureLod(uFineReach, fineUv(xz), 0.).r, near);
  }
  vWorld = vec3(xz.x, toY(dry < .5 ? max(h, uLevel) : h), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const landFragment = common + `
uniform sampler2D uLight, uFineLight, uDates;
uniform float uTime, uTop, uLow, uSpan;
uniform vec3 uPaper;
varying vec3 vWorld;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
// Baked light on plaster. Shade is cool because only the sky lights it.
vec3 plaster(vec3 color, float light) {
  float t = light / .6;
  vec3 shade = mix(vec3(.47, .53, .61), vec3(1.), smoothstep(.04, 1.02, t));
  return color * (shade + max(t - 1., 0.) * vec3(.22, .20, .15));
}
vec3 aged(float years) {
  float t = sqrt(clamp(years / ${OLDEST.toFixed(1)}, 0., 1.)) * 4.;
  ${RAMP.map((c, i) => `vec3 c${i} = vec3(${c.map(v => v.toFixed(3)).join(", ")});`).join(" ")}
  vec3 color = mix(c0, c1, clamp(t, 0., 1.));
  color = mix(color, c2, clamp(t - 1., 0., 1.));
  color = mix(color, c3, clamp(t - 2., 0., 1.));
  return mix(color, c4, clamp(t - 3., 0., 1.));
}
float groundAt(vec2 xz, float near) {
  float h = texture2D(uGround, frameUv(xz)).r;
  return near > 0. ? mix(h, texture2D(uFine, fineUv(xz)).r, near) : h;
}
void main() {
  vec2 xz = vWorld.xz, uv = frameUv(xz), fv = fineUv(xz);
  float near = fine(xz), h = groundAt(xz, near);
  // How much the ground rises across one pixel, from its slope over a cell or two.
  // The screen derivative of h is rougher and makes ragged lines.
  float d = max(mix(uCell, uFineCell, near), length(fwidth(xz)) * .5);
  vec2 slope = vec2(groundAt(xz + vec2(d, 0.), near) - groundAt(xz - vec2(d, 0.), near), groundAt(xz + vec2(0., d), near) - groundAt(xz - vec2(0., d), near)) / (2. * d);
  float px = max(length(vec2(dot(slope, dFdx(xz)), dot(slope, dFdy(xz)))), .012);
  float light = mix(texture2D(uLight, uv).r, texture2D(uFineLight, fv).r, near);
  float dryLand = mix(texture2D(uReach, uv).r, texture2D(uFineReach, fv).r, near);
  // Land that no lake has covered is a gray backdrop.
  vec3 color = plaster(vec3(.905, .900, .875), mix(.60, light, .66));
  if (dryLand < .5) {
    float feet = h / .3048 + uTop;
    float x = (feet - uLow) / uSpan;
    if (x < 1. && h > uLevel - px) {
      vec2 date = texture2D(uDates, vec2(clamp(x, 0., 1.), .5)).rg;
      if (date.x >= 0.) {
        vec3 ground = plaster(aged(date.x), light * .74 + .16);
        // One line for the highest shore of each year. Where lines would touch, they fade.
        float line = 1. - smoothstep(px * .55, px * 1.35, abs(date.y) * .3048);
        ground = mix(ground, ground * vec3(.40, .36, .42), line * .80 * smoothstep(5., 1.2, px));
        color = mix(color, ground, clamp(.5 - h / px, 0., 1.));
      }
    }
    float depth = uLevel - h, wet = clamp(depth / px + .5, 0., 1.);
    // Far down, less light comes back. The bed still shows a little in the shallows.
    float fade = exp(-max(depth, 0.) / 14.);
    vec3 water = mix(vec3(.050, .215, .430), vec3(.27, .60, .70), fade);
    water *= mix(1., .55 + .75 * light, .25 + .5 * fade);
    float scale = mix(3., 14., near);
    vec2 p = vWorld.xz * scale;
    float ripple = noise(p + uTime * vec2(.35, .2)) + noise(p * 2.1 - uTime * vec2(.3, .42));
    vec3 view = normalize(cameraPosition - vWorld);
    water = mix(water, vec3(.86, .92, .93), .10 + .55 * pow(1. - max(view.y, 0.), 4.));
    water += (ripple - 1.) * .022;
    color = mix(color, water, wet);
    color = mix(color, vec3(.97, .99, .98), .80 * (1. - smoothstep(px * .6, px * 1.6, abs(depth))) * step(px, 12.));
  }
  gl_FragColor = vec4(mix(uPaper, color, smoothstep(0., 9., within(uv, uFrame))), 1.);
}`;
