// Distances are in kilometers. Heights are stretched by uUp.
const LAND = `
precision highp usampler2D; precision highp sampler3D;
uniform sampler2D uH; uniform float uUp;
const vec2 BOX = vec2(528., 624.);
vec2 uvOf(vec2 p) { return p / BOX + .5; }
float ground(vec2 p, float level) { return textureLod(uH, uvOf(p), level).r * uUp; }
`;
// The time that puts a start in the air. A new start is on the ground. It rises to uTall as it ages through uSpan days.
// uFold swaps the age for the place in the calendar: January at the top and December at the bottom.
const TIME = `
uniform float uNow, uSpan, uRise, uFold, uTall, uFlare; uniform vec3 uCause, uKeep; // uKeep: first day, last day, and how dark the starts outside them are
const float DECK = 17.; // above the highest peak, so starts from one day lie flat
float place(float age, float season) { return mix(age / uSpan, 1. - season, uFold); }
float height(float land, float a) { return mix(land, DECK, smoothstep(0., .045, a) * uRise) + a * uTall * uRise; }
float shown(float age) { float day = uNow - age; return age < 0. ? 0. : (1. - smoothstep(1., 1.02, age / uSpan)) * (day >= uKeep.x && day < uKeep.y ? 1. : 1. - uKeep.z); }
vec3 tint(float cause) { return cause < .5 ? vec3(1., .60, .10) : cause < 1.5 ? vec3(1., .115, .035) : vec3(.30, .42, .66); }
float allow(float cause) { return cause < .5 ? uCause.x : cause < 1.5 ? uCause.y : uCause.z; }
`;

export const landVertex = LAND + `
attribute vec3 aNode; // corner and width of one square of ground
varying vec2 vP; varying float vY;
void main() {
  vec2 p = aNode.xy + position.xy / 32. * aNode.z;
  float y = ground(p, log2(aNode.z / 32. / .32));
  vP = p; vY = y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, y - position.z * aNode.z * .06, p.y, 1.);
}`;

export const landFragment = LAND + `
uniform sampler2D uShade, uColor, uMask, uDense, uFresh; uniform usampler2D uBurned;
uniform float uNow, uSpan, uYears, uHeat, uScar, uCount, uDaylight, uSoot, uFlare; uniform vec3 uBack, uCause;
varying vec2 vP; varying float vY;
float level(float d) { return clamp(log(max(d, 1e-4) / 3.) / log(80. / 3.), 0., 1.); }
// How long ago each cell burned, and how many times, from up to four burn dates.
vec3 scar(ivec2 c) {
  uvec4 t = texelFetch(uBurned, clamp(c, ivec2(0), ivec2(1649, 1949)), 0);
  float last = -1., n = 0.;
  for (int i = 0; i < 4; i++) { float d = float(t[i]) - 1.; if (d >= 0. && d <= uNow) { last = max(last, d); n += 1.; } }
  if (n < .5) return vec3(0.);
  float age = uNow - last;
  return vec3(exp(-age / uFlare), .25 + .75 * exp(-age / 3300.), n);
}
void main() {
  vec2 uv = uvOf(vP), e = vec2(1. / 1650., 1. / 1950.);
  vec4 mask = texture2D(uMask, uv); // red is Utah, green is water
  float shade = texture2D(uShade, uv).r; shade *= shade;
  vec3 c = texture2D(uColor, uv).rgb;
  float grey = dot(c, vec3(.3, .55, .15));
  c = mix(vec3(grey), c, .72);
  c = mix(c, vec3(.012, .03, .05), mask.g);
  vec3 light = mix(vec3(.32, .40, .62) * .62, vec3(1., .92, .80) * 1.15, uDaylight);
  vec3 lit = c * light * (shade * 1.35 + .02);
  // Slope from the grid, so ground that faces a new fire takes more of its light.
  vec2 g = vec2(textureLod(uH, uv + vec2(e.x, 0.), 0.).r - textureLod(uH, uv - vec2(e.x, 0.), 0.).r, textureLod(uH, uv + vec2(0., e.y), 0.).r - textureLod(uH, uv - vec2(0., e.y), 0.).r) * uUp / .64;
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  vec2 f = vec2(1. / 528., 1. / 624.) * 2.5;
  vec3 near = texture2D(uFresh, uv).rgb;
  vec2 toward = vec2(dot(texture2D(uFresh, uv + vec2(f.x, 0.)).rgb - texture2D(uFresh, uv - vec2(f.x, 0.)).rgb, vec3(1.)), dot(texture2D(uFresh, uv + vec2(0., f.y)).rgb - texture2D(uFresh, uv - vec2(0., f.y)).rgb, vec3(1.)));
  float facing = clamp(dot(n, normalize(vec3(toward / (dot(near, vec3(1.)) + .02) * .8, .55))) * 1.5, 0.15, 1.8);
  vec3 body = c * .8 + .035;
  lit += near * body * facing * (.35 + shade) * 2.6;
  // The density of starts, on the log scale of the posted maps: 3 to 80 starts per 1,000 square kilometers per year.
  vec3 d = texture2D(uDense, uv).rgb / uYears;
  float a = level(d.r * uCause.x), b = level(d.g * uCause.y);
  vec3 heat = vec3(1., .52, .07) * a * a * 1.1 + vec3(1., .075, .02) * b * b * 1.5 + vec3(1., .8, .6) * min(a, b) * min(a, b) * .8;
  lit += heat * uHeat * (.16 + shade * .95);
  // Burned land: bright when new, then dark ground that slowly fades.
  if (uScar > 0.) {
    vec2 at = uv * vec2(1650., 1950.) - .5; ivec2 i = ivec2(floor(at)); vec2 q = at - vec2(i);
    vec3 s = mix(mix(scar(i), scar(i + ivec2(1, 0)), q.x), mix(scar(i + ivec2(0, 1)), scar(i + ivec2(1, 1)), q.x), q.y);
    lit *= 1. - s.y * .72 * uScar * uSoot;
    lit += vec3(1., .22, .035) * s.x * (.3 + shade) * 3.2 * uScar;
    float k = s.z;
    vec3 ramp = mix(mix(vec3(.30, .035, .012), vec3(.95, .17, .02), clamp(k - 1., 0., 1.)), mix(vec3(1., .50, .08), vec3(1., .92, .70), clamp(k - 3., 0., 1.)), clamp(k - 2., 0., 1.));
    lit = mix(lit, ramp * (.20 + shade * 1.5), clamp(k, 0., 1.) * uCount);
  }
  lit *= mix(.26, 1., mask.r);
  vec2 edge = BOX * .5 - abs(vP);
  gl_FragColor = vec4(mix(uBack, lit, smoothstep(0., 46., min(edge.x, edge.y))), 1.);
}`;

export const startVertex = LAND + TIME + `
attribute vec4 aStart; // day, share of the year, log of acres, cause
uniform float uScale, uGlow, uFew;
varying vec3 vColor;
void main() {
  float age = uNow - aStart.x, a = place(age, aStart.y), on = shown(age) * allow(aStart.w);
  if (on <= 0.) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
  float fresh = exp(-age / uFlare), big = max(0., aStart.z + 1.);
  vec4 p = viewMatrix * vec4(position.x, height(position.y, a) + .35, position.z, 1.);
  gl_Position = projectionMatrix * p;
  float r = (.62 + .36 * pow(big, 1.15)) * (1. + 1.7 * fresh) * uFew, px = r * uScale / -p.z, least = 1.5;
  float dim = min(1., px / least);
  gl_PointSize = max(px, least) * 3.4;
  vColor = tint(aStart.w) * on * uGlow * (.62 + 3.4 * fresh + .10 * big * big) * mix(1., dim, .8);
}`;
export const startFragment = `varying vec3 vColor; void main() { float r = length(gl_PointCoord - .5) * 2.; float c = exp(-r * r * 7.); gl_FragColor = vec4((vColor + vColor.r * vec3(.5, .34, .22) * c * c) * c * smoothstep(1., .75, r), 1.); }`;

// Starts drawn from above into two flat pictures: density for the glow of the ground, and light from new fires.
export const flatVertex = TIME + `
attribute vec4 aStart;
uniform float uFreshPass;
varying vec3 vColor; varying float vSharp;
void main() {
  float age = uNow - aStart.x, on = shown(age), fresh = exp(-max(age, 0.) / uFlare); // a start still to come would be infinitely bright
  gl_Position = vec4(position.x / 264., position.z / 312., 0., 1.);
  if (uFreshPass > .5) {
    on *= allow(aStart.w);
    if (on * fresh < .02) { gl_Position.x = 3.; }
    gl_PointSize = 12. + 5. * max(0., aStart.z);
    vColor = tint(aStart.w) * fresh * on * (.7 + .3 * max(0., aStart.z)); vSharp = 5.;
  } else {
    if (on <= 0.) gl_Position.x = 3.;
    gl_PointSize = 17.;
    vColor = vec3(aStart.w < .5, abs(aStart.w - 1.) < .5, aStart.w > 1.5) * on * 6.366; // a kernel with a 5 km standard deviation, per 1,000 square kilometers
    vSharp = 5.78;
  }
}`;
export const flatFragment = `varying vec3 vColor; varying float vSharp; void main() { float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(vColor * exp(-r * r * vSharp), 1.); }`;

export const burnVertex = LAND + TIME + `
attribute vec2 aBurn; // day and cause
uniform float uAlpha, uOnLand;
varying vec4 vColor;
void main() {
  float age = uNow - aBurn.x, on = shown(age) * max(allow(aBurn.y), 1. - uRise);
  float a = place(age, 1. - age / uSpan), land = ground(position.xz, 0.);
  vec4 p = viewMatrix * vec4(position.x, height(land, a) + .3, position.z, 1.);
  gl_Position = projectionMatrix * p;
  vColor = vec4(mix(tint(aBurn.y), vec3(.95, .78, .62), 1. - uRise) * (1. + 2. * exp(-max(age, 0.) / uFlare)), on * uAlpha * mix(1., 0., uFold) * mix(uOnLand, 1., uRise));
}`;
export const burnFragment = `varying vec4 vColor; void main() { gl_FragColor = vec4(vColor.rgb * vColor.a, 1.); }`;

// The state line, drawn once on the ground and once at each date on the time axis.
export const ringVertex = LAND + `
attribute vec2 aRing; // height and strength
varying float vA;
void main() {
  float y = aRing.x < 0. ? ground(position.xz, 0.) + .4 : aRing.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, y, position.z, 1.);
  vA = aRing.y;
}`;
export const ringFragment = `uniform vec3 uInk; varying float vA; void main() { gl_FragColor = vec4(uInk * vA, 1.); }`;

export const roadVertex = LAND + `void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position.x, ground(position.xz, 0.) + .22, position.z, 1.); }`;

// The storm. Radar echoes are marched through as a cloud. Each flash lights the echo around it.
export const cloudFragment = LAND + `
uniform sampler3D uAir0, uAir1; uniform float uMix, uStorm, uDaylight, uTick; uniform mat4 uBackward; uniform vec3 uEye; uniform vec4 uBolt[14];
varying vec2 vUv;
const float LOW = 2., HIGH = 16.;
float echo(vec3 p) {
  float km = p.y / uUp, k = km < 10. ? km - 2. : 8. + (km - 10.) * .5;
  vec3 q = vec3(uvOf(p.xz), (clamp(k, 0., 11.) + .5) / 12.);
  return mix(texture(uAir0, q).r, texture(uAir1, q).r, uMix) * 255. / 30.;
}
void main() {
  vec4 far = uBackward * vec4(vUv * 2. - 1., 1., 1.);
  vec3 dir = normalize(far.xyz / far.w - uEye);
  vec3 lo = vec3(-264., 3., -312.), hi = vec3(264., HIGH * uUp, 312.), a = (lo - uEye) / dir, b = (hi - uEye) / dir, s = min(a, b), t = max(a, b);
  float near = max(0., max(s.x, max(s.y, s.z))), end = min(t.x, min(t.y, t.z));
  gl_FragColor = vec4(0.);
  if (end <= near) return;
  float steps = 72., step = (end - near) / steps, at = near + step * fract(52.9829189 * fract(dot(gl_FragCoord.xy + uTick * 5.588, vec2(.06711056, .00583715))));
  step = max(step, 1.6);
  vec3 sum = vec3(0.); float clear = 1.;
  for (int i = 0; i < 72; i++) {
    if (at > end || clear < .03) break;
    vec3 p = uEye + dir * at;
    if (p.y < 18. && p.y < ground(p.xz, 1.)) break;
    float e = echo(p);
    if (e > .02) {
      float thick = smoothstep(.04, .95, e);
      float above = echo(p + vec3(3., 7., 2.)) + echo(p + vec3(6., 15., 4.));
      float sun = exp(-above * 1.5);
      float rain = smoothstep(20., 6., p.y);
      vec3 color = mix(vec3(.060, .074, .118), vec3(.42, .46, .58), sun) * mix(.46, 1.5, uDaylight);
      color = mix(color, vec3(.10, .15, .27) * mix(.5, 1.2, uDaylight), rain * .8);
      for (int k = 0; k < 14; k++) {
        vec3 d = p - vec3(uBolt[k].x, 27., uBolt[k].y);
        color += vec3(.62, .58, 1.) * uBolt[k].z * exp(-dot(d * vec3(1., .55, 1.), d) / 190.) * 1.5;
      }
      float cover = 1. - exp(-(thick * thick * .17 + thick * .03) * step);
      sum += color * cover * clear;
      clear *= 1. - cover;
    }
    at += step;
  }
  gl_FragColor = vec4(sum, 1. - clear) * uStorm;
}`;
export const layVertex = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
export const layFragment = `uniform sampler2D uCloud; uniform vec2 uPx; varying vec2 vUv; void main() { vec4 c = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uCloud, vUv + vec2(x, y) * uPx * 1.1) * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = c / 16.; }`;

// One stroke from the echo to the ground. The end point is recorded. The crooked path is drawn.
export const boltVertex = `
attribute vec4 aBolt; attribute float aAge; // x, z, height of the ground, seed; then 1 at the flash and 0 when it is gone
uniform vec2 uSize; varying float vA;
float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
vec3 path(float s) {
  float i = s * 18., k = floor(i), f = i - k, q = aBolt.w * 57.;
  vec2 a = vec2(hash(q + k), hash(q + k + 31.)) - .5, b = vec2(hash(q + k + 1.), hash(q + k + 32.)) - .5;
  vec2 lean = vec2(hash(q + 71.), hash(q + 72.)) - .5;
  float loose = s * (1. - s * .55);
  return vec3(aBolt.x + (mix(a, b, f).x * 5.2 + lean.x * 26. * s) * loose, mix(aBolt.z, 30., s), aBolt.y + (mix(a, b, f).y * 5.2 + lean.y * 26. * s) * loose);
}
void main() {
  float s = position.x;
  vec4 p = projectionMatrix * viewMatrix * vec4(path(s), 1.), q = projectionMatrix * viewMatrix * vec4(path(s + .02), 1.);
  vec2 d = normalize((q.xy / q.w - p.xy / p.w) * uSize + 1e-5);
  p.xy += vec2(-d.y, d.x) * position.y * mix(1.1, .6, s) / uSize * 2. * p.w;
  gl_Position = p;
  vA = aAge * aAge * mix(1., .35, s);
}`;
export const boltFragment = `varying float vA; void main() { gl_FragColor = vec4(vec3(1.5, 1.45, 2.3) * vA * 2.2, 1.); }`;

export const markVertex = `
attribute float aMinute; uniform float uMinute, uScale, uStorm; varying vec3 vColor;
void main() {
  float age = uMinute - aMinute;
  if (age < 0. || uStorm <= 0.) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
  vec4 p = viewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * p;
  gl_PointSize = clamp(1.15 * uScale / -p.z, 1.6, 9.) * (1. + 1.2 * exp(-age / 4.));
  vColor = vec3(.42, .38, 1.) * uStorm * (1.5 * exp(-age / 9.) + .34 * exp(-age / 260.));
}`;
export const markFragment = `varying vec3 vColor; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vColor * exp(-r * r * 3.), 1.); }`;

// A light over each start of the storm day, so it shows through the rain.
export const pinVertex = `
attribute float aMinute; uniform float uMinute, uStorm; varying vec3 vColor;
void main() {
  float age = uMinute - aMinute;
  gl_Position = age < 0. || uStorm <= 0. ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(position.x, position.y, position.z, 1.);
  vColor = vec3(1., .60, .12) * uStorm * uv.y * (1.1 + 4. * exp(-age / 14.));
}`;
export const pinFragment = `varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.); }`;

export const finalFragment = `uniform sampler2D uMap, uBloom; uniform float uFade; varying vec2 vUv;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb + texture2D(uBloom, vUv).rgb * .12;
  c += vec3(.010, .012, .024) * (1. - vUv.y) * .6;
  vec2 e = vUv - .5; c *= 1. - dot(e, e) * .5;
  float m = max(c.r, max(c.g, c.b)); // squeeze by the brightest channel, so crowded yellow and red keep their color
  c *= (1. - exp(-m * 1.25)) / max(m, 1e-4);
  c = mix(c, vec3(m > 0. ? 1. : 0.), smoothstep(1.6, 9., m) * .62) * uFade;
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
}`;
