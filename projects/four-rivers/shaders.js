// GLSL for the four rivers. World units are kilometers: x runs east, y up and z south.
// Heights above the river are drawn 14 times larger than life. Land more than 100 feet up is only
// a backdrop, so it is pressed down until it no longer hides the valley.
export const LIFT = .014;
export const KNEE = 30, REST = 55; // m
export const press = h => h < KNEE ? h : KNEE + REST * (1 - Math.exp(-(h - KNEE) / 220));
const n = value => Number(value).toFixed(5);

export const shared = `
uniform sampler2D uAbove, uRiver, uJoin;
uniform vec4 uFrame;  // x and z of the northwest corner, then the size, in km
uniform vec4 uCoarse; // cells of the river grid, then its cell size in km and the middle of its range in m
uniform float uWater, uTilt;
uniform vec2 uCells;
float span = .005;
vec2 frameUv(vec2 xz) { return (xz - uFrame.xy) / uFrame.zw; }
float aboveM(vec2 uv) { return textureLod(uAbove, uv, max(log2(span / .005), 0.)).r; }
float riverM(vec2 xz) { return textureLod(uRiver, ((xz - uFrame.xy) / uCoarse.z + .5) / uCoarse.xy, 0.).r; }
bool joined(vec2 uv) { return textureLod(uJoin, uv, 0.).r * 255. <= max(1., ceil(uWater / .3048 - .001)); }
float press(float h) { return h < ${n(KNEE)} ? h : ${n(KNEE)} + ${n(REST)} * (1. - exp(-(h - ${n(KNEE)}) / 220.)); }
float within(vec2 uv, float soft) {
  vec2 edge = min(uv, 1. - uv) * uFrame.zw;
  return smoothstep(0., soft, min(edge.x, edge.y));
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
  vec2 uv = frameUv(xz);
  float h = aboveM(uv);
  if (h < uWater && joined(uv)) h = uWater;
  vWorld = vec3(xz.x, (press(h) + uTilt * riverM(xz)) * ${n(LIFT)}, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;

export const landFragment = shared + `
uniform sampler2D uRamp;
uniform vec3 uBack;
uniform float uTone, uTime, uFall, uHaze;
varying vec3 vWorld;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
vec3 ramp(float t) { vec3 c = texture2D(uRamp, vec2(clamp(t, .002, .998), .5)).rgb; return c * c; }
void main() {
  vec2 xz = vWorld.xz, uv = frameUv(xz);
  vec2 across = dFdx(xz), down = dFdy(xz);
  float pixel = max(length(across), length(down));
  span = max(sqrt(abs(across.x * down.y - across.y * down.x)), 1e-5);
  float h = aboveM(uv), river = riverM(xz);
  // Slope from cells a little apart, because heights are stored in steps of 5 cm.
  float gap = max(.0065, pixel), wide = gap * 2.4;
  vec2 dx = vec2(gap / uFrame.z, 0.), dz = vec2(0., gap / uFrame.w);
  vec2 fall = vec2(aboveM(uv + dx) - aboveM(uv - dx), aboveM(uv + dz) - aboveM(uv - dz)) / (2. * gap)
    + vec2(aboveM(uv + dx * 2.4) - aboveM(uv - dx * 2.4), aboveM(uv + dz * 2.4) - aboveM(uv - dz * 2.4)) / (2. * wide);
  fall *= .5 * mix(1., 220. / 700., smoothstep(${n(KNEE)}, 90., h));
  vec3 up = normalize(vec3(-fall.x * ${n(LIFT)} * .62, 1., -fall.y * ${n(LIFT)} * .62));
  vec3 ray = normalize(vWorld - cameraPosition);
  float light = max(dot(up, normalize(vec3(-.62, .62, -.48))), 0.) / .62;

  // Height above the river, or plain elevation from the lowest ground to 30 feet above the highest water.
  float t = sqrt(max(h, 0.) / 9.144);
  float plain = clamp((h + river + uFall * .5) / (uFall + 9.144), 0., 1.);
  float key = mix(plain, t, uTone);
  vec3 color = ramp(key);
  float shade = mix(.42, 1.18, clamp(light, 0., 1.35) / 1.2);
  color = color * shade + mix(ramp(.62), vec3(.12), .3) * max(light - .82, 0.) * .11 * smoothstep(.75, 1., key);

  // Water: the pale color of the river spreads over everything at or below its level.
  float over = uWater - h, edge = max(fwidth(h), .004);
  bool wet = joined(uv);
  float cover = wet ? smoothstep(-.6, .6, over / edge) : 0.;
  if (cover > 0.) {
    float depth = max(over, 0.);
    vec2 g = vec2(riverM(xz + vec2(.2, 0.)) - riverM(xz - vec2(.2, 0.)), riverM(xz + vec2(0., .2)) - riverM(xz - vec2(0., .2)));
    vec2 way = dot(g, g) > 1e-9 ? -normalize(g) : vec2(-1., 0.), side = vec2(-way.y, way.x);
    vec2 at = vec2(dot(xz, way), dot(xz, side) * 2.6);
    float a = fract(uTime * .11), b = fract(a + .5);
    float foam = noise((at - vec2(a * .5, 0.)) / .07) * (1. - abs(2. * a - 1.)) + noise((at - vec2(b * .5, 0.) + 7.3) / .07) * (1. - abs(2. * b - 1.));
    foam = foam * .65 + .35 * noise((at - vec2(uTime * .06, 0.)) / .021);
    foam = mix(foam, .5, smoothstep(.006, .03, pixel));
    float deep = 1. - exp(-depth / 2.4);
    vec3 water = mix(ramp(.02), ramp(.40), deep * .8);
    water *= mix(1., .80 + .30 * clamp(light, 0., 1.2), .55 * (1. - deep * .5)); // the ground stays faintly visible below
    water *= .80 + .36 * foam;
    float mirror = pow(1. - max(dot(normalize(vec3((foam - .5) * .05, 1., (foam - .5) * .05)), -ray), 0.), 4.);
    water = mix(water, vec3(.80, .88, .95), mirror * .32);
    water = mix(water, vec3(1.), .55 * (1. - smoothstep(.2, 1.6, abs(over) / edge)) * smoothstep(.2, .5, uWater) * (1. - smoothstep(.008, .03, pixel) * .6));
    color = mix(color, water, cover);
  }
  float km = distance(vWorld, cameraPosition);
  color = mix(uBack, color, within(uv, .55) * exp(-max(km - uHaze, 0.) * .035));
  color = pow(clamp(color, 0., 1.), vec3(.5));
  gl_FragColor = vec4(color + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;
